// dchat 网页版网关（dchat-webd）
//
// ## 为什么必须有这一层
//
// dchat 的协议是 **5555 端口上的裸 TCP** + 自定义 ECDH/AES-GCM 握手。浏览器的
// WebSocket / fetch 都跑不到裸 TCP 上，所以"网页直接连服务器"是做不到的。
//
// 这个网关一边用 HTTP/WebSocket 对浏览器，一边用**真实的 dchat 协议**连服务器。
// 关键点是它**不复刻协议**：直接复用 client_core 的 ChatCore + ClientConnection，
// 也就是桌面端和 Linux 端用的同一份实现。带来的好处有两个：
//   1. 网页版天然具备全部能力（群聊、私聊、文件、黑名单、审核……），
//      因为浏览器发过来的每一行最终都进了 ChatCore::SubmitInput；
//   2. 协议只在**一个地方**实现。哪天协议改了，网关照旧跟着变，不会多出一份要对齐的代码。
//
// 浏览器侧**一行加密代码都没有**：加密在网关和服务器之间，浏览器只看到明文文本。
//
// ## 对浏览器的协议（行式文本，Tab 分隔）
//
// 浏览器 → 网关
//   LOGIN \t <用户> \t <密码> \t <0|1 注册>     建一条 dchat 连接并登录
//   INPUT \t <一行文本>                          等价于在客户端输入框里敲这行
//   QUIT
//
// 网关 → 浏览器
//   STATE \t <未连接|连接中|已连接|已登录> \t <说明>
//   SAY   \t <昵称> \t <时间> \t <正文> \t <历史序号或 0> \t <0|1 是不是自己> \t <0|1 有没有 @我>
//   SYS   \t <正文>          （服务器通知：进出、设置变更、公告……）
//   ERROR \t <正文>
//   INFO  \t <正文>          （网关自己的提示）
//
// 用法：
//   dchat-webd --port 8080 --server 127.0.0.1:5555 --www ./webd-page
#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cctype>
#include <cstdio>
#include <cstdlib>
#include <ctime>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <map>
#include <memory>
#include <mutex>
#include <sstream>
#include <string>
#include <sys/stat.h>  // mkdir：网页版上传的临时目录
#include <thread>
#include <vector>

#include "chat_core.h"
#include "web_security.h"
#include "app_shares.h"
#include "arena.h"

using dchat::web::AsciiFileNameFallback;
using dchat::web::EscapeHtml;
using dchat::web::Rfc5987Encode;
using dchat::web::SafeReleaseName;
#include "file_transfer.h"
#include "protocol.h"
#include "crypto.h"
#include "crypto_backend.h"
#include "socket_util.h"
#include "web_assets.h"
#include "../plugins/dsh-bot/ui_page.h"
#include "github_star.h"

namespace {

// ---------------------------------------------------------------- SHA-1
//
// WebSocket 握手要把 Sec-WebSocket-Key 和固定 GUID 拼起来做 SHA-1 再 Base64。
// 这里手写一份（三十来行）而不是链 OpenSSL：WebSocket 只需要**这一处**哈希，
// 为它引入一个平台相关的加密后端不值得 —— 而且手写之后这个网关在 Windows 上
// 也能编、也能测（真正部署是 Linux，但开发和验证都在 Windows 上做）。
struct Sha1 {
    unsigned int h[5] = {0x67452301u, 0xEFCDAB89u, 0x98BADCFEu, 0x10325476u, 0xC3D2E1F0u};

    static unsigned int Rol(unsigned int v, int bits) { return (v << bits) | (v >> (32 - bits)); }

    void Block(const unsigned char* p) {
        unsigned int w[80];
        for (int i = 0; i < 16; ++i) {
            w[i] = (static_cast<unsigned int>(p[i * 4]) << 24) |
                   (static_cast<unsigned int>(p[i * 4 + 1]) << 16) |
                   (static_cast<unsigned int>(p[i * 4 + 2]) << 8) |
                   static_cast<unsigned int>(p[i * 4 + 3]);
        }
        for (int i = 16; i < 80; ++i) w[i] = Rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
        unsigned int a = h[0], b = h[1], c = h[2], d = h[3], e = h[4];
        for (int i = 0; i < 80; ++i) {
            unsigned int f = 0, k = 0;
            if (i < 20) {
                f = (b & c) | ((~b) & d);
                k = 0x5A827999u;
            } else if (i < 40) {
                f = b ^ c ^ d;
                k = 0x6ED9EBA1u;
            } else if (i < 60) {
                f = (b & c) | (b & d) | (c & d);
                k = 0x8F1BBCDCu;
            } else {
                f = b ^ c ^ d;
                k = 0xCA62C1D6u;
            }
            const unsigned int temp = Rol(a, 5) + f + e + k + w[i];
            e = d;
            d = c;
            c = Rol(b, 30);
            b = a;
            a = temp;
        }
        h[0] += a;
        h[1] += b;
        h[2] += c;
        h[3] += d;
        h[4] += e;
    }

