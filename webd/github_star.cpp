#include "github_star.h"
#include "crypto.h"
#include "file_transfer.h"
#include "bot_json_value.h"
#include <curl/curl.h>
#include <openssl/sha.h>
#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <fstream>
#include <map>
#include <mutex>
#include <string>
#include <vector>

namespace dchat::star {
namespace {
using Clock = std::chrono::steady_clock;
using namespace std::chrono_literals;
constexpr char kAllowed[] = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.";
constexpr char kTarget[] = "https://api.github.com/user/starred/dongfang20101113/DChat";
constexpr char kToken[] = "https://github.com/login/oauth/access_token";
struct Config { std::string host, client, secret; };
Config config;
struct Attempt {
    std::string browser, verifier;
    Clock::time_point expires;
};
std::mutex guard;
std::map<std::string, Attempt> pending;
Clock::time_point window;
unsigned starts = 0, busy = 0;

std::string Random() {
    std::vector<unsigned char> bytes;
    if (!RandomBytes(32, &bytes)) return {};
    std::string out;
    const char* hex = "0123456789abcdef";
    for (unsigned char b : bytes) { out += hex[b >> 4]; out += hex[b & 15]; }
    return out;
}

std::string Challenge(const std::string& verifier) {
    unsigned char hash[SHA256_DIGEST_LENGTH];
    SHA256(reinterpret_cast<const unsigned char*>(verifier.data()), verifier.size(), hash);
    std::string out = Base64Encode(hash, sizeof hash);
    std::replace(out.begin(), out.end(), '+', '-');
    std::replace(out.begin(), out.end(), '/', '_');
    return out.substr(0, out.find('='));
}

std::string Redirect() {
    return "https%3A%2F%2F" + config.host + "%2Fgithub%2Fstar%2Fcallback";
}

Response Start() {
    const auto now = Clock::now();
    const auto browser = Random(), state = Random(), verifier = Random();
    if (browser.empty() || state.empty() || verifier.empty()) return {"503 Service Unavailable","",""};
    {
        std::lock_guard<std::mutex> lock(guard);
        for (auto it = pending.begin(); it != pending.end();) {
            if (it->second.expires <= now) it = pending.erase(it);
            else ++it;
        }
        if (now - window >= 1min) { window = now; starts = 0; }
        if (pending.size() >= 512 || starts >= 60) return {"429 Too Many Requests","",""};
        ++starts;
        pending.emplace(state, Attempt{browser,verifier,now + 10min});
    }
    return {"200 OK", "https://github.com/login/oauth/authorize?client_id=" + config.client +
        "&redirect_uri=" + Redirect() + "&state=" + state +
        "&code_challenge_method=S256&code_challenge=" + Challenge(verifier),
        "__Host-dchat_star=" + browser + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600"};
}

size_t Collect(char* bytes, size_t size, size_t count, void* user) {
    auto& body = *static_cast<std::string*>(user);
    const size_t length = size * count;
    if (length > 16384 - body.size()) return 0;
    body.append(bytes, length);
    return length;
}

// Never forward redirects or pass credentials via argv. Only these two HTTPS
// endpoints are reachable, regardless of user input.
long Request(const std::string& form, const std::string& token, std::string& body) {
    CURL* curl = curl_easy_init();
    if (!curl) return 0;
    curl_slist* headers = curl_slist_append(nullptr, "Accept: application/json");
    if (!token.empty()) {
        headers = curl_slist_append(headers, ("Authorization: Bearer " + token).c_str());
        headers = curl_slist_append(headers, "Content-Length: 0");
        curl_easy_setopt(curl, CURLOPT_CUSTOMREQUEST, "PUT");
    } else {
        curl_easy_setopt(curl, CURLOPT_POSTFIELDS, form.c_str());
    }
    curl_easy_setopt(curl, CURLOPT_URL, token.empty() ? kToken : kTarget);
    curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(curl, CURLOPT_USERAGENT, "DChat-Star");
    curl_easy_setopt(curl, CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT, 4L);
    curl_easy_setopt(curl, CURLOPT_TIMEOUT, 10L);
    curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, Collect);
    curl_easy_setopt(curl, CURLOPT_WRITEDATA, &body);
    long status = 0;
    if (curl_easy_perform(curl) == CURLE_OK) curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &status);
    curl_slist_free_all(headers);
    curl_easy_cleanup(curl);
    return status;
}

template<typename Transport>
bool Exchange(const std::string& code, const std::string& verifier, Transport request) {
    std::string json, error;
    dshbot::JsonValue data;
    const auto fields = "client_id=" + config.client + "&client_secret=" + config.secret +
        "&redirect_uri=" + Redirect() + "&code=" + code + "&code_verifier=" + verifier;
    if (request(fields, "", json) != 200 || !dshbot::ParseJsonValue(json, &data, &error)) return false;
    const auto token = data.GetString("access_token");
    if (token.empty() || token.find_first_not_of(kAllowed) != std::string::npos) return false;
    std::string ignored;
    return request("", token, ignored) == 204;
}

// OAuth values issued by GitHub and our state use URL-safe ASCII. Reject duplicates.
std::string Field(const std::string& query, const std::string& name) {
    const std::string key = "&" + name + "=";
    const auto start = query.find(key);
    if (start == std::string::npos || query.find(key, start+1) != std::string::npos) return {};
    const auto pos = start + key.size();
    return query.substr(pos, query.find('&', pos) - pos);
}

Response Result(const std::string& result, const std::string& message) {
    return {"200 OK", "<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        "<title>GitHub Star · DChat</title><link rel=\"stylesheet\" href=\"/assets/tokens.css\">"
        "<link rel=\"stylesheet\" href=\"/assets/home/page.css\"><body class=\"star-result\" data-result=\"" +
        result + "\"><main><h1>DChat</h1><p>" + message + "</p><a class=\"btn\" "
        "href=\"https://github.com/dongfang20101113/DChat\">查看 GitHub 仓库</a></main>"
        "<script src=\"/assets/home/star.js\"></script></body></html>",
        "__Host-dchat_star=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0",true};
}
} // namespace