    std::string Digest(const std::string& text) {
        std::vector<unsigned char> data(text.begin(), text.end());
        const unsigned long long bitLength = static_cast<unsigned long long>(data.size()) * 8;
        data.push_back(0x80);
        while (data.size() % 64 != 56) data.push_back(0);
        for (int i = 7; i >= 0; --i) {
            data.push_back(static_cast<unsigned char>((bitLength >> (i * 8)) & 0xFF));
        }
        for (std::size_t i = 0; i + 63 < data.size(); i += 64) Block(&data[i]);
        std::string out;
        for (int i = 0; i < 5; ++i) {
            out.push_back(static_cast<char>((h[i] >> 24) & 0xFF));
            out.push_back(static_cast<char>((h[i] >> 16) & 0xFF));
            out.push_back(static_cast<char>((h[i] >> 8) & 0xFF));
            out.push_back(static_cast<char>(h[i] & 0xFF));
        }
        return out;
    }
};

std::string Trim(const std::string& text) {
    std::size_t begin = 0;
    std::size_t end = text.size();
    while (begin < end && (text[begin] == ' ' || text[begin] == '\t' || text[begin] == '\r')) ++begin;
    while (end > begin && (text[end - 1] == ' ' || text[end - 1] == '\t' || text[end - 1] == '\r')) --end;
    return text.substr(begin, end - begin);
}

std::string Lower(std::string text) {
    for (char& ch : text) {
        if (ch >= 'A' && ch <= 'Z') ch = static_cast<char>(ch - 'A' + 'a');
    }
    return text;
}

/**
 * URL 里的 %XX 解码。
 *
 * 必须做：前端传 `?server=127.0.0.1%3A5611`，那个 `%3A` 就是冒号。不解码的话
 * 整个串会被当成主机名去解析，然后连不上 —— 而错误码看起来又像"服务器没开"，
 * 很难查（第一次就是卡在这：测试服务端日志里一条连接都没有）。
 */
std::string PercentDecode(const std::string& text) {
    std::string out;
    for (std::size_t i = 0; i < text.size(); ++i) {
        if (text[i] == '%' && i + 2 < text.size()) {
            auto hex = [](char ch) -> int {
                if (ch >= '0' && ch <= '9') return ch - '0';
                if (ch >= 'a' && ch <= 'f') return ch - 'a' + 10;
                if (ch >= 'A' && ch <= 'F') return ch - 'A' + 10;
                return -1;
            };
            const int hi = hex(text[i + 1]);
            const int lo = hex(text[i + 2]);
            if (hi >= 0 && lo >= 0) {
                out.push_back(static_cast<char>((hi << 4) | lo));
                i += 2;
                continue;
            }
        }
        if (text[i] == '+') {
            out.push_back(' ');
            continue;
        }
        out.push_back(text[i]);
    }
    return out;
}

bool SendAll(dchat::sock::Handle handle, const void* data, std::size_t length) {
    return dchat::sock::SendAll(handle, data, length);
}

// 短时随机票据 → 网关本机上的落地路径。
//
// 浏览器下载文件是走 **HTTP**（GET /file/<id>），而下载动作发生在某个 WebSocket
// 会话的 FileTransfers 里。两边的对象不是同一个，所以用这张表把"文件已经在哪"
// 传出去。
//
// 票据只发给请求下载的会话，并同时绑定附件 ID 和过期时间。
std::mutex g_filesMutex;
struct DownloadGrant {
    std::string id;
    std::string path;
    std::chrono::steady_clock::time_point expires;
};
std::map<std::string, DownloadGrant> g_downloadedFiles;

std::string RememberDownloaded(const std::string& id, const std::string& path) {
    std::vector<unsigned char> random;
    if (!dchat::RandomBytes(24, &random)) return {};
    static constexpr char kHex[] = "0123456789abcdef";
    std::string ticket;
    for (unsigned char byte : random) {
        ticket.push_back(kHex[byte >> 4]);
        ticket.push_back(kHex[byte & 15]);
    }
    std::lock_guard<std::mutex> lock(g_filesMutex);
    const auto now = std::chrono::steady_clock::now();
    for (auto it = g_downloadedFiles.begin(); it != g_downloadedFiles.end();) {
        if (it->second.expires <= now) it = g_downloadedFiles.erase(it);
        else ++it;
    }
    g_downloadedFiles[ticket] = {id, path, now + std::chrono::minutes(10)};
    return ticket;
}

std::string DownloadedPath(const std::string& id, const std::string& ticket) {
    std::lock_guard<std::mutex> lock(g_filesMutex);
    const auto it = g_downloadedFiles.find(ticket);
    if (it != g_downloadedFiles.end() && it->second.id == id &&
        it->second.expires > std::chrono::steady_clock::now()) return it->second.path;
    // 未知或过期票据不能退回到按附件 ID 查找。
    return std::string();
}

// The gateway keeps only short-lived one-time exchange tickets. The long-lived
// cookie is a server-issued bearer token; its digest is persisted upstream.
struct WebTicket {
    std::string token;
    std::time_t expires = 0;
};
std::mutex g_webLoginMutex;
std::map<std::string, WebTicket> g_webTickets;
bool IsSessionCookie(const std::string& token) {
    return token.size() == 64 && std::all_of(token.begin(), token.end(), [](char c) {
        return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f');
    });
}

std::string RandomWebId() {
    std::vector<unsigned char> bytes;
    if (!dchat::RandomBytes(24, &bytes)) return {};
    static constexpr char hex[] = "0123456789abcdef";
    std::string id;
    for (unsigned char byte : bytes) { id += hex[byte >> 4]; id += hex[byte & 15]; }
    return id;
}
std::string MintWebTicket(const std::string& token) {
    if (!IsSessionCookie(token)) return {};
    const std::string ticket = RandomWebId();
    if (ticket.empty()) return {};
    const std::time_t now = std::time(nullptr);
    std::lock_guard<std::mutex> lock(g_webLoginMutex);
    for (auto it = g_webTickets.begin(); it != g_webTickets.end();) {
        if (it->second.expires <= now) it = g_webTickets.erase(it); else ++it;
    }
    if (g_webTickets.size() >= 1024) return {};
    g_webTickets[ticket] = {token, now + 60};
    return ticket;
}
std::string RedeemWebTicket(const std::string& ticket) {
    const std::time_t now = std::time(nullptr);
    std::lock_guard<std::mutex> lock(g_webLoginMutex);
    const auto it = g_webTickets.find(ticket);
    if (it == g_webTickets.end() || it->second.expires <= now) return {};
    const std::string token = it->second.token;
    g_webTickets.erase(it);  // one-time exchange
    return token;
}
std::string CookieValue(const std::string& headLower, const std::string& head,
                        const std::string& name);
void ServeWebAuth(dchat::sock::Handle handle, const std::string& rawRequest);
void BroadcastAvatar(const std::string& user);
std::string AvatarKey(const std::string& user) {
    if (user.empty() || user.size() > 64) return {};
    static constexpr char hex[] = "0123456789abcdef";
    std::string key;
    for (unsigned char byte : user) { key += hex[byte >> 4]; key += hex[byte & 15]; }
    return key;
}
bool SaveAvatar(const std::string& user, const std::vector<unsigned char>& bytes) {
    if (bytes.size() < 25 || bytes.size() > 256 * 1024 ||
        std::memcmp(bytes.data(), "RIFF", 4) != 0 ||
        std::memcmp(bytes.data() + 8, "WEBP", 4) != 0 ||
        (std::memcmp(bytes.data() + 12, "VP8 ", 4) != 0 &&
         std::memcmp(bytes.data() + 12, "VP8L", 4) != 0 &&
         std::memcmp(bytes.data() + 12, "VP8X", 4) != 0)) return false;
    auto u24 = [&](std::size_t at) {
        return static_cast<unsigned>(bytes[at]) | (static_cast<unsigned>(bytes[at + 1]) << 8) |
               (static_cast<unsigned>(bytes[at + 2]) << 16);
    };
    const unsigned riffSize = static_cast<unsigned>(bytes[4]) |
        (static_cast<unsigned>(bytes[5]) << 8) | (static_cast<unsigned>(bytes[6]) << 16) |
        (static_cast<unsigned>(bytes[7]) << 24);
    if (riffSize != bytes.size() - 8) return false;
    unsigned width = 0, height = 0;
    if (std::memcmp(bytes.data() + 12, "VP8X", 4) == 0 && bytes.size() >= 30) {
        width = u24(24) + 1; height = u24(27) + 1;
    } else if (std::memcmp(bytes.data() + 12, "VP8L", 4) == 0 && bytes[20] == 0x2f) {
        width = 1 + (static_cast<unsigned>(bytes[21]) | ((bytes[22] & 0x3f) << 8));
        height = 1 + ((bytes[22] >> 6) | (static_cast<unsigned>(bytes[23]) << 2) |
                      ((bytes[24] & 0x0f) << 10));
    } else if (std::memcmp(bytes.data() + 12, "VP8 ", 4) == 0 && bytes.size() >= 30 &&
               bytes[23] == 0x9d && bytes[24] == 0x01 && bytes[25] == 0x2a) {
        width = static_cast<unsigned>(bytes[26] | (bytes[27] << 8)) & 0x3fff;
        height = static_cast<unsigned>(bytes[28] | (bytes[29] << 8)) & 0x3fff;
    }
    if (!width || !height || width > 1024 || height > 1024) return false;
    const std::string key = AvatarKey(user);
    if (key.empty()) return false;
    namespace fs = std::filesystem;
    std::error_code ec;
    fs::create_directories("avatars", ec);
    if (ec) return false;
    const fs::path target = fs::path("avatars") / (key + ".webp");
    const fs::path temp = fs::path("avatars") / (key + "." + RandomWebId() + ".tmp");
    { std::ofstream out(temp, std::ios::binary); if (!out) return false;
      out.write(reinterpret_cast<const char*>(bytes.data()), bytes.size());
      if (!out) { fs::remove(temp, ec); return false; } }
    fs::rename(temp, target, ec);
    if (ec) { fs::remove(target, ec); ec.clear(); fs::rename(temp, target, ec); }
    if (ec) { fs::remove(temp, ec); return false; }
    return true;
}

/** 路径里的文件名部分。 */
std::string FileNameOf(const std::string& path) {
    const std::size_t slash = path.find_last_of("/\\");
    return slash == std::string::npos ? path : path.substr(slash + 1);
}

// ---------------------------------------------------------------- 一个浏览器会话
//
// 下面这几个是「op 管理会话」，定义在文件后部的管理员页面那一节，
// 但 Session 登录成功时要调，所以先声明。
//
// 为什么管理权限不放在 HTTP 登录里、而挂在**已经登录的聊天会话**上：
// 需求是"登录后这个人如果是 op，就记住他，只有他能进 /admin"。
// 聊天登录本来就走真实的 dchat 认证（账号+密码，服务器校验），
// 所以 op 身份直接从这个会话里取，不用再让他在管理页输一遍口令。
bool IsOpNick(const std::string& nick);
std::string MintOpSession(const std::string& nick);
bool OpSessionNick(const std::string& id, std::string* nick);
// 网页版单文件上传上限，跟着 chatrule 的 webuploadmb 走（定义在管理员那一节）
int WebUploadLimitMb();
// 服务器有没有开彩色聊天（chatcolor 规则），页面据此决定渲不渲染色码
bool ChatColorEnabled();
bool IsWebRoomId(const std::string& text);
dchat::shares::Store appShares;

class Session : public dchat::ChatCoreDelegate,
                public std::enable_shared_from_this<Session> {
public:
    Session(dchat::sock::Handle handle, const std::string& serverHost, int serverPort,
            bool secureOrigin, const std::string& resumeId, const std::string& origin)
        : handle_(handle), serverHost_(serverHost), serverPort_(serverPort),
          secureOrigin_(secureOrigin), resumeId_(resumeId), origin_(origin) {}
    ~Session() override {
        std::fprintf(stderr, "[session] 销毁（dchat 连接随之关闭）\n");
        std::fflush(stderr);
        if (core_) core_->Disconnect();
        if (handle_ != dchat::sock::kInvalid) dchat::sock::Close(handle_);
    }

    // ---- WebSocket 的收 ----
    void Start() {
        SendLine(std::string("INFO\t网页版已就绪，输入账号登录"));
        StartRoomListPump();  // 登录后左侧的会话选择器靠它更新
    }

    /** 处理浏览器发来的一行（见文件头的协议说明）。 */
    void OnBrowserLine(const std::string& line) {
        const std::size_t tab = line.find('\t');
        const std::string command = Lower(Trim(tab == std::string::npos ? line : line.substr(0, tab)));
        const std::string rest = (tab == std::string::npos) ? std::string() : line.substr(tab + 1);

        if (command == "login") {
            std::vector<std::string> parts;
            std::size_t from = 0;
            while (true) {
                const std::size_t at = rest.find('\t', from);
                parts.push_back(rest.substr(from, at == std::string::npos ? std::string::npos
                                                                         : at - from));
                if (at == std::string::npos) break;
                from = at + 1;
            }
            if (parts.size() < 2) {
                SendLine(std::string("ERROR\t登录需要用户名和密码"));
                return;
            }
            const std::string user = parts[0];
            const std::string password = parts[1];
            const bool wantRegister = (parts.size() > 2 && parts[2] == "1");
            DoLogin(user, password, wantRegister);
            return;
        }
        if (command == "resume") {
            if (!secureOrigin_ || !IsSessionCookie(resumeId_)) {
                SendLine("AUTH_REQUIRED");
                return;
            }
            DoSessionResume(resumeId_);
            return;
        }
        if (command == "rekey") {
            if (secureOrigin_ && core_ && core_->LoggedIn() && !core_->RequestSessionToken())
                SendLine("ERROR\t安全会话暂时不可用");
            return;
        }
        if (command == "avatar") {
            if (!core_ || !core_->LoggedIn() || rest.size() > 360000) return;
            std::vector<unsigned char> bytes;
            if (!dchat::Base64Decode(rest, &bytes)) { SendLine("ERROR\t头像格式无效"); return; }
            std::string user;
            { std::lock_guard<std::mutex> lock(authMutex_); user = activeUser_; }
            if (!SaveAvatar(user, bytes)) { SendLine("ERROR\t头像保存失败，请使用较小的图片"); return; }
            BroadcastAvatar(user);
            return;
        }
        if (command == "input") {
            if (!core_ || !core_->LoggedIn()) {
                SendLine(std::string("ERROR\t还没登录"));
                return;
            }
            // `/get <附件id>` 特殊处理：把它变成"网关先下到本地，再让浏览器来取"。
            //
            // 为什么不能直接 SubmitInput：ChatCore 的下载接口是把内容写进**本机磁盘**，
            // 浏览器拿不到字节。所以这里下载完成后登记到全局表，
            // 再告诉浏览器去 GET /file/<id>（那个路由会流式把文件吐给浏览器）。
            // 切房：先让浏览器清屏，并忘掉该房间的历史位置。
            //
            // 两件事必须一起做：清屏是为了不把上一个房间的消息留在屏幕上
            // （用户报的"切房后还有上个房间的聊天记录"）；忘掉历史位置是因为
            // 清屏之后服务端重放的历史还得能重新显示出来，否则是空白。
            if (rest.rfind("/open ", 0) == 0) {
                const std::string target = Trim(rest.substr(6));
                if (!target.empty()) core_->ForgetDisplayedHistory(target);
                SendLine(std::string("CLEAR"));
                core_->SubmitInput(rest);
                return;
            }
            if (rest.rfind("/get ", 0) == 0) {
                StartBrowserDownload(Trim(rest.substr(5)));
                return;
            }
            core_->SubmitInput(rest);
            return;
        }
        if (command == "text") {
            if (!core_ || !core_->LoggedIn()) { SendLine("ERROR\t还没登录"); return; }
            if (rest.empty()) { SendLine("ERROR\tMarkdown 消息没有内容"); return; }
            // 服务端把 MSG 中以 / 开头的正文识别为指令。Markdown 必须只作为文本发送。
            const std::string trimmed = Trim(rest);
            const std::string safeText = (!trimmed.empty() && trimmed[0] == '/')
                ? std::string("\xE2\x81\xA0") + rest : rest;  // 不可见 Word Joiner
            if (!core_->SendMessage(safeText)) SendLine("ERROR\tMarkdown 消息发送失败，请检查连接");
            return;
        }
        if (command == "app_list") {
            if (core_ && core_->LoggedIn()) SendLine("APP_LIST" + appShares.Links(core_->SelfNick()));
            return;
        }
        if (command == "app_revoke") {
            const auto at = rest.find('\t');
            if (!core_ || !core_->LoggedIn() || at == std::string::npos) return;
            const auto room = rest.substr(0,at), token = rest.substr(at+1);
            if (IsWebRoomId(room) && dchat::shares::ValidToken(token)) {
                const bool ok = appShares.Revoke(room,core_->SelfNick(),token);
                SendLine("APP_REVOKED\t" + token + (ok ? "\t1" : "\t0"));
            }
            return;
        }
        if (command == "send" || command == "send_app" || command == "send_listed") {
            const std::size_t first = rest.find('\t');
            const std::size_t second = first == std::string::npos ? first : rest.find('\t', first + 1);
            const std::string id = rest.substr(0, first);
            const std::string mode = first == std::string::npos ? std::string() :
                rest.substr(first + 1, second == std::string::npos ? second : second - first - 1);
            const bool share = command != "send";
            const auto third = !share || second == std::string::npos ? std::string::npos : rest.find('\t',second+1);
            const auto last = third == std::string::npos ? std::string::npos : rest.find('\t',third+1);
            const auto split = share ? last : second;
            std::string body = split == std::string::npos ? std::string() : rest.substr(split + 1);
            const bool validId = !id.empty() && id.size() <= 32 &&
                std::all_of(id.begin(), id.end(), [](unsigned char c) {
                    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
                        (c >= '0' && c <= '9') || c == '-' || c == '_';
                });
            if (!validId || (mode != "plain" && mode != "markdown") ||
                body.empty() || body.size() > 100000) {
                SendLine("SEND_FAIL\t" + (validId ? id : std::string()) + "\t消息格式或长度无效");
                return;
            }
            if (!core_ || !core_->LoggedIn()) {
                SendLine("SEND_FAIL\t" + id + "\t连接尚未恢复");
                return;
            }
            std::unique_ptr<dchat::shares::Pending> pending;
            std::string room;
            if (share) {
                room = rest.substr(second+1,third-second-1);
                const auto fail = [&](const std::string& why) { SendLine("SEND_FAIL\t" + id + "\t" + why); };
                const auto now = std::chrono::steady_clock::now();
                bool active = false;
                {
                    std::lock_guard<std::mutex> lock(pendingSendMutex_);
                    active = room == shareRoom_;
                }
                if (!active || !IsWebRoomId(room) || room != core_->CurrentRoom() ||
                    origin_.size() > 300 || origin_.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789.-:/[]") != std::string::npos) {
                    fail("当前房间暂不可分享，请确认已进入群聊"); return;
                }
                if (now - lastShare_ >= std::chrono::seconds(10)) {
                    lastShare_ = now;
                    shareCount_ = 0;
                }
                if (++shareCount_ > 12) {
                    fail("发布过快，请稍后再试"); return;
                }
                pending = std::make_unique<dchat::shares::Pending>(appShares);
                std::size_t total = 0, count = 0;
                // The author supplies explicit HTML bytes. Never publish from a file ID,
                // historical message, private conversation or another account's ticket.
                for (auto pos = third+1; pos <= last;) {
                    const auto comma = rest.find(',',pos);
                    const auto end = comma < last ? comma : last;
                    std::vector<unsigned char> bytes;
                    if (++count > 8 || end <= pos || end-pos > 1398104 ||
                        !dchat::Base64Decode(rest.substr(pos,end-pos),&bytes) || bytes.empty() ||
                        (total += bytes.size()) > dchat::shares::kMaxBytes) {
                        fail("每次最多分享 8 个 HTML，合计不超过 1 MiB"); return;
                    }
                    const std::string token = RandomWebId();
                    if (!pending->Add(room,core_->SelfNick(),token,std::string(bytes.begin(),bytes.end()),command == "send_listed")) {
                        fail("公开链接创建失败，请检查内容或撤销不用的链接以释放空间"); return;
                    }
                    body += "\n" + origin_ + "/room/" + room + "/" + token;
                    pos = end + 1;
                }
                if (dchat::EscapeText(body).size() > 3800) {
                    fail("加入链接后消息过长，请将网页保存为 HTML 附件发送"); return;
                }
            }
            // Browser-only request ID: the shared C++ protocol and native clients stay compatible.
            // An own-message echo means the server accepted and broadcast this text.
            const std::string safeText = mode == "markdown" && !Trim(body).empty() && Trim(body)[0] == '/'
                ? std::string("\xE2\x81\xA0") + body : body;
            {
                std::lock_guard<std::mutex> lock(pendingSendMutex_);
                pendingApps_ = std::move(pending);
                pendingSendId_ = id;
                pendingSendText_ = safeText;
                pendingSendRoom_ = core_->CurrentRoom();
            }
            if (!core_->SendMessage(safeText)) {
                {
                    std::lock_guard<std::mutex> lock(pendingSendMutex_);
                    if (pendingSendId_ == id) { pendingSendId_.clear(); pendingApps_.reset(); }
                }
                SendLine("SEND_FAIL\t" + id + "\t连接已断开");
            }
            return;
        }
        if (command == "upload") {
            // 浏览器选的文件：UPLOAD \t <文件名> \t <Base64 内容>
            //
            // 落地方式：解码写进网关本机的临时文件，再走正常的 /send 上传流程。
            // 这样浏览器侧不用关心 dchat 的分块协议，核心层也一行不改。
            if (!core_ || !core_->LoggedIn()) {
                SendLine(std::string("ERROR\t还没登录"));
                return;
            }
            const std::size_t tab2 = rest.find('\t');
            if (tab2 == std::string::npos) {
                SendLine(std::string("ERROR\t上传格式不对"));
                return;
            }
            std::string name = rest.substr(0, tab2);
            // 只保留最后一段文件名，挡掉 ../ 和路径分隔符
            const std::size_t slash = name.find_last_of("/\\");
            if (slash != std::string::npos) name = name.substr(slash + 1);
            if (name.empty()) name = "file";
            const std::string b64 = Trim(rest.substr(tab2 + 1));
            const int limitMb = WebUploadLimitMb();
            const std::size_t maxBytes = static_cast<std::size_t>(limitMb) * 1024ull * 1024ull;
            if (b64.size() > ((maxBytes + 2) / 3) * 4) {
                SendLine("ERROR\t文件超过网页版上传上限");
                return;
            }
            std::vector<unsigned char> bytes;
            if (!dchat::Base64Decode(b64, &bytes) || bytes.empty()) {
                SendLine(std::string("ERROR\t上传内容解码失败"));
                return;
            }
            // 网页版走的是"一帧把整个文件塞进 WebSocket"，太大的文件不现实。
            // 桌面端没有这个限制（它直接读盘分块发）。
            // 上限由 chatrule 的 webuploadmb 决定，不再是写死的 8 MB。
            if (bytes.size() > static_cast<std::size_t>(limitMb) * 1024ull * 1024ull) {
                SendLine("ERROR\t网页版单文件上限 " + std::to_string(limitMb) +
                         " MB（由 chatrule 的 webuploadmb 控制），更大的文件请用桌面客户端");
                return;
            }
            ++uploadSerial_;
            // 临时文件放进 webd-uploads/<序号>/<原名> 这样的子目录。
            //
            // **为什么要绕这一下**：dchat 上传时拿路径的 basename 当显示名，
            // 如果把文件直接命名为 webd-upload-1-xxx.txt，接收方看到的就是那个
            // 带前缀的丑名字。放进子目录后 basename 仍然是原名。
            const std::string base = "webd-uploads";
            ::mkdir(base.c_str(), 0755);  // 已存在会返回 -1，无害
            const std::string dir = base + "/" + std::to_string(uploadSerial_);
            ::mkdir(dir.c_str(), 0755);
            const std::string path = dir + "/" + name;
            FILE* file = std::fopen(path.c_str(), "wb");
            if (file == nullptr) {
                SendLine(std::string("ERROR\t网关写不了临时文件"));
                return;
            }
            std::fwrite(bytes.data(), 1, bytes.size(), file);
            std::fclose(file);
            SendLine("INFO\t正在上传 " + name + "（" + std::to_string(bytes.size()) + " 字节）…");
            core_->SubmitInput("/send " + path);
            return;
        }
        // ---- 房间面板要的三张"列表"：光是敲 /find 只会把结果打成一堆文字，
        //      图形界面要的是结构化数据，所以这里读 ChatCore 收好的结果再推出去 ----
        if (command == "find") {
            if (!core_ || !core_->LoggedIn()) {
                SendLine(std::string("ERROR\t还没登录"));
                return;
            }
            const std::string keyword = Trim(rest);
            if (keyword.empty()) {
                SendLine(std::string("ERROR\t搜什么？给个关键词"));
                return;
            }
            core_->SubmitInput("/find " + keyword);
            DumpWhenReady(0, core_->GroupHitsVersion());
            return;
        }
        if (command == "search") {
            std::vector<std::string> parts;
            std::size_t from = 0;
            while (true) {
                const std::size_t at = rest.find('\t', from);
                parts.push_back(rest.substr(from, at == std::string::npos ? at : at - from));
                if (at == std::string::npos) break;
                from = at + 1;
            }
            unsigned long long before = 0;
            if (parts.size() != 5 || parts[0].empty() || parts[0].size() > 32 ||
                parts[1].empty() || parts[1].size() > 64 || parts[2].empty() ||
                parts[2].size() > 200 || parts[3].size() > 64 ||
                !dchat::ParseUint64(parts[4], &before) ||
                !core_ || !core_->SearchMessages(parts[0], parts[1], parts[2], parts[3], before)) {
                SendLine("SEARCH_ERROR\t" + (parts.empty() ? std::string() : parts[0]) +
                         "\t" + dchat::Base64Encode("无法开始搜索，请检查连接和搜索词"));
            }
            return;
        }
        if (command == "search_open") {
            const std::size_t split = rest.find('\t');
            unsigned long long seq = 0;
            if (split == std::string::npos ||
                !dchat::ParseUint64(rest.substr(split + 1), &seq) || seq == 0 ||
                !core_ || !core_->OpenHistoryAt(rest.substr(0, split), seq))
                SendLine("ERROR\t无法定位消息，请检查连接");
            return;
        }
        if (command == "audit") {
            if (!core_ || !core_->LoggedIn()) {
                SendLine(std::string("ERROR\t还没登录"));
                return;
            }
            core_->SubmitInput("/audit");
            DumpWhenReady(2, core_->PendingVersion());
            return;
        }
        if (command == "members") {
            if (!core_ || !core_->LoggedIn()) {
                SendLine(std::string("ERROR\t还没登录"));
                return;
            }
            // 成员表是进房间时服务端推的，这里不用再请求，直接把手上这份发过去
            DumpMembers();
            return;
        }
        if (command == "voice") {
            // VOICE \t <WAV 的 Base64>
            //
            // 录音在浏览器里完成（16 kHz / 单声道 / 16 位 PCM WAV，和另外三端一致），
            // 网关这边只做"落盘 + 以 kind=voice 上传"——服务器和另外几端就靠
            // kind 这一格判断这是语音，**不看扩展名**。
            if (!core_ || !core_->LoggedIn()) {
                SendLine(std::string("ERROR\t还没登录"));
                return;
            }
            std::vector<unsigned char> bytes;
            if (!dchat::Base64Decode(Trim(rest), &bytes) || bytes.empty()) {
                SendLine(std::string("ERROR\t语音数据解码失败"));
                return;
            }
            const int limitMb = WebUploadLimitMb();
            if (bytes.size() > static_cast<std::size_t>(limitMb) * 1024ull * 1024ull) {
                SendLine("ERROR\t语音太大（上限 " + std::to_string(limitMb) +
                         " MB），录短一点");
                return;
            }
            ++uploadSerial_;
            ::mkdir("webd-uploads", 0755);
            const std::string dir = "webd-uploads/" + std::to_string(uploadSerial_);
            ::mkdir(dir.c_str(), 0755);
            const std::string path = dir + "/voice.wav";
            FILE* file = std::fopen(path.c_str(), "wb");
            if (file == nullptr) {
                SendLine(std::string("ERROR\t网关写不了临时文件"));
                return;
            }
            std::fwrite(bytes.data(), 1, bytes.size(), file);
            std::fclose(file);
            std::string error;
            const std::string localId = core_->Files().Upload(path, "voice", &error);
            if (localId.empty()) {
                SendLine("ERROR\t语音发送失败：" + error);
                return;
            }
            SendLine("INFO\t🎤 语音已发出（" + std::to_string(bytes.size()) + " 字节）");
            return;
        }
        if (command == "quit") {
            Close();
            return;
        }
        SendLine(std::string("ERROR\t不认识的消息：") + command);
    }

    void Close() {
        closed_ = true;
        if (core_) core_->Disconnect();
        if (handle_ != dchat::sock::kInvalid) {
            dchat::sock::Close(handle_);
            handle_ = dchat::sock::kInvalid;
        }
    }

    // ---- ChatCoreDelegate：把核心层的事件翻成浏览器的行 ----
    void OnChatMessage(const dchat::ChatMessage& message) override {
        switch (message.kind) {
            case dchat::ChatMessage::Kind::Say:
            case dchat::ChatMessage::Kind::Own: {
                std::string line = "SAY\t" + message.nick + "\t" + message.time + "\t" +
                                   message.text + "\t" + std::to_string(message.historySeq) + "\t" +
                                   (message.kind == dchat::ChatMessage::Kind::Own ? "1" : "0") + "\t" +
                                   (message.mentionMe ? "1" : "0");
                std::string confirmed;
                bool published = true;
                if (message.kind == dchat::ChatMessage::Kind::Own &&
                    core_ && !core_->ReplayingHistory()) {
                    {
                        std::lock_guard<std::mutex> lock(pendingSendMutex_);
                        // Before ROOMLIST arrives the core has no room ID, while the
                        // upstream already routes messages to its default hall.
                        const bool direct = message.text == pendingSendText_ &&
                            core_ && (pendingSendRoom_.empty() ||
                                      core_->CurrentRoom() == pendingSendRoom_);
                        const std::size_t prefix = message.text.size() > pendingSendText_.size()
                            ? message.text.size() - pendingSendText_.size() : 0;
                        const bool otherRoom = !pendingSendText_.empty() && prefix > 2 &&
                            message.text[0] == '[' && message.text[prefix - 2] == ']' &&
                            message.text[prefix - 1] == ' ' &&
                            message.text.compare(prefix, pendingSendText_.size(), pendingSendText_) == 0 &&
                            core_ && core_->CurrentRoom() != pendingSendRoom_;
                        if (!pendingSendId_.empty() && (direct || otherRoom)) {
                            if (pendingApps_) {
                                published = pendingApps_->Publish();
                                pendingApps_.reset();
                            }
                            confirmed.swap(pendingSendId_);
                            pendingSendText_.clear();
                            pendingSendRoom_.clear();
                        }
                    }
                }
                SendLine(line);
                if (!confirmed.empty()) SendLine("SEND_ACK\t" + confirmed);
                if (!published) SendLine("ERROR\t消息已发出，但分享链接发布失败");
                return;
            }
            case dchat::ChatMessage::Kind::Error:
                if (resuming_ && core_ && !core_->LoggedIn() &&
                    message.text.find("会话已失效") != std::string::npos) {
                    SendLine("AUTH_REQUIRED");
                    return;
                }
                SendLine("ERROR\t" + message.text);
                {
                    std::string rejected;
                    {
                        std::lock_guard<std::mutex> lock(pendingSendMutex_);
                        rejected.swap(pendingSendId_);
                        pendingApps_.reset();
                        pendingSendText_.clear();
                        pendingSendRoom_.clear();
                    }
                    if (!rejected.empty()) SendLine("SEND_FAIL\t" + rejected + "\t服务器拒绝了消息，请检查提示后重试");
                }
                return;
            case dchat::ChatMessage::Kind::FileOffer:
                // 附件卡片：带 isVoice，页面据此画「▶ 播放」还是「⬇ 下载」
                SendLine("FILEOFFER\t" + message.fileId + "\t" +
                         (message.isVoice ? "1" : "0") + "\t" + message.text + "\t" +
                         message.nick);
                return;
            case dchat::ChatMessage::Kind::System:
            case dchat::ChatMessage::Kind::Notice:
            default:
                SendLine("SYS\t" + message.text);
                return;
        }
    }
    void OnConnected(bool encrypted, const std::string& fingerprint,
                     const dchat::TrustDecision&) override {
        SendLine("STATE\t连接中\t" + std::string(encrypted ? "已加密" : "明文") + "，服务器指纹 " +
                 fingerprint);
    }
    void OnLoggedIn(const std::string& nick) override {
        SendLine("STATE\t已登录\t" + nick);
        bool resuming = false;
        {
            std::lock_guard<std::mutex> lock(authMutex_);
            activeUser_ = nick;
            pendingPassword_.clear();
            resuming = resuming_;
        }
        if (secureOrigin_ && !resuming && core_ && !core_->RequestSessionToken())
            SendLine("ERROR\t安全会话暂时不可用");
        // ---- 登录成功才判 op ----
        //
        // 「有且仅有该用户能访问 /admin」就落在这一段：
        //   1. 只有登录成功（服务器认了这个账号密码）才会走到这里；
        //   2. 昵称在 dchat-admins.txt 里才算 op；
        //   3. op 才发一个随机会话号，浏览器把它存进 Cookie 才能进 /admin。
        // 非 op 拿到的永远是 ADMINSTATE 0，什么号都没有，也就进不去。
        if (IsOpNick(nick)) {
            const std::string ticket = MintOpSession(nick);
            SendLine(ticket.empty() ? std::string("ADMINSTATE\t0") :
                     "ADMINSTATE\t1\t" + ticket);
        } else {
            SendLine(std::string("ADMINSTATE\t0"));
        }
    }
    void OnSessionCreated(const std::string& token) override {
        if (!secureOrigin_) return;
        const std::string ticket = MintWebTicket(token);
        if (!ticket.empty()) SendLine("AUTH_TICKET\t" + ticket);
    }
    void OnMessageSearchHit(const dchat::ChatSearchHit& hit) override {
        SendLine("SEARCH_HIT\t" + hit.requestId + "\t" + hit.roomId + "\t" +
                 std::to_string(hit.seq) + "\t" + hit.time + "\t" +
                 dchat::Base64Encode(hit.sender) + "\t" + dchat::Base64Encode(hit.text));
    }
    void OnMessageSearchEnd(const std::string& requestId,
                            unsigned long long nextBefore) override {
        SendLine("SEARCH_END\t" + requestId + "\t" + std::to_string(nextBefore));
    }
    void OnMessageSearchError(const std::string& requestId,
                              const std::string& reason) override {
        SendLine("SEARCH_ERROR\t" + requestId + "\t" + dchat::Base64Encode(reason));
    }
    void OnActiveRoomRemoved() override { SendLine("CLEAR"); }
    void OnHistoryOpened(const std::string& roomId, unsigned long long seq) override {
        SendLine("SEARCH_OPENED\t" + roomId + "\t" + std::to_string(seq));
        SendLine("CLEAR");
    }
    void OnDisconnected(const std::string& reason) override {
        { std::lock_guard<std::mutex> lock(authMutex_); pendingPassword_.clear(); }
        std::string pending;
        {
            std::lock_guard<std::mutex> lock(pendingSendMutex_);
            pending.swap(pendingSendId_);
            pendingSendText_.clear();
            pendingSendRoom_.clear();
        }
        if (!pending.empty()) SendLine("SEND_FAIL\t" + pending + "\t连接已断开，发送结果未确认");
        SendLine("STATE\t未连接\t" + reason);
    }
    // 在线名单：登录后会来一次，有人进/出还会再来。以前这里直接丢掉，
    // 网页版就没有"谁在线"这个概念，也没法从名单里发起私聊。
    void OnOnlineNicks(const std::vector<std::string>& nicks) override {
        // 两个坑：
        // ① 服务器给的是 "a, b, c" 这种**逗号分隔**串，按空格切完每段尾巴还带逗号；
        // ② ChatCore 已经把**自己**剔掉了，所以这里只有别人。
        std::vector<std::string> clean;
        for (const std::string& raw : nicks) {
            std::string nick = raw;
            while (!nick.empty() && (nick.back() == ',' || nick.back() == ' ')) nick.pop_back();
            if (!nick.empty()) clean.push_back(nick);
        }
        std::string line = "NAMES\t" + std::to_string(clean.size());
        for (const std::string& nick : clean) line += "\t" + nick;
        SendLine(line);
    }
    bool WantsFileOfferCards() const override { return true; }
    void OnTransferProgress(const std::string& text) override { SendLine("SYS\t" + text); }
    void OnColorSettingChanged(bool enabled, const std::string& rules) override {
        // Only server RULES determine availability. A local preference cannot enable it.
        if (!rules.empty()) SendLine(std::string("CHATCOLOR\t") + (enabled ? "1" : "0"));
        SendLine("SYS\t彩色聊天：" + std::string(enabled ? "开" : "关"));
    }
    void OnVoiceCommand(const std::string&) override {
        // 录音在网页版是**浏览器**的事（getUserMedia + 自己拼 WAV），核心只负责
        // "把这件事转交给界面"。有人手敲 /voice 时提示一句就够了。
        SendLine(std::string("INFO\t网页版录音请点输入框右边的 🎤 按钮"));
    }

    /** 发一帧 WebSocket 文本帧。**加锁**：接收线程和 WS 线程都会调。 */
    void SendLine(const std::string& text);

    /**
     * 发一个 WebSocket ping 帧。
     *
     * 两个作用：①让中间设备（家用路由器、运营商 NAT）看到双向流量，别把连接
     * 当空闲掐掉；②浏览器收到 ping 会自动回 pong，那条回包能让我们的接收循环
     * 确认对端还活着。
     */
    void SendPing() {
        std::lock_guard<std::mutex> lock(sendMutex_);
        if (handle_ == dchat::sock::kInvalid) return;
        const char frame[2] = {static_cast<char>(0x89), 0};  // FIN + opcode=9 + 长度 0
        SendAll(handle_, frame, sizeof(frame));
    }

    /**
     * 会话列表变了就推一份结构化的给浏览器（左侧选择器用）。
     *
     * **为什么是轮询而不是回调**：ChatCore 没有"房间列表变了"的通知，而列表会因
     * **别人**建群 / 把你踢了 / 改了群名而变化 —— 光靠"自己发过哪些指令"推不出来。
     * 一秒比一次、而且只在签名变化时才发，开销可以忽略。
     */
    void StartRoomListPump() {
        std::weak_ptr<Session> weak = shared_from_this();
        std::thread([weak]() {
            std::string last;
            int ticks = 0;
            while (true) {
                std::this_thread::sleep_for(std::chrono::milliseconds(1000));
                auto self = weak.lock();
                if (!self) return;
                // 每 25 秒一个 ping：保活 + 让浏览器回 pong（回包证明它还活着）
                if (++ticks % 25 == 0) self->SendPing();
                if (!self->core_ || !self->core_->LoggedIn()) continue;
                const auto& rooms = self->core_->Rooms();
                const std::string current = self->core_->CurrentRoom();
                std::string signature = current + ";";
                for (const auto& room : rooms) {
                    signature += room.id + "|" + room.name + "|" + room.myRole + "|" +
                                 std::to_string(room.members) + "|" +
                                 std::to_string(room.maxMembers) + "|" + room.kind + ";";
                }
                // **设置值也要进签名**：不然群主在别的窗口改了「群文件加密」，
                // 这边的设置页不会重推，页面就一直停在旧值上。
                const dchat::RoomInfo* here = nullptr;
                for (const auto& room : rooms) {
                    if (room.id == current) here = &room;
                }
                if (here != nullptr) {
                    signature += "S" + std::to_string(here->cacheMaxMb) +
                                 (here->importantNotice ? "1" : "0") +
                                 (here->fileEncryption ? "1" : "0") + (here->listed ? "1" : "0") +
                                 here->joinMode + here->announcement + "|";
                }
                if (signature == last) continue;
                {
                    std::lock_guard<std::mutex> lock(self->pendingSendMutex_);
                    self->shareRoom_ = here && (here->kind == "group" || here->kind == "hall")
                        ? current : std::string();
                }
                last = signature;
                // 先报行数 + 当前会话，再逐行发，最后 ROOMS_END 收尾
                // —— 和协议里的 ROOMLIST / ROOMLIST_END 是同一个套路。
                self->SendLine("ROOMS\t" + std::to_string(rooms.size()) + "\t" + current);
                for (const auto& room : rooms) {
                    self->SendLine("ROOM\t" + room.id + "\t" + room.kind + "\t" + room.name + "\t" +
                                   std::to_string(room.members) + "\t" +
                                   std::to_string(room.maxMembers) + "\t" + room.myRole);
                }
                self->SendLine(std::string("ROOMS_END"));
                // 当前会话的 8 项设置，单独推给网页设置页。
                //
                // 为什么不塞进 ROOM 行：ROOM 已经是 7 段固定格式，聊天页按下标取值，
                // 再往后追加字段会牵动三个端的解析；而且设置只有「当前房间」用得着。
                if (here != nullptr) {
                    const std::pair<const char*, std::string> rows[] = {
                        {"name", here->name},
                        {"maxmembers", std::to_string(here->maxMembers)},
                        {"joinmode", here->joinMode},
                        {"listed", here->listed ? "true" : "false"},
                        {"cachemaxmb", std::to_string(here->cacheMaxMb)},
                        {"announcement", here->announcement},
                        {"importantnotice", here->importantNotice ? "true" : "false"},
                        {"fileencryption", here->fileEncryption ? "true" : "false"},
                    };
                    self->SendLine("SETTINGS\t" + here->id + "\t" + here->kind + "\t" +
                                   here->myRole + "\t" +
                                   std::to_string(sizeof(rows) / sizeof(rows[0])));
                    for (const auto& row : rows) {
                        self->SendLine(std::string("SETTING\t") + row.first + "\t" + row.second);
                    }
                    self->SendLine(std::string("SETTINGS_END"));
                }
            }
        }).detach();
    }

    bool closed() const { return closed_; }
    dchat::sock::Handle handle() const { return handle_; }

private:
    /**
     * 浏览器点了 `/get <附件id>`：先让网关把文件下到本机，再告诉浏览器来取。
     *
     * 下载是**异步**的（服务器一块块推过来），所以这里起一个线程轮询
     * FileTransfers::LocalPathFor()：拿到路径就登记 + 通知浏览器。
     * 不能阻塞在 WS 线程上等 —— 那条线程还要收浏览器的其他消息。
     */
    // ---- 房间面板要的三张列表：推结构化数据，不是一堆文字 ----

    void DumpGroupHits() {
        if (!core_) return;
        const auto& hits = core_->LastGroupHits();
        SendLine("GHITS\t" + std::to_string(hits.size()));
        for (const auto& hit : hits) {
            SendLine("GHIT\t" + hit.id + "\t" + hit.name + "\t" + std::to_string(hit.members) +
                     "\t" + std::to_string(hit.maxMembers) + "\t" + hit.joinMode);
        }
        SendLine(std::string("GHITS_END"));
    }

    void DumpMembers() {
        if (!core_) return;
        const auto& members = core_->CurrentMembers();
        SendLine("MEMBERS\t" + std::to_string(members.size()));
        for (const auto& member : members) {
            SendLine("MEMBER\t" + member.nick + "\t" + member.role + "\t" + member.display);
        }
        SendLine(std::string("MEMBERS_END"));
    }

    void DumpPending() {
        if (!core_) return;
        const auto& pending = core_->PendingRequests();
        SendLine("PENDING\t" + std::to_string(pending.size()));
        for (const std::string& nick : pending) SendLine("REQ\t" + nick);
        SendLine(std::string("PENDING_END"));
    }

    /**
     * 等这一批收全了再推。
     *
     * `kind`：0 = 搜索结果（等 GHIT_END），2 = 待审申请（等 GREQ_END）。
     * 轮询 50 ms、最多 4 秒；超时就把手上这份推过去——总比让面板一直转圈好。
     * 用版本号而不是 size() 判断，是因为两次搜索结果可能一样多。
     */
    void DumpWhenReady(int kind, unsigned before) {
        std::weak_ptr<Session> weak = shared_from_this();
        std::thread([weak, kind, before]() {
            for (int i = 0; i < 80; ++i) {
                std::this_thread::sleep_for(std::chrono::milliseconds(50));
                auto self = weak.lock();
                if (!self || !self->core_) return;
                const unsigned now = (kind == 0) ? self->core_->GroupHitsVersion()
                                                 : self->core_->PendingVersion();
                if (now == before) continue;
                if (kind == 0) self->DumpGroupHits();
                else self->DumpPending();
                return;
            }
            auto self = weak.lock();
            if (!self) return;
            if (kind == 0) self->DumpGroupHits();
            else self->DumpPending();
        }).detach();
    }

    void StartBrowserDownload(const std::string& id) {
        if (id.empty() || !core_) {
            SendLine(std::string("ERROR\t用法：/get <附件id>"));
            return;
        }
        dchat::FileTransfers& files = core_->Files();
        const std::string ready = files.LocalPathFor(id);
        if (!ready.empty()) {
            const std::string ticket = RememberDownloaded(id, ready);
            if (ticket.empty()) { SendLine("ERROR\t无法安全地提供附件下载"); return; }
            SendLine("FILE\t" + id + "\t" + FileNameOf(ready) + "\t" + ticket);
            return;
        }
        std::string error;
        if (!files.RequestDownload(id, &error)) {
            SendLine("ERROR\t下载失败：" + error);
            return;
        }
        SendLine("INFO\t正在从服务器取 " + id + " …");
        std::weak_ptr<Session> weak = shared_from_this();
        std::thread([weak, id]() {
            for (int i = 0; i < 600; ++i) {  // 最多等 60 秒
                std::this_thread::sleep_for(std::chrono::milliseconds(100));
                auto self = weak.lock();
                if (!self) return;
                if (!self->core_) return;
                const std::string path = self->core_->Files().LocalPathFor(id);
                if (path.empty()) continue;
                const std::string ticket = RememberDownloaded(id, path);
                if (ticket.empty()) { self->SendLine("ERROR\t无法安全地提供附件下载"); return; }
                self->SendLine("FILE\t" + id + "\t" + FileNameOf(path) + "\t" + ticket);
                return;
            }
            auto self = weak.lock();
            if (self) self->SendLine("ERROR\t下载超时：" + id);
        }).detach();
    }

    void DoLogin(const std::string& user, const std::string& password, bool wantRegister,
                 bool resuming = false) {
        {
            std::lock_guard<std::mutex> lock(authMutex_);
            pendingUser_ = user;
            pendingPassword_ = password;
            resuming_ = resuming;
        }
        if (core_) {
            core_->Disconnect();
            core_.reset();
        }
        core_ = std::make_unique<dchat::ChatCore>(this);
        dchat::ConnectOptions options;
        options.host = serverHost_;
        options.port = serverPort_;
        options.user = user;
        options.password = password;
        options.wantRegister = wantRegister;
        std::string error;
        SendLine(std::string("STATE\t连接中\t正在连 ") + serverHost_ + ":" +
                 std::to_string(serverPort_));
        if (!core_->Connect(options, &error)) {
            { std::lock_guard<std::mutex> lock(authMutex_); pendingPassword_.clear(); }
            std::fprintf(stderr, "[session] 登录失败：%s\n", error.c_str());
            std::fflush(stderr);
            SendLine("ERROR\t连接失败：" + error);
            SendLine(std::string("STATE\t未连接\t连接失败"));
            core_.reset();
        }
    }

    void DoSessionResume(const std::string& token) {
        {
            std::lock_guard<std::mutex> lock(authMutex_);
            pendingUser_.clear();
            pendingPassword_.clear();
            resuming_ = true;
        }
        if (core_) { core_->Disconnect(); core_.reset(); }
        core_ = std::make_unique<dchat::ChatCore>(this);
        dchat::ConnectOptions options;
        options.host = serverHost_;
        options.port = serverPort_;
        std::string error;
        SendLine("STATE\t连接中\t正在恢复会话");
        if (!core_->ConnectWithSession(options, token, &error)) {
            SendLine("ERROR\t会话恢复失败：" + error);
            SendLine("STATE\t未连接\t会话恢复失败");
            core_.reset();
        }
    }

    dchat::sock::Handle handle_ = dchat::sock::kInvalid;
    std::string serverHost_;
    int serverPort_ = 5555;
    std::unique_ptr<dchat::ChatCore> core_;
    std::mutex sendMutex_;
    unsigned long long uploadSerial_ = 0;
    bool closed_ = false;
    bool secureOrigin_ = false;
    bool resuming_ = false;
    std::mutex authMutex_;
    std::mutex pendingSendMutex_;
    std::string pendingSendId_;
    std::string pendingSendText_;
    std::string pendingSendRoom_;
    std::unique_ptr<dchat::shares::Pending> pendingApps_;
    std::string shareRoom_;
    std::chrono::steady_clock::time_point lastShare_;
    unsigned shareCount_ = 0;
    std::string resumeId_;
    std::string origin_;
    std::string pendingUser_;
    std::string activeUser_;
    std::string pendingPassword_;
};

std::mutex g_sessionsMutex;
std::vector<std::shared_ptr<Session>> g_sessions;
void BroadcastAvatar(const std::string& user) {
    std::vector<std::shared_ptr<Session>> sessions;
    { std::lock_guard<std::mutex> lock(g_sessionsMutex); sessions = g_sessions; }
    const std::string line = "AVATAR_UPDATED\t" + user + "\t" + std::to_string(std::time(nullptr));
    for (const auto& session : sessions) session->SendLine(line);
}

/** 组一个 WebSocket 文本帧。载荷小于 126 字节时用 7 位长度，够用（一行聊天不会超过）。 */
std::string MakeWsFrame(const std::string& text) {
    std::string frame;
    frame.push_back(static_cast<char>(0x81));  // FIN + opcode=1（文本）
    const std::size_t size = text.size();
    if (size < 126) {
        frame.push_back(static_cast<char>(size));
    } else if (size <= 0xFFFF) {
        frame.push_back(static_cast<char>(126));
        frame.push_back(static_cast<char>((size >> 8) & 0xFF));
        frame.push_back(static_cast<char>(size & 0xFF));
    } else {
        frame.push_back(static_cast<char>(127));
        for (int i = 7; i >= 0; --i) frame.push_back(static_cast<char>((size >> (i * 8)) & 0xFF));
    }
    frame += text;
    return frame;
}

void Session::SendLine(const std::string& text) {
    std::lock_guard<std::mutex> lock(sendMutex_);
    if (handle_ == dchat::sock::kInvalid) return;
    const std::string frame = MakeWsFrame(text);
    SendAll(handle_, frame.data(), frame.size());
}

}  // namespace

// ---------------------------------------------------------------- 内嵌页面
//
// 页面**嵌进二进制**而不是从磁盘读：部署时只拷一个可执行文件，不会出现
// "忘了拷 webd-page 目录，首页 404"这种事。要改界面就重新编，代价可以接受。
const char* kIndexHtml = R"HTML(<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>聊天工作台 · DChat</title>
<link rel="icon" href="/assets/home/mark.svg">
<script src="/assets/theme.js"></script>
<link rel="stylesheet" href="/assets/tokens.css">
<link rel="stylesheet" href="/assets/base.css">
<link rel="stylesheet" href="/assets/components.css">

<link rel="stylesheet" href="/assets/markdown.css">
<link rel="stylesheet" href="/assets/chat/page.css">
<link rel="stylesheet" href="/assets/chat/panel.css">
<link rel="stylesheet" href="/assets/chat/miniapp.css">
<link rel="stylesheet" href="/assets/chat/color-tools.css"></head><body class="auth-checking">
<header>
  <button id="menu" title="会话列表" aria-label="打开会话列表" aria-expanded="false" aria-controls="rooms"><svg class="icon"><use href="/assets/icons.svg#i-menu"/></svg></button>
  <b>DChat</b><span class="brand-note">Beyond Conversation.</span><span id="state" role="status">未连接</span>
  <button id="retryConnection" class="ghost" type="button" hidden>重试连接</button>
  <span class="u-inline-2"></span>
  <label for="themeMode" class="sr-only">界面主题</label>
  <select id="themeMode" aria-label="界面主题"><option value="system">跟随系统</option><option value="dark">深色</option><option value="light">浅色</option></select>
  <input id="accentColor" type="color" aria-label="主题色" title="主题色">