void Init() {
    const char* dir = std::getenv("CREDENTIALS_DIRECTORY");
    if (!dir) return;
    std::ifstream file(std::string(dir) + "/github-star");
    Config candidate;
    if (!(file >> candidate.host >> candidate.client >> candidate.secret)) return;
    for (auto* value : {&candidate.host,&candidate.client,&candidate.secret}) {
        if (value->size() > 255 || value->find_first_not_of(kAllowed) != std::string::npos) return;
    }
    if (curl_global_init(CURL_GLOBAL_DEFAULT) == CURLE_OK) config = candidate;
}

bool Enabled(const std::string& host, bool https) {
    return https && !config.host.empty() && host == config.host;
}

Response Handle(const std::string& path, const std::string& method, const std::string& origin,
                const std::string& browser, bool intent) {
    if (path == "/github/star/start" && method == "POST") {
        if (!intent || origin != "https://" + config.host) return {"403 Forbidden","",""};
        return Start();
    }
    if (path.rfind("/github/star/callback?",0) != 0 || method != "GET") return {"404 Not Found","",""};
    const auto query = "&" + path.substr(path.find('?')+1);
    const auto state = Field(query,"state"), code = Field(query,"code");
    std::string verifier;
    {
        std::lock_guard<std::mutex> lock(guard);
        auto it = pending.find(state);
        if (it == pending.end() || browser != it->second.browser || it->second.expires <= Clock::now())
            return {"400 Bad Request","授权已过期或不匹配，请关闭窗口后重试。",""};
        verifier = it->second.verifier;
        pending.erase(it);
        if (!Field(query,"error").empty()) return Result("cancel","授权未完成，未添加星标。");
        if (busy >= 4 || code.empty() || code.size() > 256 || code.find_first_not_of(kAllowed) != std::string::npos)
            return Result("error","无法完成授权，请关闭窗口后重试。");
        ++busy;
    }
    const bool ok = Exchange(code, verifier, Request);
    {
        std::lock_guard<std::mutex> lock(guard);
        --busy;
    }
    return ok ? Result("ok","已为 DChat 添加 GitHub 星标，感谢支持！")
              : Result("error","未能确认点星结果，请查看 GitHub 仓库。");
}
} // namespace dchat::star