</header>
<main>
  <nav id="appRail" aria-label="主要导航">
    <button id="profileTrigger" class="rail-mark" aria-label="个人信息与设置" aria-expanded="false" aria-controls="profileMenu" title="个人信息与设置">D</button>
    <a class="rail-item active" href="/chat" title="聊天" aria-label="聊天" aria-current="page"><svg class="icon"><use href="/assets/icons.svg#i-chat"/></svg></a>
    <button id="btnPanel" class="rail-item" title="房间中心" aria-label="房间中心"><svg class="icon"><use href="/assets/icons.svg#i-grid"/></svg></button>
    <a id="rset" class="rail-item u-inline-3" href="#" title="房间设置" aria-label="房间设置"><svg class="icon"><use href="/assets/icons.svg#i-settings"/></svg></a>
    <a id="adminlink" class="rail-item u-inline-5" href="/admin" title="服务器管理" aria-label="服务器管理"><svg class="icon"><use href="/assets/icons.svg#i-shield"/></svg></a>
    <span class="rail-spacer"></span>
    <a class="rail-item" href="/apps" title="小程序广场" aria-label="小程序广场" target="_blank" rel="noopener"><svg class="icon" viewBox="0 0 24 24"><path stroke="currentColor" stroke-width="1.8" fill="none" d="M3 3h7v7H3zM14 14h7v7h-7zM3 14h7v7H3zM14 6.5h7M17.5 3v7"/></svg></a>
    <a class="rail-item" href="/download" title="下载客户端" aria-label="下载客户端"><svg class="icon"><use href="/assets/icons.svg#i-download"/></svg></a>
  </nav>
  <aside id="rooms" aria-label="会话列表"><div class="sidebar-heading">会话</div><div id="roomItems"></div></aside>
  <section class="conversation" aria-label="聊天">
    <div class="chat-head"><div><span class="eyebrow">当前会话</span><h1 id="where">选择会话</h1></div><div class="chat-head-actions"><button id="searchToggle" class="ghost" type="button" aria-label="搜索当前会话消息" aria-expanded="false" aria-controls="messageSearch" title="搜索消息">搜索消息</button><button id="contextToggle" class="ghost" aria-label="查看成员" aria-expanded="false" aria-controls="contextPanel" title="查看成员"><svg class="icon"><use href="/assets/icons.svg#i-users"/></svg><span>成员</span></button></div></div>
    <div id="historyViewBanner" hidden>正在查看历史消息附近的内容。<button id="returnLatest" type="button" class="ghost">返回最新消息</button></div>
    <div id="log" role="region" aria-label="聊天记录" tabindex="0"></div>
    <button id="newMessages" type="button" hidden aria-live="polite"></button>
<footer id="chatFooter">
  <div id="markdownEditor" class="markdown-editor" data-view="split" hidden>
    <div class="markdown-toolbar" role="toolbar" aria-label="Markdown 编辑工具">
      <strong>Markdown</strong>
      <button type="button" class="ghost" data-md-wrap="**" title="粗体">B</button>
      <button type="button" class="ghost" data-md-wrap="*" title="斜体"><em>I</em></button>
      <button type="button" class="ghost" data-md-prefix="## " title="标题">H</button>
      <button type="button" class="ghost" data-md-prefix="> " title="引用">❞</button>
      <button type="button" class="ghost" data-md-prefix="- " title="列表">☷</button>
      <button type="button" class="ghost" data-md-link title="链接">🔗</button>
      <button type="button" class="ghost" data-md-code title="代码块">&lt;/&gt;</button>
      <span class="toolbar-spacer"></span>
      <div class="markdown-views" role="group" aria-label="编辑器视图">
        <button type="button" class="ghost" data-md-view="edit">编辑</button>
        <button type="button" class="ghost" data-md-view="preview">预览</button>
        <button type="button" class="ghost active" data-md-view="split">原文 + 预览</button>
      </div>
      <button type="button" class="ghost" id="mdExit" aria-label="返回普通输入框">返回普通输入</button>
    </div>
    <div class="markdown-workspace">
      <textarea id="markdownSource" aria-label="Markdown 原文" spellcheck="false" placeholder="在这里编写 Markdown…"></textarea>
      <div id="markdownPreview" class="markdown-preview" role="region" aria-label="Markdown 预览"></div>
    </div>
  </div>
  <div class="composer-row">
  <div id="input" class="composer" contenteditable="true"
       role="textbox" aria-label="消息输入" aria-multiline="true"
       data-placeholder="说点什么…（Enter 发送，Shift+Enter 换行；可拖入/粘贴图片和文件）"></div>
  <button class="ghost" id="pick" disabled title="发文件（上限 __UPLOAD_MB__ MB）" aria-label="添加文件"><svg class="icon"><use href="/assets/icons.svg#i-clip"/></svg></button>
  <button class="ghost" id="mdPick" title="切换 Markdown 编辑模式" aria-label="切换 Markdown 编辑模式" aria-pressed="false">MD</button>
  <button class="ghost" id="clearDraft" type="button" title="清空当前会话草稿" aria-label="清空当前会话草稿">清空</button>
  <button class="ghost" id="mic" disabled title="按住说话（点一下开始，再点一下发送）" aria-label="录制语音"><svg class="icon"><use href="/assets/icons.svg#i-mic"/></svg></button>
  <button id="send" disabled>发送</button>
  </div>
  <div id="appShareNotice" hidden>
    <label><input id="sharePublic" type="checkbox" checked>生成公开链接，任何人可免登录运行</label>
    <label><input id="shareListed" type="checkbox" checked>同时展示在小程序广场</label>
  </div>
  <div id="sendStatus" role="status" aria-live="polite"></div>
</footer>
  </section>
  <aside id="messageSearch" aria-label="消息搜索" hidden>
    <div class="context-head"><strong>搜索消息</strong><button id="searchClose" class="ghost" type="button" aria-label="关闭消息搜索">关闭</button></div>
    <form id="messageSearchForm" autocomplete="off">
      <label for="messageSearchQuery">当前会话的消息内容</label>
      <input id="messageSearchQuery" type="search" maxlength="200" placeholder="输入关键词…">
      <label for="messageSearchSender">发送者（可选）</label>
      <input id="messageSearchSender" type="text" maxlength="64" placeholder="昵称">
      <button id="messageSearchSubmit" type="submit">搜索</button>
    </form>
    <div id="messageSearchStatus" role="status" aria-live="polite">搜索当前会话中仍保留的消息。</div>
    <div id="messageSearchResults" role="list"></div>
    <button id="messageSearchMore" type="button" class="ghost" hidden>加载更早结果</button>
  </aside>
  <aside id="contextPanel" aria-label="当前会话成员" hidden><div class="context-head"><strong>成员</strong><button id="refreshMembers" class="ghost" title="刷新成员">刷新</button></div><div id="memberItems" class="member-items">登录后可查看当前会话成员。</div></aside>
</main>
<input class="u-inline-6" type="file" id="file">
<div id="profileMenu" hidden role="menu" aria-label="个人信息与设置">
  <div class="profile-name"><span id="profileName">未登录</span><span class="profile-sub">DChat 账号</span></div>
  <button type="button" id="profileAccount" role="menuitem">账号与安全</button>
  <button type="button" id="profileAvatar" role="menuitem">更换头像</button>
  <input type="file" id="avatarFile" accept="image/png,image/jpeg,image/webp" hidden>
  <button type="button" id="profileAppearance" role="menuitem">外观设置</button>
  <button type="button" id="profileLogout" role="menuitem">退出登录</button>
</div>
<div id="commandPalette" hidden><div class="command-sheet" role="dialog" aria-modal="true" aria-label="快速操作">
  <input id="commandInput" type="search" aria-label="搜索会话和操作" placeholder="搜索会话或操作…" autocomplete="off">
  <div id="commandResults"></div>
</div></div>
<div id="login"><form id="loginForm">
  <div class="login-brand"><strong>DChat</strong><span>Beyond Conversation · 不止于聊天</span></div>
  <input id="user" placeholder="昵称" aria-label="昵称" autocomplete="username">
  <input id="pass" type="password" placeholder="密码" aria-label="密码" autocomplete="current-password">
  <!-- 上游由网关启动参数配置，浏览器不能改。 -->
  <input id="host" placeholder="服务器由网关统一配置" readonly title="服务器由网关管理员配置">
  <label class="u-inline-8">
    <input class="u-inline-9" type="checkbox" id="reg"> 没有账号，注册一个新的
  </label>
  <div class="login-hints"><div>HTTPS 下可自动恢复会话；密码不落浏览器。</div><div id="transportNote" role="status"></div></div>
  <button type="submit">连接</button>
  <div class="login-theme"><label for="loginThemeMode">外观</label><select id="loginThemeMode"><option value="system">跟随系统</option><option value="dark">深色</option><option value="light">浅色</option></select><input id="loginAccentColor" type="color" aria-label="主题色" title="主题色"></div>
  <div class="other">想装客户端？<a href="/download">下载 Windows / Android / Linux 版</a></div>
</form></div>
<dialog id="draftConflict" aria-labelledby="draftTitle">
  <h2 id="draftTitle">大厅里已有草稿</h2>
  <p>要把主页内容追加到这份草稿吗？发送前仍可编辑。</p>
  <form method="dialog"><button class="ghost" value="keep">仅保留原草稿</button><button value="append">追加主页内容</button></form>
</dialog>
<meta id="dchatConfig" data-room="__ROOM_ID__" data-upload-mb="__UPLOAD_MB__" data-chat-color="__CHATCOLOR__" data-admin="__ADMIN_ENABLED__">
<script src="/assets/auth.js"></script>
<script src="/assets/chat/avatar.js"></script>
<script src="/assets/chat/media-status.js"></script>
<script src="/assets/chat/drafts.js"></script>
<script src="/assets/chat/send-state.js"></script>
<script src="/assets/chat/reconnect.js"></script>
<script src="/assets/markdown.js"></script>
<script src="/assets/chat/chat-color.js"></script>
<script src="/assets/chat/miniapp.js"></script>
<script src="/assets/chat/app-links.js"></script>
<script src="/assets/chat/app.js"></script>
<script src="/assets/chat/voice-transcript.js"></script>
<script src="/assets/chat/message-search.js"></script>
<script src="/assets/chat/markdown-editor.js"></script>
__ROOM_CENTER__
<script src="/assets/bot/manage/page.js"></script>
<script src="/assets/chat/room-bot.js"></script>
<script src="/assets/chat/center.js"></script>
<script src="/assets/chat/color-tools.js"></script>
<script src="/assets/chat/extra.js"></script>
</body></html>
)HTML";

// ============================================================================
// 房间设置页（`/<房间名>/settings`）
//
// 数据来源：网关每秒比对一次当前会话的 8 项设置，变了就推 SETTINGS/SETTING 帧。
// 写回：浏览器发 `INPUT\t/set <项> <值>`，走和聊天框**同一条**路径
//       （ChatCore 翻译成 GSET，服务端按「我是不是这个群的主/管」校验）。
//       所以这里不拦权限——拦了也是假的，服务器才是权威。
// 群名和群公告由 ChatCore 负责 Base64 编码，这个页面传明文即可。
// ============================================================================
const char* kRoomSettingsHtml = R"HTML(<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>房间设置 · DChat</title>
<script src="/assets/theme.js"></script>
<link rel="stylesheet" href="/assets/tokens.css">
<link rel="stylesheet" href="/assets/base.css">
<link rel="stylesheet" href="/assets/components.css">

<link rel="stylesheet" href="/assets/room-settings/page.css"></head><body class="auth-checking">
<header>
  <a id="back" href="/chat">← 返回聊天</a>
  <b>房间设置</b>
  <span class="u-inline-1"></span>
  <span id="state" role="status">未连接</span>
</header>
<div class="wrap">
  <div id="msg" role="status" aria-live="polite"></div>
  <div class="u-inline-2" id="panel">
    <h2>基本信息</h2>
    <div class="row">
      <label class="nm" for="f-name">群聊名称</label>
      <div class="hint">1&ndash;32 个字符，所有人都会看到</div>
      <input type="text" id="f-name" maxlength="32">
    </div>
    <div class="row">
      <label class="nm" for="f-ann">群公告</label>
      <div class="hint">最多 500 个字符，进群时展示</div>
      <textarea id="f-ann" maxlength="500"></textarea>
    </div>
    <h2>访问与成员</h2>
    <div class="row">
      <label class="nm" for="f-join">加群方式</label>
      <div class="hint">别人加这个群时怎么处理</div>
      <select id="f-join">
        <option value="approval">管理员审核（默认）</option>
        <option value="direct">直接添加</option>
        <option value="auto">自动审核</option>
      </select>
    </div>
    <div class="row">
      <label class="nm" for="f-max">最大人数</label>
      <div class="hint">2&ndash;500 人</div>
      <input type="number" id="f-max" min="2" max="500" step="1">
    </div>
    <h2>消息与历史</h2>
    <div class="row">
      <label class="nm" for="f-cache">总缓存最大大小</label>
      <div class="hint">服务端为这个群保留的聊天记录 + 文件预算（MB）</div>
      <input type="number" id="f-cache" min="1" step="1">
    </div>
    <h2>发现与隐私</h2>
    <div class="row">
      <div class="nm">向公众展示</div>
      <div class="hint">打开后别人能用 /find 搜到这个群</div>
      <label class="toggle"><input type="checkbox" id="f-listed"> 允许被搜索到</label>
    </div>
    <div class="row">
      <div class="nm">消息重要提醒</div>
      <div class="hint">打开后群里的重要消息会额外提醒</div>
      <label class="toggle"><input type="checkbox" id="f-imp"> 启用重要提醒</label>
    </div>
    <div class="row">
      <div class="nm">群文件加密</div>
      <div class="hint">打开后这个群的文件落盘时加密（防磁盘 / 备份泄露）</div>
      <label class="toggle"><input type="checkbox" id="f-enc"> 加密存储群文件</label>
    </div>
    <button id="save">保存</button>
    <p class="hint u-inline-3" id="rolegap">
      你在这个群里不是群主或管理员，改不了这些设置。
    </p>
    <p class="hint">只有群主和管理员能改；服务器会再校验一次。</p>
  </div>
</div>
<div id="login"><form id="loginForm">
  <b class="u-inline-4">登录 dchat</b>
  <div class="hint" id="loginHint">改房间设置要先登录（只有群主和管理员改得动）</div>
  <label for="user">昵称</label><input type="text" id="user" placeholder="昵称" autocomplete="username">
  <label for="pass">密码</label><input type="password" id="pass" placeholder="密码" autocomplete="current-password">
  <label for="host">连接网关</label><input type="text" id="host" value="本站网关" readonly>
  <button type="submit">登录</button>
</form></div>
<meta id="dchatConfig" data-room="__ROOM_ID__">
<script src="/assets/auth.js"></script>
<script src="/assets/room-settings/page.js"></script>
</body></html>
)HTML";

const char* kDownloadHtml = R"HTML(<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>下载 · DChat</title>
<script src="/assets/theme.js"></script>
<link rel="stylesheet" href="/assets/tokens.css">
<link rel="stylesheet" href="/assets/base.css">
<link rel="stylesheet" href="/assets/components.css">

<link rel="stylesheet" href="/assets/download/page.css"></head><body><main class="wrap">
<h1>DChat 下载</h1>
<p class="sub">选择适合设备的发布文件；源码包若已发布，也会列在下方。</p>
<p id="releaseInfo" class="meta" role="status">正在读取发布信息…</p>
<div id="list" aria-live="polite"></div>
<section class="foot" aria-label="使用与校验说明">
  <p>网页版就在这个站里：<a href="/chat">打开聊天</a></p>
  <p>下载后可对照 <a href="/dl/SHA256SUMS">SHA256SUMS</a> 校验文件：</p>
  <div class="verify-commands"><code>sha256sum 文件名</code>
    <span>Windows：</span><code>certutil -hashfile 文件名 SHA256</code></div>
</section>
</main>
<script src="/assets/download/page.js"></script></body></html>
)HTML";

namespace {

struct Config {
    int port = 8080;
    std::string bindHost = "0.0.0.0";
    std::string serverHost = "127.0.0.1";
    int serverPort = 5555;
    std::string dlDir = "./dchat-downloads";
    // 管理通道：指向服务器 --admin-port 开的那个**仅回环**端口。
    // 0 = 不启用管理员页面（此时 /admin 直接 404，攻击面为零）。
    std::string adminHost = "127.0.0.1";
    int adminPort = 0;
    std::string adminTokenFile = "/var/lib/dchat/dchat-admin-token.txt";
    // op 名单（服务器工作目录里的 dchat-admins.txt）。
    //
    // 网页管理页的**唯一**权限依据就是它：昵称在名单里 = op = 能进 /admin。
    // 注意这是「读文件」而不是问服务器——服务器那边 IsOp() 用的是内存表，
    // 但 /op 和 /deop **改完立刻落盘**，所以读文件拿到的就是当前名单。
    std::string adminsFile = "dchat-admins.txt";
};

// 定义在文件后半部分（ServeConnection 之后）；这里先声明，路由那边要用。
void ServeAdmin(dchat::sock::Handle handle, const std::string& rawRequest);

/** 房间 ID 的合法性校验（定义在后面，房间路由那边）。 */
std::string ErrorPage(int code, const std::string& explanation);
extern const char* kPageCsp;

/**
 * `/room/<群>/bot` 这种"单群管理页"的地址。
 *
 * 形状固定四段：room / <群ID> / bot（末尾斜杠可省）。房间 ID 走 IsWebRoomId，
 * 免得把奇怪的路径转发给机器人。
 */
bool IsRoomBotPath(const std::string& route) {
    if (route.rfind("/room/", 0) != 0) return false;
    const std::size_t first = route.find('/', 6);
    if (first == std::string::npos) return false;
    const std::string room = route.substr(6, first - 6);
    if (room.empty() || !IsWebRoomId(room)) return false;
    std::string tail = route.substr(first);
    while (!tail.empty() && tail.back() == '/') tail.pop_back();
    // /room/<群>/bot            老入口（机器人那边跳到 manage）
    // /room/<群>/bot/manage     这个群的机器人总览
    // /room/<群>/bot/api-key    填这个群的 API Key
    return tail == "/bot" || tail == "/bot/manage" || tail == "/bot/api-key";
}

/** 给浏览器回一个最小的纯文本响应（转发失败时用）。 */
void SendPlain(dchat::sock::Handle client, int code, const std::string& text) {
    const std::string body = text + "\n";
    const std::string head = "HTTP/1.1 " + std::to_string(code) + " Error\r\n" +
                             "Content-Type: text/plain; charset=utf-8\r\n"
                             "Content-Length: " + std::to_string(body.size()) +
                             "\r\nConnection: close\r\n\r\n";
    SendAll(client, head.data(), head.size());
    SendAll(client, body.data(), body.size());
}

void SendHtmlError(dchat::sock::Handle client, int code, const std::string& reason,
                   const std::string& explanation) {
    const std::string body = ErrorPage(code, explanation);
    const std::string head = "HTTP/1.1 " + std::to_string(code) + " " + reason +
        "\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " +
        std::to_string(body.size()) + "\r\nCache-Control: no-store\r\n"
        "X-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n"
        "X-Frame-Options: DENY\r\nContent-Security-Policy: " + std::string(kPageCsp) +
        "\r\nConnection: close\r\n\r\n";
    SendAll(client, head.data(), head.size());
    SendAll(client, body.data(), body.size());
}

/**
 * 把 /bot/* 原样转给机器人自己的管理界面（127.0.0.1:8731）。
 *
 * 为什么走这条而不是让用户再开一个端口：8080 本来就是公网入口，机器人界面挂在
 * 它下面等于"像 /admin 一样直接打开"。**鉴权不在网关做** —— 机器人自己用
 * dchat 账号登录、按 op/群主判权限；这里再拦一道只会多出第二套会走样的规则。
 */
void ProxyToBot(dchat::sock::Handle client, const std::string& rawRequest,
                const std::string& path) {
    constexpr const char* kBotHost = "127.0.0.1";
    constexpr int kBotPort = 8731;

    const std::size_t lineEnd = rawRequest.find("\r\n");
    const std::string firstLine =
        rawRequest.substr(0, lineEnd == std::string::npos ? rawRequest.size() : lineEnd);
    const std::size_t space = firstLine.find(' ');
    const std::string method = space == std::string::npos ? std::string("GET")
                                                          : firstLine.substr(0, space);
    // 去掉 /bot 前缀：/bot/ -> /，/bot/api/state -> /api/state
    std::string target = path;
    if (target.rfind("/bot", 0) == 0) target = target.substr(4);
    if (target.empty() || target[0] != '/') target = "/" + target;

    // 请求体：头块之后的全部字节
    const std::size_t bodyAt = rawRequest.find("\r\n\r\n");
    const std::string body =
        bodyAt == std::string::npos ? std::string() : rawRequest.substr(bodyAt + 4);

    // 保留浏览器访问的 Host，让 Bot 能严格比较 Origin；连接目标仍固定为回环地址。
    std::string browserHost = "127.0.0.1:" + std::to_string(kBotPort);
    const std::string lowerHead = Lower(rawRequest.substr(0, bodyAt));
    const std::size_t hostAt = lowerHead.find("\r\nhost:");
    if (hostAt != std::string::npos) {
        const std::size_t valueAt = hostAt + 7;
        const std::size_t valueEnd = rawRequest.find("\r\n", valueAt);
        browserHost = Trim(rawRequest.substr(valueAt, valueEnd - valueAt));
    }
    std::string upstreamRequest = method + " " + target + " HTTP/1.1\r\n" +
                                  "Host: " + browserHost + "\r\n";
    // 逐行搬运，跳过逐跳头（Connection/Upgrade/…）和 Host
    if (lineEnd != std::string::npos) {
        std::size_t at = lineEnd + 2;
        while (at < rawRequest.size()) {
            const std::size_t end = rawRequest.find("\r\n", at);
            if (end == std::string::npos || end == at) break;  // 空行 = 头结束
            const std::string line = rawRequest.substr(at, end - at);
            const std::string lower = Lower(line);
            if (lower.rfind("host:", 0) != 0 && lower.rfind("connection:", 0) != 0 &&
                lower.rfind("upgrade:", 0) != 0 && lower.rfind("keep-alive:", 0) != 0 &&
                lower.rfind("te:", 0) != 0 && lower.rfind("transfer-encoding:", 0) != 0) {
                upstreamRequest += line + "\r\n";
            }
            at = end + 2;
        }
    }
    upstreamRequest += "Connection: close\r\n\r\n";
    upstreamRequest += body;

    const dchat::sock::Handle upstream = dchat::sock::CreateTcp();
    if (upstream == dchat::sock::kInvalid) {
        SendHtmlError(client, 502, "Bad Gateway", "机器人暂时不可用，请稍后重试。");
        return;
    }
    dchat::sock::SetNoSigpipe(upstream);
    dchat::sock::SetReceiveTimeout(upstream, 15000);
    const dchat::sock::Address address = dchat::sock::MakeAddress(kBotHost, kBotPort);
    if (::connect(upstream, reinterpret_cast<const sockaddr*>(&address), sizeof(address)) != 0) {
        dchat::sock::Close(upstream);
        SendHtmlError(client, 502, "Bad Gateway", "机器人暂时不可用，请稍后重试。");
        return;
    }
    SendAll(upstream, upstreamRequest.data(), upstreamRequest.size());
    char chunk[8192];
    while (true) {
        const std::ptrdiff_t got = dchat::sock::Receive(upstream, chunk, sizeof(chunk));
        if (got <= 0) break;
        if (!SendAll(client, chunk, static_cast<std::size_t>(got))) break;
    }
    dchat::sock::Close(upstream);
}

Config g_config;
const char* kPageCsp =
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; "
    "connect-src 'self' ws: wss:; media-src 'self' blob: data:; font-src 'self'; "
    "form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'";

std::string JsonString(const std::string& value) {
    static const char* digits = "0123456789abcdef";
    std::string out = "\"";
    for (unsigned char ch : value) {
        if (ch == '"' || ch == '\\') { out.push_back('\\'); out.push_back(static_cast<char>(ch)); }
        else if (ch < 0x20) { out += "\\u00"; out.push_back(digits[ch >> 4]); out.push_back(digits[ch & 15]); }
        else out.push_back(static_cast<char>(ch));
    }
    return out + '"';
}

std::string ReleaseManifest() {
    namespace fs = std::filesystem;
    const fs::path directory(g_config.dlDir);
    std::map<std::string, std::string> hashes;
    std::ifstream sums(directory / "SHA256SUMS");
    std::string line;
    while (std::getline(sums, line)) {
        std::istringstream words(line);
        std::string hash, name;
        words >> hash >> name;
        if (!name.empty() && name[0] == '*') name.erase(0, 1);
        if (hash.size() == 64 && SafeReleaseName(name) &&
            std::all_of(hash.begin(), hash.end(), [](unsigned char ch) { return std::isxdigit(ch) != 0; }))
            hashes[name] = hash;
    }
    auto readMeta = [&](const char* name) {
        std::ifstream input(directory / name);
        std::string value;
        std::getline(input, value);
        return Trim(value).substr(0, 100);
    };
    const std::string version = readMeta("VERSION");
    const std::string revision = readMeta("REVISION");
    std::string json = "{\"version\":" + JsonString(version) +
                       ",\"revision\":" + JsonString(revision) + ",\"files\":[";
    std::vector<fs::path> files;
    std::error_code ec;
    for (fs::directory_iterator it(directory, ec), end; !ec && it != end; it.increment(ec)) {
        if (!it->is_symlink(ec) && it->is_regular_file(ec) &&
            SafeReleaseName(it->path().filename().string())) files.push_back(it->path());
    }
    std::sort(files.begin(), files.end());
    for (const fs::path& file : files) {
        const std::string name = file.filename().string();
        if (name == "SHA256SUMS" || name == "VERSION" || name == "REVISION") continue;
        const auto hash = hashes.find(name);
        if (hash == hashes.end()) continue; // only publish verified release files
        struct stat info{};
        if (::stat(file.string().c_str(), &info) != 0 || info.st_size < 0) continue;
        char date[32] = {};
        std::tm utc{};
        if (gmtime_r(&info.st_mtime, &utc) != nullptr)
            std::strftime(date, sizeof(date), "%Y-%m-%d", &utc);
        const std::string lowerName = Lower(name);
        const char* platform = lowerName.find("android") != std::string::npos ||
            lowerName.find(".apk") != std::string::npos ? "Android" :
            lowerName.find("windows") != std::string::npos ? "Windows" :
            lowerName.find("linux") != std::string::npos ? "Linux" :
            lowerName.find("source") != std::string::npos ? "源码" : "其他";
        const char* arch = lowerName.find("arm64") != std::string::npos ||
            lowerName.find("aarch64") != std::string::npos ? "arm64" :
            lowerName.find("x64") != std::string::npos ||
            lowerName.find("x86_64") != std::string::npos ? "x86_64" : "未标注";
        if (json.back() != '[') json.push_back(',');
        json += "{\"name\":" + JsonString(name) + ",\"platform\":" + JsonString(platform) +
                ",\"arch\":" + JsonString(arch) + ",\"size\":" +
                std::to_string(static_cast<unsigned long long>(info.st_size)) +
                ",\"sha256\":" + JsonString(hash->second) +
                ",\"date\":" + JsonString(date) + "}";
    }
    return json + "]}";
}

bool ReadRequest(dchat::sock::Handle handle, std::string* out) {
    std::string buffer;
    char chunk[4096];
    std::size_t headerEnd = std::string::npos;
    while ((headerEnd = buffer.find("\r\n\r\n")) == std::string::npos) {
        const std::ptrdiff_t got = dchat::sock::Receive(handle, chunk, sizeof(chunk));
        if (got <= 0) return false;
        buffer.append(chunk, static_cast<std::size_t>(got));
        if (buffer.size() > 64 * 1024) return false;  // 请求头不该这么大
    }

    // **请求体也要读**。之前只读到请求头结束就返回，于是表单 POST 上来 body 是空的
    // —— 登录密码根本收不到。按 Content-Length 把剩余字节读完再交出去。
    std::size_t contentLength = 0;
    {
        const std::string head = Lower(buffer.substr(0, headerEnd));
        const std::string needle = "content-length:";
        const std::size_t at = head.find(needle);
        if (at != std::string::npos) {
            contentLength = static_cast<std::size_t>(
                std::atoi(buffer.c_str() + static_cast<std::ptrdiff_t>(at + needle.size())));
        }
    }
    if (contentLength > 64 * 1024) return false;  // 不信任客户端声明的长度
    const std::size_t want = headerEnd + 4 + contentLength;
    while (buffer.size() < want) {
        const std::ptrdiff_t got = dchat::sock::Receive(handle, chunk, sizeof(chunk));
        if (got <= 0) break;
        buffer.append(chunk, static_cast<std::size_t>(got));
    }
    *out = buffer;
    return true;
}

// ============================================================================
// 房间页的路由与注入
//
// URL 约定：
//   /                  聊天，不预设房间（和以前一样）
//   /<房间名>            聊天，登录后自动进这个房间
//   /<房间名>/settings   这个房间的设置
//   /admin             服务器整体设置（chatrule），和房间分开
// ============================================================================

/**
 * 一段 path 能不能当房间号用。
 *
 * **字符集收得很死是故意的**：这个值会被填进页面里的 JS 字符串字面量
 * （`window.DCHAT_ROOM = "..."`），放宽就等于开一个 XSS 口子。
 * 服务器那边的群 ID 本来就是 [a-z0-9_-]，所以这个限制挡不住合法的群。
 * 大厅是 "hall"，私聊是 "dm-xxxx"，同样落在这个集合里。
 */
bool IsWebRoomId(const std::string& text) {
    if (text.size() < 2 || text.size() > 64) return false;
    for (char ch : text) {
        const bool digit = ch >= '0' && ch <= '9';
        const bool lower = ch >= 'a' && ch <= 'z';
        if (!digit && !lower && ch != '_' && ch != '-') return false;
    }
    // 房间名就是房间名，不需要保留字黑名单了 —— 房间全在 /room/ 下面，
    // 和 /admin、/download 这些静态路径不在同一个命名空间。
    // 唯一还要收死的是字符集：这个值会进页面里的 JS 字符串字面量。
    return true;
}

/** 把页面里的占位符换成实际值。房间号已过 IsWebRoomId，不含要转义的字符；上限是数字。 */
std::string FillPage(const char* page, const std::string& roomId) {
    std::string html = page;
    auto replaceAll = [&html](const std::string& token, const std::string& value) {
        std::size_t at = html.find(token);
        while (at != std::string::npos) {
            html.replace(at, token.size(), value);
            at = html.find(token, at + value.size());
        }
    };
    if (page == kIndexHtml) {
        replaceAll("__ROOM_CENTER__", dchat::web::chat_center_html);
        // Clone only our compiled form into a shadow root. No remote markup or scripts.
        const std::string bot = dchat::dshbot::kUiPage;
        const auto begin = bot.find("<body>");
        const auto end = bot.find("<script", begin);
        if (begin != std::string::npos && end != std::string::npos)
            replaceAll("__ROOM_BOT_FORM__", bot.substr(begin + 6, end - begin - 6));
    }
    replaceAll("__ROOM_ID__", roomId);
    replaceAll("__ADMIN_ENABLED__", g_config.adminPort > 0 ? "true" : "false");
    // 上传上限放进页面，页面上的提示文字和前端那道预检才和服务器一致
    replaceAll("__UPLOAD_MB__", std::to_string(WebUploadLimitMb()));
    // 服务器有没有开彩色聊天（chatcolor 规则），页面据此决定渲不渲染色码
    replaceAll("__CHATCOLOR__", ChatColorEnabled() ? "true" : "false");
    return html;
}

class ArenaSocket {
    dchat::sock::Handle handle_;
    dchat::arena::Connection player_;
    bool done_ = false;
public:
    explicit ArenaSocket(dchat::sock::Handle handle):handle_(handle){}
    void Close(){ done_=true; }
    bool closed() const { return done_; }
    void OnBrowserLine(const std::string& line){
        const auto state=player_.receive(line);
        if(state.empty()){ Close(); return; }
        const auto frame=MakeWsFrame(state);
        if(!SendAll(handle_,frame.data(),frame.size()) || state.find("\"error\"")!=std::string::npos) Close();
    }
};

void ServeConnection(dchat::sock::Handle handle) {
    dchat::sock::SetNoSigpipe(handle);
    dchat::sock::SetNoDelay(handle);
    dchat::sock::SetReceiveTimeout(handle, 30000);

    std::string request;
    if (!ReadRequest(handle, &request)) {
        dchat::sock::Close(handle);
        return;
    }

    // ---- 第一行：请求行 ----
    const std::size_t lineEnd = request.find("\r\n");
    std::string firstLine = request.substr(0, lineEnd == std::string::npos ? request.size() : lineEnd);
    std::string method;
    std::string path;
    {
        const std::size_t sp1 = firstLine.find(' ');
        const std::size_t sp2 = firstLine.rfind(' ');
        if (sp1 != std::string::npos && sp2 != std::string::npos && sp2 > sp1) {
            method = firstLine.substr(0, sp1);
            path = firstLine.substr(sp1 + 1, sp2 - sp1 - 1);
        }
    }
    const std::string headers = Lower(request);

    // ---- WebSocket 升级 ----
    if (headers.find("upgrade: websocket") != std::string::npos) {
        const std::string upgradePath = path.substr(0, path.find('?'));
        const bool arena = upgradePath == "/arena/ws";
        if (method != "GET" || (!arena && upgradePath != "/ws")) {
            SendPlain(handle, 404, "WebSocket endpoint not found");
            dchat::sock::Close(handle);
            return;
        }
        auto headerValue = [&](const std::string& name) {
            const std::string needle = "\r\n" + name + ":";
            const std::size_t at = headers.find(needle);
            if (at == std::string::npos) return std::string();
            std::size_t begin = at + needle.size();
            while (begin < headers.size() && (headers[begin] == ' ' || headers[begin] == '\t')) ++begin;
            const std::size_t end = headers.find("\r\n", begin);
            return headers.substr(begin, end == std::string::npos ? std::string::npos : end - begin);
        };
        const std::string origin = headerValue("origin");
        const std::string requestedHost = headerValue("host");
        if (origin.empty() || requestedHost.empty() ||
            (origin != "http://" + requestedHost &&
             origin != "https://" + requestedHost)) {
            SendPlain(handle, 403, "WebSocket origin rejected");
            dchat::sock::Close(handle);
            return;
        }
        std::string key;
        {
            const std::string needle = "sec-websocket-key:";
            const std::size_t at = headers.find(needle);
            if (at != std::string::npos) {
                std::size_t begin = at + needle.size();
                while (begin < headers.size() && (headers[begin] == ' ' || headers[begin] == '\t')) {
                    ++begin;
                }
                const std::size_t end = headers.find("\r\n", begin);
                key = request.substr(begin, end == std::string::npos ? std::string::npos : end - begin);
            }
        }
        if (key.empty()) {
            dchat::sock::Close(handle);
            return;
        }
        Sha1 sha;
        const std::string accept =
            dchat::Base64Encode(sha.Digest(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"));
        const std::string reply = "HTTP/1.1 101 Switching Protocols\r\n"
                                  "Upgrade: websocket\r\nConnection: Upgrade\r\n"
                                  "Sec-WebSocket-Accept: " + accept + "\r\n\r\n";
        SendAll(handle, reply.data(), reply.size());

        auto receiveFrames = [&](auto& session) {
            // ---- WebSocket 帧循环：浏览器发来的帧一律带掩码（RFC 6455 要求） ----
            std::string pending;
            // 跨帧拼接用：浏览器把大消息拆成多帧时，要等 FIN 才算收完一条
            std::string frameMessage;
            bool frameInMessage = false;
            char buffer[4096];
            int idleTimeouts = 0;
            const std::size_t maxWsMessage = arena ? 128 :
                (static_cast<std::size_t>(WebUploadLimitMb()) * 1024ull * 1024ull + 2) / 3 * 4 + 4096;
            while (!session->closed()) {
                const std::ptrdiff_t got = dchat::sock::Receive(handle, buffer, sizeof(buffer));
                if (got == 0) {
                    std::fprintf(stderr, "[ws] 对端关闭连接\n");
                    std::fflush(stderr);
                    break;
                }
                if (got < 0) {
                    // **超时不是断开**。这里以前写成 `got <= 0 -> break`，等于给浏览器
                    // 加了个"30 秒不说话就踢掉"的规则——用户看到的"自动断联"就是它。
                    //
                    // 现在：超时就继续等，只数着次数。连续 120 次（30 秒 × 120 = 1 小时）
                    // 一次数据都没有，才认为连接是死的，免得线程永远挂着。
                    if (arena || ++idleTimeouts >= 120) {
                        std::fprintf(stderr, "[ws] 连续 1 小时无数据，判定为死连接\n");
                        std::fflush(stderr);
                        break;
                    }
                    continue;
                }
                idleTimeouts = 0;
                pending.append(buffer, static_cast<std::size_t>(got));
                while (pending.size() >= 2 && !session->closed()) {
                    const unsigned char b0 = static_cast<unsigned char>(pending[0]);
                    const unsigned char b1 = static_cast<unsigned char>(pending[1]);
                    const int opcode = b0 & 0x0F;
                    std::size_t length = b1 & 0x7F;
                    std::size_t offset = 2;
                    if (length == 126) {
                        if (pending.size() < 4) break;
                        length = (static_cast<unsigned char>(pending[2]) << 8) |
                                 static_cast<unsigned char>(pending[3]);
                        offset = 4;
                    } else if (length == 127) {
                        if (pending.size() < 10) break;
                        length = 0;
                        for (int i = 0; i < 8; ++i) {
                            length = (length << 8) | static_cast<unsigned char>(pending[2 + i]);
                        }
                        offset = 10;
                    }
                    const bool masked = (b1 & 0x80) != 0;
                    if (!masked || length > maxWsMessage || frameMessage.size() > maxWsMessage - length) {
                        session->Close();
                        break;
                    }
                    const std::size_t maskBytes = masked ? 4 : 0;
                    if (pending.size() < offset + maskBytes + length) break;
                    std::string payload = pending.substr(offset + maskBytes, length);
                    if (masked) {
                        for (std::size_t i = 0; i < payload.size(); ++i) {
                            payload[i] = static_cast<char>(payload[i] ^
                                                           pending[offset + (i % 4)]);
                        }
                    }
                    pending.erase(0, offset + maskBytes + length);
                    if (opcode == 0x8) {  // close
                        session->Close();
                        break;
                    }
                    if (opcode == 0x9) {  // ping -> pong
                        std::string pong;
                        pong.push_back(static_cast<char>(0x8A));
                        pong.push_back(static_cast<char>(payload.size()));
                        pong += payload;
                        SendAll(handle, pong.data(), pong.size());
                        continue;
                    }
                    if (opcode == 0x1 || opcode == 0x0) {
                        // ⚠️ 浏览器发大包（几 MB 的上传）时会**拆成多帧**：
                        // 第一帧 opcode=1，后面都是 opcode=0（continuation），FIN 位才表示结束。
                        // 以前每帧都当成一条独立命令，于是 base64 被切成一堆碎片：
                        // 网关报「上传内容解码失败」，服务端收到一堆「不认识的消息」。
                        if (opcode == 0x1) {
                            frameMessage = payload;
                        } else if (frameInMessage) {
                            frameMessage += payload;
                        }
                        frameInMessage = (opcode == 0x1) || frameInMessage;
                        if ((b0 & 0x80) != 0) {  // FIN：整条消息收齐了
                            session->OnBrowserLine(frameMessage);
                            frameMessage.clear();
                            frameInMessage = false;
                        }
                        continue;
                    }
                }   // while (pending.size() >= 2)
            }
            session->Close();
        };
        if (arena) {
            dchat::sock::SetReceiveTimeout(handle, 10000);
            auto game = std::make_unique<ArenaSocket>(handle);
            receiveFrames(game);
            dchat::sock::Close(handle);
            return;
        }

        // 上游只能由网关启动参数指定，浏览器不能让公网网关连接任意内网主机。
        std::string host = g_config.serverHost;
        int port = g_config.serverPort;
        std::fprintf(stderr, "[session] 上游 %s:%d\n", host.c_str(), port);
        std::fflush(stderr);

        const std::string resumeId = CookieValue(headers, request, "dchat_session");
        auto session = std::make_shared<Session>(handle, host, port,
            origin.rfind("https://", 0) == 0, resumeId, origin);
        {
            std::lock_guard<std::mutex> lock(g_sessionsMutex);
            g_sessions.push_back(session);
        }
        session->Start();
        receiveFrames(session);
        {
            std::lock_guard<std::mutex> lock(g_sessionsMutex);
            g_sessions.erase(std::remove(g_sessions.begin(), g_sessions.end(), session),
                             g_sessions.end());
        }
        return;
    }

    // ---- 普通 HTTP：页面 + 静态下载 ----
    auto reply = [&](const std::string& status, const std::string& type,
                     const std::string& body, bool chat = false) {
        const int code = std::atoi(status.c_str());
        const bool htmlError = code >= 400 && type.rfind("text/plain", 0) == 0 && method == "GET";
        const std::string responseBody = htmlError ? ErrorPage(code, body) : body;
        const std::string responseType = htmlError ? "text/html; charset=utf-8" : type;
        const std::string head = "HTTP/1.1 " + status +
                                 "\r\nContent-Type: " + responseType +
                                 "\r\nContent-Length: " + std::to_string(responseBody.size()) +
                                 "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff"
                                 "\r\nReferrer-Policy: no-referrer\r\nPermissions-Policy: camera=(), geolocation=()"
                                 "\r\nContent-Security-Policy: " + std::string(kPageCsp) +
                                 (chat ? "; frame-src 'self'" : "") +
                                 "\r\nX-Frame-Options: DENY\r\nConnection: close\r\n\r\n";
        SendAll(handle, head.data(), head.size());
        if (method != "HEAD") SendAll(handle, responseBody.data(), responseBody.size());
    };

    // 路由要**剥掉查询串**再比：`/?_=123` 之前直接 404（截图时踩到的）。
    // 注意 WebSocket 分支在上面，那条要用查询串里的 ?server=，不能用这个。
    std::string route = path;
    const std::size_t qmark = route.find('?');
    if (qmark != std::string::npos) route = route.substr(0, qmark);

    const auto headerEnd = request.find("\r\n\r\n");
    auto starHeader = [&](const std::string& name) {
        const auto at = headers.find("\r\n" + name + ":");
        if (at == std::string::npos || at >= headerEnd) return std::string();
        const auto begin = at + name.size() + 3;
        return Trim(request.substr(begin,request.find("\r\n",begin)-begin));
    };
    const bool beyond_horizon = route == "/horizon" || route == "/horizon.html";
    const bool tidal_game = beyond_horizon || route == "/tides" || route == "/tides.html";
    if (tidal_game || route == "/glimmer" || route == "/glimmer.html") {
        if (method != "GET" && method != "HEAD") {
            reply("405 Method Not Allowed","text/plain","Method not allowed");
        } else {
            // The same self-contained file is playable online and downloadable.
            // Only the trusted, compiled-in campaign needs a real origin for local saves.
            const std::string_view doc = tidal_game ? dchat::web::tides_index_html : dchat::web::glimmer_index_html;
            // Pin the scripts of the immutable first-party document, never uploaded HTML.
            static const std::string tides_scripts = []() -> std::string {
                std::string_view page = dchat::web::tides_index_html;
                std::string hashes;
                for (;;) {
                    const auto start = page.find("<script>");
                    if (start == std::string_view::npos) break;
                    page.remove_prefix(start + 8);
                    const auto end = page.find("</script>");
                    std::vector<unsigned char> digest;
                    if (end == std::string_view::npos ||
                        !dchat::BackendSha256(reinterpret_cast<const unsigned char*>(page.data()), end, &digest))
                        return "'none'";
                    hashes += "'sha256-" + dchat::Base64Encode(digest.data(), digest.size()) + "' ";
                    page.remove_prefix(end + 9);
                }
                return hashes.empty() ? "'none'" : hashes;
            }();
            const std::string policy = tidal_game
                ? "default-src 'none'; script-src " + tides_scripts + "; "
                : "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; ";
            const std::string disposition = route == "/horizon.html"
                ? "Content-Disposition: attachment; filename=\"Glimmer-Horizon.html\"\r\n"
                : route == "/tides.html"
                ? "Content-Disposition: attachment; filename=\"Glimmer-Tides.html\"\r\n"
                : route == "/glimmer.html" ? "Content-Disposition: attachment; filename=\"Glimmer-Island.html\"\r\n" : "";
            const std::string head="HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n"
                "Cache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\n"
                "Referrer-Policy: no-referrer\r\nX-Frame-Options: DENY\r\n"
                "Content-Security-Policy: " + policy +
                "style-src 'unsafe-inline'; img-src data:; "
                "connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\n"
                +disposition+"Content-Length: "+std::to_string(doc.size())+"\r\nConnection: close\r\n\r\n";
            SendAll(handle,head.data(),head.size());
            if (method=="GET") SendAll(handle,doc.data(),doc.size());
        }
        dchat::sock::Close(handle);
        return;
    }
    if (route == "/arena") {
        if (method=="GET" || method=="HEAD") {
            std::string html=dchat::web::arena_index_html;
            html.replace(html.find("__ARENA__"),9,dchat::arena::Match().state(0,true));
            reply("200 OK","text/html; charset=utf-8",html);
        }
        else reply("405 Method Not Allowed","text/plain","Method not allowed");
        dchat::sock::Close(handle);
        return;
    }
    if (route == "/apps" || route == "/apps/catalog" || route == "/apps/activity") {
        if (route == "/apps/activity") {
            const auto host = starHeader("host"), origin = starHeader("origin");
            const auto event = starHeader("x-app-event");
            if (method != "POST" || host.empty() ||
                (origin != "https://"+host && origin != "http://"+host) ||
                (event!="open" && event!="engaged")) {
                reply("403 Forbidden","text/plain","Forbidden");
            } else {
                appShares.Activity(starHeader("x-app-id"),starHeader("x-app-visitor"),event=="engaged");
                reply("204 No Content","text/plain","");
            }
        } else if (method!="GET" && method!="HEAD") {
            reply("405 Method Not Allowed","text/plain","Method not allowed");
        } else if (route == "/apps") {
            reply("200 OK","text/html; charset=utf-8",dchat::web::plaza_index_html);
        } else {
            std::string json="[";
            for (const auto& item : appShares.Gallery()) {
                if (json.size()>1) json+=",";
                json+="{\"path\":"+JsonString(item.path)+",\"title\":"+JsonString(item.title)+
                      ",\"created\":"+std::to_string(item.created)+",\"visitors\":"+std::to_string(item.visitors)+
                      ",\"engaged\":"+std::to_string(item.engaged)+",\"returning\":"+std::to_string(item.returning)+"}";
            }
            reply("200 OK","application/json; charset=utf-8",json+"]");
        }
        dchat::sock::Close(handle);
        return;
    }
    auto starEnabled = [&] {
        return dchat::star::Enabled(starHeader("host"), starHeader("x-forwarded-proto") == "https");
    };
    if (route.rfind("/github/star/",0) == 0) {
        if (!starEnabled()) { reply("404 Not Found","text/plain","GitHub App unavailable"); return; }
        std::string browser;
        std::istringstream cookies(starHeader("cookie"));
        std::string part;
        while (std::getline(cookies,part,';')) {
            const std::string key = "__Host-dchat_star=";
            part = Trim(part);
            if (part.rfind(key,0) == 0) browser = part.substr(key.size());
        }
        const auto result = dchat::star::Handle(path, method, starHeader("origin"),
            browser, starHeader("x-dchat-star") == "1");
        const std::string response = "HTTP/1.1 " + result.status +
            "\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff"
            "\r\nContent-Security-Policy: " + kPageCsp + "\r\nContent-Type: " +
            (result.html ? "text/html" : "text/plain") + "; charset=utf-8\r\n" +
            (result.cookie.empty() ? "" : "Set-Cookie: " + result.cookie + "\r\n") +
            "Content-Length: " + std::to_string(result.body.size()) + "\r\nConnection: close\r\n\r\n" + result.body;
        SendAll(handle,response.data(),response.size());
        return;
    }

    if (route == "/miniapp/runner") {
        // Static bootstrap only. Never serve an uploaded file as a same-origin HTML page.
        if (method != "GET" && method != "HEAD") {
            reply("405 Method Not Allowed", "text/plain; charset=utf-8", "method not allowed");
            return;
        }
        const std::string_view runner = dchat::web::chat_miniapp_runner_html;
        const std::string head = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n"
            "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n"
            "Permissions-Policy: camera=(), microphone=(), geolocation=(), display-capture=(), "
            "clipboard-read=(), clipboard-write=(), payment=(), usb=(), serial=(), fullscreen=()\r\n"
            "Content-Security-Policy: sandbox allow-scripts; default-src 'none'; "
            "script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; "
            "font-src data:; media-src data: blob:; connect-src 'none'; worker-src 'none'; "
            "frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'\r\n"
            "Content-Length: " + std::to_string(runner.size()) + "\r\nConnection: close\r\n\r\n";
        SendAll(handle, head.data(), head.size());
        if (method == "GET") SendAll(handle, runner.data(), runner.size());
        return;
    }
    if (route.rfind("/assets/", 0) == 0) {
        const dchat::web::Asset* asset = dchat::web::FindAsset(route);
        if (!asset) { reply("404 Not Found", "text/plain; charset=utf-8", "asset not found"); return; }
        if (method != "GET" && method != "HEAD") {
            reply("405 Method Not Allowed", "text/plain; charset=utf-8", "method not allowed");
            return;
        }
        const bool unchanged = headers.find("\r\nif-none-match: " +
            std::string(asset->etag) + "\r\n") != std::string::npos;
        const std::string head = std::string(unchanged ? "HTTP/1.1 304 Not Modified" : "HTTP/1.1 200 OK") +
            "\r\nContent-Type: " + std::string(asset->mime) +
            "\r\nContent-Length: " + std::to_string(unchanged ? 0 : asset->body.size()) +
            "\r\nCache-Control: public, max-age=0, must-revalidate\r\nETag: " + std::string(asset->etag) +
            "\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer"
            "\r\nX-Frame-Options: DENY\r\nConnection: close\r\n\r\n";
        SendAll(handle, head.data(), head.size());
        if (method == "GET" && !unchanged) SendAll(handle, asset->body.data(), asset->body.size());
        return;
    }

    if (route.rfind("/avatar/", 0) == 0 && method == "GET") {
        const std::string key = route.substr(8);
        if (key.empty() || key.size() > 128 || key.size() % 2 != 0 ||
            !std::all_of(key.begin(), key.end(), [](unsigned char ch) {
                return (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f');
            })) {
            reply("400 Bad Request", "text/plain; charset=utf-8", "bad avatar key");
        } else {
            std::ifstream input(std::filesystem::path("avatars") / (key + ".webp"), std::ios::binary);
            if (!input && path == route + "?optional=1") reply("204 No Content", "image/webp", "");
            else if (!input) reply("404 Not Found", "text/plain; charset=utf-8", "avatar not found");
            else {
                const std::string body((std::istreambuf_iterator<char>(input)), std::istreambuf_iterator<char>());
                reply("200 OK", "image/webp", body);
            }
        }
    } else if (route == "/auth/state" || route == "/auth/session" || route == "/auth/logout") {
        ServeWebAuth(handle, request);
    } else if (route == "/" || route == "/index.html") {
        auto home = FillPage(dchat::web::home_index_html, "");
        const std::string marker = "__GITHUB_STAR__";
        home.replace(home.find(marker),marker.size(),starEnabled() ? "true" : "false");
        reply("200 OK", "text/html; charset=utf-8", home);
    } else if (route == "/chat" || route == "/chat/") {
        // 也要走一次 FillRoom（房间号填空）：否则页面里留着字面量 "__ROOM_ID__"，
        // 前端会把它当成房间名去 /open，等于每次打开首页都白报一条错。
        reply("200 OK", "text/html; charset=utf-8", FillPage(kIndexHtml, ""), true);
    } else if (route == "/bot" || route.rfind("/bot/", 0) == 0 ||
               IsRoomBotPath(route)) {
        // 机器人的管理界面挂在这里（公网可达，8080 本来就在用）。
        // 它自己的登录（dchat 账号 + 群管理员/管理员）在机器人那边判，网关只做转发 ——
        // 不在这里再拦一道，否则两套权限迟早对不上。
        // 三种地址都认：
        //   /bot/                 总览（管理员用）
        //   /room/<群>/bot        单群管理（群主/群管理员用）
        //   /bot/api/...          前端接口（相对路径解析出来的）
        if (route == "/bot") {
            reply("200 OK", "text/html; charset=utf-8",
                  "<meta http-equiv=\"refresh\" content=\"0;url=/bot/\">");
        } else {
            ProxyToBot(handle, request, path);
        }
    } else if (route == "/download/manifest.json") {
        reply("200 OK", "application/json; charset=utf-8", ReleaseManifest());
    } else if (route == "/download") {
        reply("200 OK", "text/html; charset=utf-8", kDownloadHtml);
    } else if (g_config.adminPort > 0 && (route == "/admin" || route.rfind("/admin/", 0) == 0)) {
        // 管理员页面。adminPort 为 0 时这条分支根本不会命中，/admin 直接落到 404。
        ServeAdmin(handle, request);
    } else if (path.rfind("/dl/", 0) == 0) {
        // 下载：文件名里不许出现 .. 或 /
        std::string name = path.substr(4);
        const std::size_t q = name.find('?');
        if (q != std::string::npos) name = name.substr(0, q);
        if (!SafeReleaseName(name)) {
            reply("400 Bad Request", "text/plain; charset=utf-8", "bad name");
        } else {
            const std::string full = g_config.dlDir + "/" + name;
            FILE* file = std::fopen(full.c_str(), "rb");
            if (file == nullptr) {
                reply("404 Not Found", "text/plain; charset=utf-8",
                      "发布文件不存在或已下架。");
            } else {
                std::fseek(file, 0, SEEK_END);
                const long size = std::ftell(file);
                std::fseek(file, 0, SEEK_SET);
                const std::string head = "HTTP/1.1 200 OK\r\n"
                                         "Content-Type: application/octet-stream\r\n"
                                         "Content-Disposition: attachment; filename=\"" + name +
                                         "\"\r\nContent-Length: " + std::to_string(size) +
                                         "\r\nConnection: close\r\n\r\n";
                SendAll(handle, head.data(), head.size());
                char chunk[65536];
                std::size_t left = static_cast<std::size_t>(size);
                while (left > 0) {
                    const std::size_t want = std::min(left, sizeof(chunk));
                    const std::size_t got = std::fread(chunk, 1, want, file);
                    if (got == 0) break;
                    if (!SendAll(handle, chunk, got)) break;
                    left -= got;
                }
                std::fclose(file);
            }
        }
    } else if (path.rfind("/file/", 0) == 0) {
        // 浏览器取一个已经从 dchat 服务器下载到网关本机的附件。
        // 文件名用**原始文件名**（落盘时用的就是它），不是附件 ID —— 用 ID 的话
        // 浏览器存下来是个叫 `F1`、没扩展名的文件，双击打不开。
        std::string id = path.substr(6);
        const std::size_t q = id.find('?');
        if (q != std::string::npos) id = id.substr(0, q);
        // New browser clients send the short-lived ticket in a request header, so
        // it cannot enter browser history or proxy URL logs. Keep query fallback
        // for existing clients until their next release.
        std::string ticket;
        const std::string ticketHeader = "\r\nx-dchat-ticket:";
        const std::size_t ticketAt = headers.find(ticketHeader);
        if (ticketAt != std::string::npos) {
            const std::size_t begin = ticketAt + ticketHeader.size();
            const std::size_t end = request.find("\r\n", begin);
            ticket = Trim(request.substr(begin, end == std::string::npos ?
                                               std::string::npos : end - begin));
        } else {
            ticket = PercentDecode([&]() {
                const std::size_t at = path.find("ticket=");
                if (at == std::string::npos) return std::string();
                const std::size_t from = at + 7;
                return path.substr(from, path.find('&', from) - from);
            }());
        }
        const std::string full = DownloadedPath(id, ticket);
        FILE* file = (id.empty() || full.empty()) ? nullptr : std::fopen(full.c_str(), "rb");
        if (file == nullptr) {
            reply("404 Not Found", "text/plain; charset=utf-8",
                  "这个附件还没下载到网关（先在聊天框发 /get " + id + "）");
        } else {
            std::fseek(file, 0, SEEK_END);
            const long size = std::ftell(file);
            std::fseek(file, 0, SEEK_SET);
            const std::string name = FileNameOf(full);
            // 图片要能被 <img> 直接显示：用真实的 image/* 类型 + inline；
            // 其它文件仍然当成下载（attachment + 原始文件名）。
            std::string ext;
            const std::size_t dot = name.rfind('.');
            if (dot != std::string::npos) {
                ext = name.substr(dot + 1);
                for (char& ch : ext) {
                    if (ch >= 'A' && ch <= 'Z') ch = static_cast<char>(ch - 'A' + 'a');
                }
            }
            std::string imageType;
            if (ext == "png") imageType = "image/png";
            else if (ext == "jpg" || ext == "jpeg") imageType = "image/jpeg";
            else if (ext == "gif") imageType = "image/gif";
            else if (ext == "webp") imageType = "image/webp";
            else if (ext == "bmp") imageType = "image/bmp";
            else if (ext == "avif") imageType = "image/avif";
            const bool inlineImage = !imageType.empty();
            const std::string head =
                "HTTP/1.1 200 OK\r\n"
                "Content-Type: " +
                (inlineImage ? imageType : std::string("application/octet-stream")) + "\r\n" +
                (inlineImage
                     ? std::string("Content-Disposition: inline\r\n")
                     : std::string("Content-Disposition: attachment; filename=\"") +
                           AsciiFileNameFallback(name) + "\"; filename*=UTF-8''" +
                           Rfc5987Encode(name) + "\r\n") +
                "Content-Length: " + std::to_string(size) +
                "\r\nCache-Control: private, no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer"
                "\r\nConnection: close\r\n\r\n";
            SendAll(handle, head.data(), head.size());
            char chunk[65536];
            std::size_t left = static_cast<std::size_t>(size);
            while (left > 0) {
                const std::size_t want = std::min(left, sizeof(chunk));
                const std::size_t got = std::fread(chunk, 1, want, file);
                if (got == 0) break;
                if (!SendAll(handle, chunk, got)) break;
                left -= got;
            }
            std::fclose(file);
        }
    } else {
        // ---- 房间页：/room/<房间名> 和 /room/<房间名>/settings ----
        //
        // **为什么房间要挂在 /room/ 前面**：/admin 已经占了一段，以后再往里加
        // /files、/settings、/search 之类，房间名迟早和它们撞上（群叫 admin 怎么办？）。
        // 加一层前缀之后，命名空间彻底分开：静态功能在根上，房间一律在 /room/ 下面。
        // 副作用是房间名不再需要保留字黑名单——/room/admin 就是那个群，不冲突。
        std::vector<std::string> segments;
        if (route.size() > 1) {
            std::size_t from = 1;  // 跳过开头的 /
            while (true) {
                const std::size_t slash = route.find('/', from);
                segments.push_back(route.substr(
                    from, slash == std::string::npos ? std::string::npos : slash - from));
                if (slash == std::string::npos) break;
                from = slash + 1;
            }
            // 尾部多一个斜杠（/room/abc/）当同一个地址，别让手输的人吃 404
            if (segments.size() > 1 && segments.back().empty()) segments.pop_back();
        }
        const bool isRoomPath = !segments.empty() && segments[0] == "room";
        if (isRoomPath && segments.size() == 1) {
            // /room 单独访问：当成首页（没指定哪个房间）
            reply("200 OK", "text/html; charset=utf-8", FillPage(kIndexHtml, ""), true);
        } else if (isRoomPath && (segments.size() == 2 ||
                   (segments.size() == 3 && segments[2] == "center")) && IsWebRoomId(segments[1])) {
            reply("200 OK", "text/html; charset=utf-8", FillPage(kIndexHtml, segments[1]), true);
        } else if (isRoomPath && segments.size() == 3 && IsWebRoomId(segments[1]) &&
                   dchat::shares::ValidToken(segments[2])) {
            if (method != "GET" && method != "HEAD") {
                reply("405 Method Not Allowed","text/plain; charset=utf-8","method not allowed");
            } else {
                const auto source = appShares.Read(segments[1],segments[2]);
                if (source.empty()) {
                    reply("404 Not Found","text/plain; charset=utf-8","分享链接不存在或已撤销");
                } else {
                    // Only base64 in an inert template. User HTML goes to the sandbox, never the host.
                    std::string page = dchat::web::chat_shared_app_html;
                    const std::string marker = "__APP_BASE64__";
                    page.replace(page.find(marker),marker.size(),dchat::Base64Encode(source));
                    reply("200 OK","text/html; charset=utf-8",page,true);
                }
            }
        } else if (isRoomPath && segments.size() == 3 && segments[2] == "settings" &&
                   IsWebRoomId(segments[1])) {
            reply("200 OK", "text/html; charset=utf-8",
                  FillPage(kRoomSettingsHtml, segments[1]));
        } else {
            reply("404 Not Found", "text/plain; charset=utf-8",
                  "not found　（房间是 /room/<房间名>，房间设置是 /room/<房间名>/settings）");
        }
    }
    (void)method;
}

// ============================================================================
// 管理员页面
//
// ## 安全模型（整个功能的地基，改之前先读完）
//
// 1. **规则写权限只在服务器回环端口上**。网页这边只是"转发"，自己不留写规则的能力。
// 2. **口令不落 Cookie**：登录后只把随机 session id 放 Cookie
//    （HttpOnly + SameSite=Strict + Path=/admin），口令原文不离开服务器。
// 3. **CSRF 双提交**：表单隐藏字段 == 会话 id，服务端再比一次。
// 4. **失败限流**：5 分钟内错 5 次锁住。
// 5. 默认关闭：网关没配 --admin 时 /admin 直接 404。
// ============================================================================

struct AdminRuleMeta {
    const char* name;
    bool isBool;
    const char* label;
    const char* group;
    const char* hint;
};

/** 只是页面文案。规则**存不存在**和**范围**都以服务器 LIST / SET 结果为准。 */
const AdminRuleMeta kAdminRules[] = {
    {"chatinterval", false, "消息间隔", "消息限制", "两条消息之间最少间隔（毫秒），0 = 不限制"},
    {"chatcolor", true, "彩色聊天", "消息限制", "聊天里能否使用彩色代码"},
    {"maxtextlen", false, "消息长度", "消息限制", "单条消息最大 Unicode 字符数，0 = 不限制"},
    {"maxtextlines", false, "消息行数", "消息限制", "单条消息最大行数，0 = 不限制"},
    {"offlinemessages", false, "离线消息", "消息限制", "登录时最多补发的消息数，0 = 不补发"},
    {"documentsize", false, "文件大小", "文件上传", "单个文件最大大小（MB）"},
    {"webuploadmb", false, "网页上传大小", "文件上传", "网页版单文件上传上限（MB），不能超过文件大小"},
    {"maxservertemp", false, "缓存预算", "文件上传", "服务端文件和聊天记录缓存总上限（MB）"},
    {"uploadrate", false, "上传速率", "文件上传", "单个客户端上传限速（KB/s），0 = 不限制"},
    {"downloadrate", false, "下载速率", "文件上传", "单个客户端下载限速（KB/s），0 = 不限制"},
    {"maxconns", false, "总连接数", "连接与安全", "同时连接总数上限，0 = 不限制"},
    {"maxconnsperip", false, "单 IP 连接数", "连接与安全", "同一 IP 同时连接数上限，0 = 不限制"},
    {"loginfails", false, "登录失败次数", "连接与安全", "同一 IP 在 5 分钟内允许的失败次数，0 = 不限制"},
    {"handshaketimeout", false, "登录超时", "连接与安全", "连接后多少秒内必须登录，0 = 不限制"},
    {"registerinterval", false, "注册间隔", "连接与安全", "同一 IP 两次注册的最小间隔（秒），0 = 不限制"},
    {"maxaccounts", false, "账号总数", "连接与安全", "账号总数上限，0 = 不限制"},
    {"keepchathistory", true, "保留历史", "历史记录", "新加入的客户端能否看到之前的聊天记录和文件"},
};

// ---------------------------------------------------------------------------
// op 管理会话
//
// 一条规则：**能不能进 /admin 只看这里**。
//   登录成功（服务器认证过账号密码）+ 昵称在 dchat-admins.txt 里 → 发号
//   其余情况 → 不发号；浏览器手上没有有效号就进不去
//
// 号是"我这次登录是 op"的凭据，绑昵称、12 小时过期。
// 它**不是共享口令**：每个人登录拿到的是自己的号，没有号的人拿不到别人的。
// ---------------------------------------------------------------------------

struct OpSession {
    std::string nick;
    std::time_t expires = 0;
    std::string csrf;
};

std::mutex g_opMutex;
std::map<std::string, OpSession> g_opSessions;
std::map<std::string, std::pair<std::string, std::time_t>> g_opTickets;
constexpr int kOpSessionSec = 12 * 3600;

/** 读 op 名单文件。一行一个昵称，# 开头是注释（和服务端 dchat-admins.txt 同格式）。 */
bool IsOpNick(const std::string& nick) {
    if (nick.empty()) return false;
    FILE* file = std::fopen(g_config.adminsFile.c_str(), "rb");
    // 读不到名单就当谁都不是 op —— 失败时关闭，不是失败时放行
    if (file == nullptr) return false;
    std::string text;
    char chunk[1024];
    std::size_t got = 0;
    while ((got = std::fread(chunk, 1, sizeof(chunk), file)) > 0) text.append(chunk, got);
    std::fclose(file);
    std::size_t from = 0;
    while (from <= text.size()) {
        const std::size_t end = text.find('\n', from);
        std::string line =
            text.substr(from, end == std::string::npos ? std::string::npos : end - from);
        from = (end == std::string::npos) ? text.size() + 1 : end + 1;
        while (!line.empty() && (line.back() == '\r' || line.back() == ' ')) line.pop_back();
        if (line.empty() || line[0] == '#') continue;
        if (line == nick) return true;
    }
    return false;
}

/** 24 字节安全随机数 → 48 位十六进制；失败时关闭管理登录。 */
std::string RandomSessionId() {
    std::vector<unsigned char> bytes;
    if (!dchat::RandomBytes(24, &bytes)) return {};
    static const char* kHex = "0123456789abcdef";
    std::string out;
    for (unsigned char byte : bytes) {
        out.push_back(kHex[byte >> 4]);
        out.push_back(kHex[byte & 0x0F]);
    }
    return out;
}

/** 创建服务端会话，并只把一次性的短期兑换票据发给 WebSocket。 */
std::string MintOpSession(const std::string& nick) {
    const std::string id = RandomSessionId();
    const std::string ticket = RandomSessionId();
    const std::string csrf = RandomSessionId();
    if (id.empty() || ticket.empty() || csrf.empty()) return {};
    const std::time_t now = std::time(nullptr);
    std::lock_guard<std::mutex> lock(g_opMutex);
    for (auto it = g_opSessions.begin(); it != g_opSessions.end();) {
        if (it->second.expires < now) {
            it = g_opSessions.erase(it);
        } else {
            ++it;
        }
    }
    for (auto it = g_opTickets.begin(); it != g_opTickets.end();) {
        if (it->second.second < now) it = g_opTickets.erase(it);
        else ++it;
    }
    g_opSessions[id] = OpSession{nick, now + kOpSessionSec, csrf};
    g_opTickets[ticket] = {id, now + 60};
    return ticket;
}

bool RedeemOpTicket(const std::string& ticket, std::string* sessionId) {
    std::lock_guard<std::mutex> lock(g_opMutex);
    const auto it = g_opTickets.find(ticket);
    if (it == g_opTickets.end()) return false;
    const std::string id = it->second.first;
    const bool valid = it->second.second >= std::time(nullptr) &&
                       g_opSessions.find(id) != g_opSessions.end();
    g_opTickets.erase(it);
    if (valid && sessionId != nullptr) *sessionId = id;
    return valid;
}

std::string OpSessionCsrf(const std::string& id) {
    std::lock_guard<std::mutex> lock(g_opMutex);
    const auto it = g_opSessions.find(id);
    return it == g_opSessions.end() ? std::string() : it->second.csrf;
}

/** 校验会话号；有效就把它对应的昵称写进 nick。 */
bool OpSessionNick(const std::string& id, std::string* nick) {
    if (id.empty()) return false;
    std::lock_guard<std::mutex> lock(g_opMutex);
    const auto it = g_opSessions.find(id);
    if (it == g_opSessions.end()) return false;
    if (it->second.expires < std::time(nullptr)) {
        g_opSessions.erase(it);
        return false;
    }
    if (nick != nullptr) *nick = it->second.nick;
    return true;
}

// 原来这里有个 SlowEqualsStr，是用来比对共享管理口令的。
// 口令登录已经整个删掉（改成 op 账号鉴权），它也就没用了，删掉免得留个死函数。

/** 每次现读：换口令不用重启网关，也少一份内存副本。 */
std::string AdminToken() {
    FILE* file = std::fopen(g_config.adminTokenFile.c_str(), "rb");
    if (file == nullptr) return std::string();
    char buffer[256] = {0};
    const std::size_t got = std::fread(buffer, 1, sizeof(buffer) - 1, file);
    std::fclose(file);
    std::string token(buffer, got);
    while (!token.empty() &&
           (token.back() == '\n' || token.back() == '\r' || token.back() == ' ')) {
        token.pop_back();
    }
    return token;
}

/** 连服务器回环管理端口：认证 + 一条请求 + 读回（短连接，每次重新认证）。 */
std::string AdminCall(const std::string& request) {
    if (g_config.adminPort <= 0) return "ERR 管理通道未启用";
    const std::string token = AdminToken();
    if (token.empty()) return "ERR 读不到管理口令文件";
    const dchat::sock::Handle sock = dchat::sock::CreateTcp();
    if (sock == dchat::sock::kInvalid) return "ERR 建 socket 失败";
    dchat::sock::SetNoSigpipe(sock);
    dchat::sock::SetReceiveTimeout(sock, 5000);
    const dchat::sock::Address address =
        dchat::sock::MakeAddress(g_config.adminHost, g_config.adminPort);
    if (::connect(sock, reinterpret_cast<const sockaddr*>(&address), sizeof(address)) != 0) {
        dchat::sock::Close(sock);
        return "ERR 连不上管理端口";
    }
    const std::string payload = "ADMIN " + token + "\n" + request + "\n";
    dchat::sock::SendAll(sock, payload.data(), payload.size());
    std::string reply;
    char chunk[4096];
    while (true) {
        const std::ptrdiff_t got = dchat::sock::Receive(sock, chunk, sizeof(chunk));
        if (got <= 0) break;
        reply.append(chunk, static_cast<std::size_t>(got));
        if (reply.find("RULES_END") != std::string::npos) break;
        if (request != "LIST" && reply.find("\nOK ") != std::string::npos) break;
        if (request != "LIST" && reply.find("\nERR ") != std::string::npos) break;
    }
    dchat::sock::Close(sock);
    const std::size_t firstNewline = reply.find('\n');
    if (firstNewline != std::string::npos && reply.rfind("OK 已认证", 0) == 0) {
        reply = reply.substr(firstNewline + 1);
    }
    return reply;
}

// ---------------------------------------------------------------------------
// 网页版单文件上传上限
//
// 以前这个值是写死在这份文件里的 8 MB 常量：服务器上的 chatrule 管不到它，
// 管理员把 documentsize 调到 200 MB，网页版还是只让传 8 MB，而且页面上那句
// 「上限 8 MB」也不会变。现在它归 chatrule 的 webuploadmb 管。
//
// 值从管理通道的 LIST 拿（和 /admin 页面完全同一个来源，不会出现两套数）。
// 缓存 5 秒：页面每次请求都会问，但没必要每次都连一次 5556。
// ---------------------------------------------------------------------------
constexpr int kWebUploadFallbackMb = 8;

int WebUploadLimitMb() {
    static std::mutex mutex;
    static int cached = kWebUploadFallbackMb;
    static std::time_t stamp = 0;
    std::lock_guard<std::mutex> lock(mutex);
    const std::time_t now = std::time(nullptr);
    if (stamp != 0 && now - stamp < 5) return cached;

    int value = kWebUploadFallbackMb;
    const std::string listing = AdminCall("LIST");
    std::size_t from = 0;
    while (from < listing.size()) {
        const std::size_t end = listing.find('\n', from);
        const std::string line =
            listing.substr(from, end == std::string::npos ? std::string::npos : end - from);
        from = (end == std::string::npos) ? listing.size() : end + 1;
        const std::size_t tab = line.find('\t');
        if (tab == std::string::npos) continue;
        if (line.substr(0, tab) != "webuploadmb") continue;
        const int parsed = std::atoi(line.c_str() + static_cast<std::ptrdiff_t>(tab) + 1);
        if (parsed > 0) value = parsed;
        break;
    }
    cached = value;
    stamp = now;
    return cached;
}

/**
 * 服务器有没有开彩色聊天（chatrule 的 chatcolor）。
 * 和 webuploadmb 一样：查管理端口、缓存 5 秒。查不到就按"开着"算 ——
 * 和桌面端/安卓端一致（规则里没这条时默认允许）。
 */
bool ChatColorEnabled() {
    static std::mutex mutex;
    static bool cached = true;
    static std::time_t stamp = 0;
    std::lock_guard<std::mutex> lock(mutex);
    const std::time_t now = std::time(nullptr);
    if (stamp != 0 && now - stamp < 5) return cached;

    bool value = true;
    const std::string listing = AdminCall("LIST");
    std::size_t from = 0;
    while (from < listing.size()) {
        const std::size_t end = listing.find('\n', from);
        const std::string line =
            listing.substr(from, end == std::string::npos ? std::string::npos : end - from);
        from = (end == std::string::npos) ? listing.size() : end + 1;
        const std::size_t tab = line.find('\t');
        if (tab == std::string::npos) continue;
        if (line.substr(0, tab) != "chatcolor") continue;
        const std::string raw = line.substr(tab + 1);
        value = !(raw == "0" || raw == "false" || raw == "no" || raw == "off");
        break;
    }
    cached = value;
    stamp = now;
    return cached;
}

/** 从 Cookie 头里取某个名字的值。 */
std::string CookieValue(const std::string& headLower, const std::string& head,
                        const std::string& name) {
    const std::size_t at = headLower.find("cookie:");
    if (at == std::string::npos) return std::string();
    const std::size_t end = headLower.find("\r\n", at);
    const std::string line =
        head.substr(at, end == std::string::npos ? std::string::npos : end - at);
    const std::string needle = name + "=";
    const std::size_t named = line.find(needle);
    if (named == std::string::npos) return std::string();
    const std::size_t begin = named + needle.size();
    std::size_t stop = line.find(';', begin);
    if (stop == std::string::npos) stop = line.size();
    return Trim(line.substr(begin, stop - begin));
}

enum class SessionProbeResult { Valid, Invalid, Unavailable };
class SessionProbeDelegate final : public dchat::ChatCoreDelegate {
public:
    void OnChatMessage(const dchat::ChatMessage& message) override {
        if (message.kind == dchat::ChatMessage::Kind::Error) Finish(false, false);
    }
    void OnConnected(bool, const std::string&, const dchat::TrustDecision&) override {}
    void OnLoggedIn(const std::string&) override {}
    void OnDisconnected(const std::string&) override { Finish(false, false); }
    void OnOnlineNicks(const std::vector<std::string>&) override {}
    void OnTransferProgress(const std::string&) override {}
    void OnColorSettingChanged(bool, const std::string&) override {}
    void OnVoiceCommand(const std::string&) override {}
    void OnSessionChecked(bool valid) override { Finish(true, valid); }
    void OnSessionRevoked() override { Finish(true, true); }
    SessionProbeResult Wait() {
        std::unique_lock<std::mutex> lock(mutex_);
        if (!condition_.wait_for(lock, std::chrono::seconds(3), [&] { return done_; }))
            return SessionProbeResult::Unavailable;
        return completed_ ? (valid_ ? SessionProbeResult::Valid : SessionProbeResult::Invalid)
                          : SessionProbeResult::Unavailable;
    }
private:
    void Finish(bool completed, bool valid) {
        std::lock_guard<std::mutex> lock(mutex_);
        if (done_) return;
        done_ = true;
        completed_ = completed;
        valid_ = valid;
        condition_.notify_all();
    }
    std::mutex mutex_;
    std::condition_variable condition_;
    bool done_ = false;
    bool completed_ = false;
    bool valid_ = false;
};

SessionProbeResult ProbeSession(const std::string& token, bool revoke) {
    if (!IsSessionCookie(token)) return SessionProbeResult::Invalid;
    SessionProbeDelegate delegate;
    dchat::ChatCore core(&delegate);
    dchat::ConnectOptions options;
    options.host = g_config.serverHost;
    options.port = g_config.serverPort;
    std::string error;
    const bool started = revoke ? core.RevokeSessionToken(options, token, &error)
                                 : core.CheckSessionToken(options, token, &error);
    if (!started) return SessionProbeResult::Unavailable;
    const SessionProbeResult result = delegate.Wait();
    core.Disconnect();
    return result;
}

void ServeWebAuth(dchat::sock::Handle handle, const std::string& request) {
    const std::size_t boundary = request.find("\r\n\r\n");
    const std::string head = request.substr(0, boundary);
    const std::string lower = Lower(head);
    const std::string body = boundary == std::string::npos ? std::string() : request.substr(boundary + 4);
    const std::size_t firstEnd = head.find("\r\n");
    const std::string first = head.substr(0, firstEnd);
    const std::size_t firstSpace = first.find(' ');
    const std::size_t lastSpace = first.rfind(' ');
    const std::string method = firstSpace == std::string::npos ? std::string() : first.substr(0, firstSpace);
    const std::string path = firstSpace == std::string::npos || lastSpace <= firstSpace ?
        std::string() : first.substr(firstSpace + 1, lastSpace - firstSpace - 1);
    auto header = [&](const std::string& name) {
        const std::string needle = "\r\n" + name + ":";
        const std::size_t at = lower.find(needle);
        if (at == std::string::npos) return std::string();
        const std::size_t begin = at + needle.size();
        const std::size_t end = head.find("\r\n", begin);
        return Trim(head.substr(begin, end == std::string::npos ? std::string::npos : end - begin));
    };
    auto send = [&](const std::string& status, const std::string& extra,
                    const std::string& content) {
        const std::string response = "HTTP/1.1 " + status +
            "\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: " +
            std::to_string(content.size()) + "\r\nCache-Control: no-store\r\n" + extra +
            "X-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n"
            "Connection: close\r\n\r\n" + content;
        SendAll(handle, response.data(), response.size());
    };
    const std::string cookie = CookieValue(lower, head, "dchat_session");
    if (path == "/auth/state" && method == "GET") {
        const SessionProbeResult result = ProbeSession(cookie, false);
        if (result == SessionProbeResult::Unavailable)
            send("503 Service Unavailable", "", "{\"error\":\"session check unavailable\"}");
        else send("200 OK", "", result == SessionProbeResult::Valid ?
            "{\"authenticated\":true}" : "{\"authenticated\":false}");
        return;
    }
    const std::string host = header("host");
    const std::string origin = header("origin");
    if (method != "POST" || host.empty() || origin != "https://" + host) {
        send("403 Forbidden", "", "{\"error\":\"forbidden\"}");
        return;
    }
    if (path == "/auth/session") {
        if (body.rfind("ticket=", 0) != 0 || body.size() != 55) {
            send("400 Bad Request", "", "{\"error\":\"invalid ticket\"}");
            return;
        }
        const std::string id = RedeemWebTicket(body.substr(7));
        if (id.empty()) { send("403 Forbidden", "", "{\"error\":\"expired ticket\"}"); return; }
        send("204 No Content", "Set-Cookie: dchat_session=" + id +
            "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200\r\n", "");
        return;
    }
    if (path == "/auth/logout") {
        if (ProbeSession(cookie, true) == SessionProbeResult::Unavailable) {
            send("503 Service Unavailable", "", "{\"error\":\"session revoke unavailable\"}");
            return;
        }
        send("204 No Content", "Set-Cookie: dchat_session=; Path=/; HttpOnly; Secure; "
             "SameSite=Strict; Max-Age=0\r\n", "");
        return;
    }
    send("404 Not Found", "", "{\"error\":\"not found\"}");
}

/** 管理页的 op 会话 Cookie 名。由聊天页登录成功后写进浏览器。 */
const char* const kOpCookieName = "dchat_op";

std::string OpSessionFromRequest(const std::string& headLower, const std::string& head) {
    return CookieValue(headLower, head, kOpCookieName);
}

std::string PageHead(const std::string& title, const std::string& pageCss) {
    return "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">"
           "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
           "<title>" + EscapeHtml(title) + "</title>"
           "<script src=\"/assets/theme.js\"></script>"
           "<link rel=\"stylesheet\" href=\"/assets/tokens.css\">"
           "<link rel=\"stylesheet\" href=\"/assets/base.css\">"
           "<link rel=\"stylesheet\" href=\"/assets/components.css\">"
           "<link rel=\"stylesheet\" href=\"/assets/" + pageCss + "\"></head>";
}

std::string ErrorPage(int code, const std::string& explanation) {
    std::string title;
    switch (code) {
    case 400: title = "请求格式不正确"; break;
    case 401: title = "请先登录"; break;
    case 403: title = "没有访问权限"; break;
    case 404: title = "页面或文件不存在"; break;
    case 405: title = "不支持此请求方式"; break;
    case 408: title = "请求超时"; break;
    case 413: title = "文件或请求过大"; break;
    case 429: title = "操作过于频繁"; break;
    case 502: title = "服务暂时不可用"; break;
    default: title = "页面暂时无法加载"; break;
    }
    return PageHead(std::to_string(code) + " · DChat", "error/page.css") +
        "<body><main class=\"box\"><h1>" + std::to_string(code) + " · " + EscapeHtml(title) +
        "</h1><p>" + EscapeHtml(explanation.empty() ? "请稍后重试。" : explanation) +
        "</p><p><a href=\"/chat\">返回聊天</a> · <a href=\"\">重试当前页</a></p>"
        "</main></body></html>";
}

/**
 * 没权限时看到的页面。
 *
 * 这里**故意不放任何输入框**：管理权限只来自"已经用 op 账号登录了聊天"，
 * 不能再给一条旁路（那又变回共享口令了）。
 */
std::string AdminNeedOpPage(const std::string& why) {
    std::string html = PageHead("dchat 管理", "error/page.css") +
        "<body><main class=\"box\">"
        "<h1>需要 op 权限</h1>"
        "<p>管理页只对 <b>服务器管理员（op）</b> 开放。</p>"
        "<p>请先用你的 dchat 账号到聊天页登录；如果这个账号在 "
        "<code>dchat-admins.txt</code> 里，登录后这里就能进。</p>"
        "<p><a href=\"/\">← 去聊天页登录</a></p>";
    if (!why.empty()) html += "<div class=\"msg\">" + EscapeHtml(why) + "</div>";
    html += "</main></body></html>";
    return html;
}

std::string AdminPage(const std::string& csrf, const std::string& nick,
                      const std::string& message) {
    const std::string listing = AdminCall("LIST");
    std::map<std::string, std::string> values;
    std::size_t from = 0;
    while (from < listing.size()) {
        const std::size_t end = listing.find('\n', from);
        const std::string line =
            listing.substr(from, end == std::string::npos ? std::string::npos : end - from);
        from = (end == std::string::npos) ? listing.size() : end + 1;
        const std::size_t tab = line.find('\t');
        if (tab != std::string::npos) values[line.substr(0, tab)] = line.substr(tab + 1);
    }
    if (values.empty()) {
        return AdminNeedOpPage("读不到规则列表：" + Trim(listing).substr(0, 200));
    }

    std::string html = PageHead("dchat 服务器规则", "admin/page.css") +
        "<body><main class=\"wrap\">"
        "<h1>服务器规则</h1>"
        "<p class=\"sub\">改完点最下面保存。这里的修改与服务端控制台的 "
        "<code>/chatrule</code> 完全等价——走同一条路径，会立刻写盘并广播给在线客户端。</p>"
        "<p class=\"sub\">当前身份：<b>" + EscapeHtml(nick) + "</b>（op）　"
        "<a href=\"/\">回聊天</a></p>";
    if (!message.empty()) {
        const bool bad = (message.rfind("✗", 0) == 0);
        html += "<div class=\"" + std::string(bad ? "bad" : "ok") + "\">" + EscapeHtml(message) + "</div>";
    }
    html += "<form method=\"post\" action=\"/admin/set\">";
    html += "<input type=\"hidden\" name=\"csrf\" value=\"" + csrf + "\">";
    std::string currentGroup;
    for (const AdminRuleMeta& meta : kAdminRules) {
        const auto it = values.find(meta.name);
        if (it == values.end()) continue;  // 服务器没这条就不显示，避免页面和服务器脱节
        if (currentGroup != meta.group) {
            currentGroup = meta.group;
            html += "<h2>" + EscapeHtml(currentGroup) + "</h2>";
        }
        html += "<div class=\"row\"><div class=\"nm\"><label for=\"rule-" +
                std::string(meta.name) + "\">" + meta.label + "</label><span>" +
                meta.hint + "</span><code>" + meta.name + "</code></div>";
        if (meta.isBool) {
            html += "<input type=\"checkbox\" id=\"rule-" + std::string(meta.name) +
                    "\" name=\"" + meta.name + "\" value=\"true\"";
            if (it->second == "true") html += " checked";
            html += ">";
        } else {
            html += "<input type=\"number\" id=\"rule-" + std::string(meta.name) +
                    "\" name=\"" + meta.name + "\" value=\"" +
                    EscapeHtml(it->second) + "\" min=\"0\" step=\"1\">";
        }
        html += "</div>";
    }
    html += "<button type=\"submit\">保存</button></form></main></body></html>";
    return html;
}

/** 处理所有 /admin 请求（登录、列表、保存）。 */
void ServeAdmin(dchat::sock::Handle handle, const std::string& rawRequest) {
    const std::size_t headerEnd = rawRequest.find("\r\n\r\n");
    const std::string head =
        (headerEnd == std::string::npos) ? rawRequest : rawRequest.substr(0, headerEnd);
    const std::string body =
        (headerEnd == std::string::npos) ? std::string() : rawRequest.substr(headerEnd + 4);
    const std::string headLower = Lower(head);
    std::string method;
    std::string path;
    {
        const std::size_t firstEnd = head.find("\r\n");
        const std::string firstLine = head.substr(0, firstEnd);
        const std::size_t sp1 = firstLine.find(' ');
        const std::size_t sp2 = firstLine.rfind(' ');
        if (sp1 != std::string::npos && sp2 != std::string::npos && sp2 > sp1) {
            method = firstLine.substr(0, sp1);
            path = firstLine.substr(sp1 + 1, sp2 - sp1 - 1);
        }
    }
    std::string route = path;
    const std::size_t qmark = route.find('?');
    const std::string query = (qmark == std::string::npos) ? std::string() : route.substr(qmark + 1);
    if (qmark != std::string::npos) route = route.substr(0, qmark);

    auto send = [&](const std::string& status, const std::string& extra, const std::string& content) {
        const std::string out = "HTTP/1.1 " + status +
                                "\r\nContent-Type: text/html; charset=utf-8\r\n"
                                "Content-Length: " + std::to_string(content.size()) + "\r\n" +
                                extra +
                                "X-Frame-Options: DENY\r\n"
                                "X-Content-Type-Options: nosniff\r\n"
                                // Same-origin form POSTs need an Origin header for CSRF validation.
                                // A no-referrer policy makes Chromium send Origin: null here.
                                "Referrer-Policy: same-origin\r\nPermissions-Policy: camera=(), geolocation=()\r\n"
                                "Content-Security-Policy: " + std::string(kPageCsp) +
                                "\r\nConnection: close\r\n\r\n" +
                                content;
        SendAll(handle, out.data(), out.size());
    };
    auto redirect = [&](const std::string& location, const std::string& extra) {
        const std::string out = "HTTP/1.1 303 See Other\r\nLocation: " + location + "\r\n" + extra +
                                "Content-Length: 0\r\nConnection: close\r\n\r\n";
        SendAll(handle, out.data(), out.size());
    };
    auto field = [&](const std::string& name) -> std::string {
        std::size_t from = 0;
        while (from < body.size()) {
            const std::size_t amp = body.find('&', from);
            const std::string pair =
                body.substr(from, amp == std::string::npos ? std::string::npos : amp - from);
            from = (amp == std::string::npos) ? body.size() : amp + 1;
            const std::size_t eq = pair.find('=');
            if (eq == std::string::npos) continue;
            if (PercentDecode(pair.substr(0, eq)) == name) return PercentDecode(pair.substr(eq + 1));
        }
        return std::string();
    };

    auto headerValue = [&](const std::string& name) -> std::string {
        const std::string needle = "\r\n" + name + ":";
        const std::size_t at = headLower.find(needle);
        if (at == std::string::npos) return std::string();
        std::size_t begin = at + needle.size();
        while (begin < headLower.size() && (headLower[begin] == ' ' || headLower[begin] == '\t')) ++begin;
        const std::size_t end = headLower.find("\r\n", begin);
        return headLower.substr(begin, end == std::string::npos ? std::string::npos : end - begin);
    };
    const std::string host = headerValue("host");
    const std::string origin = headerValue("origin");
    const bool sameOrigin = !host.empty() &&
        (origin == "http://" + host || origin == "https://" + host);
    const std::string secure = origin.rfind("https://", 0) == 0 ? "; Secure" : "";
    if (route == "/admin/session") {
        if (method != "POST") { send("405 Method Not Allowed", "", ""); return; }
        if (!sameOrigin) { send("403 Forbidden", "", ""); return; }
        std::string sessionId;
        if (!RedeemOpTicket(field("ticket"), &sessionId)) {
            send("403 Forbidden", "", "");
            return;
        }
        send("204 No Content", "Set-Cookie: dchat_op=" + sessionId +
             "; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=43200" + secure + "\r\n", "");
        return;
    }
    if (route == "/admin/logout") {
        if (method != "POST") { send("405 Method Not Allowed", "", ""); return; }
        if (!sameOrigin) { send("403 Forbidden", "", ""); return; }
        const std::string id = OpSessionFromRequest(headLower, head);
        { std::lock_guard<std::mutex> lock(g_opMutex); g_opSessions.erase(id); }
        send("204 No Content", "Set-Cookie: dchat_op=; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=0" +
             secure + "\r\n", "");
        return;
    }

    // ---- 鉴权：只认"已用 op 账号登录过聊天"这件事 ----
    //
    // 没有口令登录这一步了。能进 /admin 的唯一途径：
    //   1. 在聊天页用 dchat 账号密码登录成功（服务器认证）
    //   2. 那个昵称在 dchat-admins.txt 里 → 登录时网关发了一个 op 会话号
    //   3. 浏览器把号存进 Cookie（由聊天页写），这里校验
    // 三条缺一不可。别人就算知道这个页面存在，也拿不到号。
    const std::string sessionId = OpSessionFromRequest(headLower, head);
    std::string opNick;
    if (!OpSessionNick(sessionId, &opNick)) {
        // /admin/login 这种老地址也不再提供口令表单，直接给"需要 op 权限"
        send("403 Forbidden", "", AdminNeedOpPage(sessionId.empty()
                                                       ? std::string()
                                                       : std::string("会话已过期，请回聊天页重新登录")));
        return;
    }

    if (route == "/admin/set") {
        if (method != "POST") {
            redirect("/admin", "");
            return;
        }
        if (!sameOrigin || field("csrf") != OpSessionCsrf(sessionId)) {
            send("403 Forbidden", "", AdminNeedOpPage("会话校验失败，请回聊天页重新登录"));
            return;
        }
        std::map<std::string, std::string> currentValues;
        const std::string listing = AdminCall("LIST");
        std::size_t from = 0;
        while (from < listing.size()) {
            const std::size_t end = listing.find('\n', from);
            const std::string line = listing.substr(
                from, end == std::string::npos ? std::string::npos : end - from);
            from = end == std::string::npos ? listing.size() : end + 1;
            const std::size_t tab = line.find('\t');
            if (tab != std::string::npos)
                currentValues[line.substr(0, tab)] = line.substr(tab + 1);
        }
        if (currentValues.empty()) {
            send("502 Bad Gateway", "", AdminNeedOpPage("暂时读不到服务器规则，请稍后重试"));
            return;
        }
        int changed = 0;
        std::string firstError;
        for (const AdminRuleMeta& meta : kAdminRules) {
            const auto current = currentValues.find(meta.name);
            if (current == currentValues.end()) continue;
            const std::string value = meta.isBool
                ? (field(meta.name) == "true" ? "true" : "false")
                : field(meta.name);
            if (value.empty() || value == current->second) continue;
            const std::string request = std::string("SET ") + meta.name + " " + value;
            const std::string reply = AdminCall(request);
            if (reply.rfind("OK", 0) == 0) {
                ++changed;
            } else if (firstError.empty()) {
                firstError = std::string(meta.name) + "：" + Trim(reply);
            }
        }
        std::string message;
        if (firstError.empty()) {
            message = changed == 0 ? "✓ 没有改动" :
                "✓ 已保存 " + std::to_string(changed) + " 项（已写盘并广播给在线客户端）";
        } else {
            message = "✗ 部分失败：" + firstError;
        }
        std::string encoded;
        for (char ch : message) {
            const unsigned char byte = static_cast<unsigned char>(ch);
            if (byte >= 0x80) {
                encoded.push_back(ch);  // 中文原样带过去，浏览器能处理
            } else if ((byte >= '0' && byte <= '9') || (byte >= 'a' && byte <= 'z') ||
                       (byte >= 'A' && byte <= 'Z') || byte == '-' || byte == '_' || byte == '.') {
                encoded.push_back(ch);
            } else {
                char hexText[8];
                std::snprintf(hexText, sizeof(hexText), "%%%02X", byte);
                encoded += hexText;
            }
        }
        redirect("/admin?m=" + encoded, "");
        return;
    }

    std::string message;
    const std::size_t m = query.find("m=");
    if (m != std::string::npos) message = PercentDecode(query.substr(m + 2));
    if (route != "/admin" || method != "GET") {
        send("405 Method Not Allowed", "", "");
        return;
    }
    send("200 OK", "", AdminPage(OpSessionCsrf(sessionId), opNick, message));
}

}  // namespace

int main(int argc, char** argv) {
    dchat::star::Init();
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        auto next = [&]() -> std::string { return (i + 1 < argc) ? argv[++i] : std::string(); };
        if (arg == "--port") {
            g_config.port = std::atoi(next().c_str());
        } else if (arg == "--bind") {
            g_config.bindHost = next();
        } else if (arg == "--server") {
            const std::string value = next();
            const std::size_t colon = value.rfind(':');
            if (colon != std::string::npos) {
                g_config.serverHost = value.substr(0, colon);
                g_config.serverPort = std::atoi(value.c_str() + colon + 1);
            } else {
                g_config.serverHost = value;
            }
        } else if (arg == "--dl") {
            g_config.dlDir = next();
        } else if (arg == "--admin") {
            // --admin 127.0.0.1:5556，指向服务器 --admin-port 开的那个回环端口
            const std::string value = next();
            const std::size_t colon = value.rfind(':');
            if (colon != std::string::npos) {
                g_config.adminHost = value.substr(0, colon);
                g_config.adminPort = std::atoi(value.c_str() + colon + 1);
            } else {
                g_config.adminPort = std::atoi(value.c_str());
            }
        } else if (arg == "--admin-token") {
            g_config.adminTokenFile = next();
        } else if (arg == "--admins") {
            // op 名单文件（服务端工作目录里的 dchat-admins.txt）。
            // 管理页的权限判定读它：昵称在里面 = op = 登录后能进 /admin。
            g_config.adminsFile = next();
        } else if (arg == "--help" || arg == "-h") {
            std::printf("用法：dchat-webd [--port 8080] [--bind 0.0.0.0] [--server 127.0.0.1:5555] [--dl 目录]\n"
                        "                 [--admin 127.0.0.1:5556] [--admin-token 口令文件]\n"
                        "                 [--admins dchat-admins.txt]\n");
            return 0;
        }
    }
    if (g_config.port <= 0 || g_config.port > 65535) g_config.port = 8080;

    if (!dchat::sock::Startup()) {
        std::fprintf(stderr, "socket 初始化失败\n");
        return 1;
    }
    const dchat::sock::Handle listener = dchat::sock::CreateTcp();
    if (listener == dchat::sock::kInvalid) {
        std::fprintf(stderr, "建监听 socket 失败\n");
        return 1;
    }
    dchat::sock::SetReuseAddress(listener);
    const dchat::sock::Address address = dchat::sock::MakeAddress(g_config.bindHost, g_config.port);
    if (!dchat::sock::Bind(listener, address) || !dchat::sock::Listen(listener, 32)) {
        std::fprintf(stderr, "监听 %d 失败\n", g_config.port);
        return 1;
    }
    std::printf("dchat-webd 已启动：http://%s:%d/  （上游 dchat %s:%d，下载目录 %s）\n",
                g_config.bindHost.c_str(), g_config.port, g_config.serverHost.c_str(), g_config.serverPort,
                g_config.dlDir.c_str());
    std::fflush(stdout);

    while (true) {
        dchat::sock::Address peer{};
        const dchat::sock::Handle client = dchat::sock::Accept(listener, &peer);
        if (client == dchat::sock::kInvalid) {
            std::this_thread::sleep_for(std::chrono::milliseconds(50));
            continue;
        }
        std::thread([client]() {
            ServeConnection(client);
            dchat::sock::Close(client);
        }).detach();
    }
}

