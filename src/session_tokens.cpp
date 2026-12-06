#include "session_tokens.h"

#include "crypto.h"
#include "crypto_backend.h"

#include <algorithm>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <vector>

namespace dchat {
namespace {
constexpr std::time_t kLifetime = 12 * 3600;
constexpr std::size_t kTotalLimit = 4096;
constexpr std::size_t kPerUserLimit = 8;

std::string Hex(const std::vector<unsigned char>& bytes) {
    static constexpr char digits[] = "0123456789abcdef";
    std::string out;
    out.reserve(bytes.size() * 2);
    for (unsigned char byte : bytes) {
        out.push_back(digits[byte >> 4]);
        out.push_back(digits[byte & 15]);
    }
    return out;
}
std::string Digest(const std::string& token) {
    std::vector<unsigned char> hash;
    if (!BackendSha256(reinterpret_cast<const unsigned char*>(token.data()), token.size(), &hash) ||
        hash.size() != 32) return {};
    return Hex(hash);
}
bool SafeField(const std::string& text) {
    return !text.empty() && text.size() <= 128 &&
        text.find_first_of("\t\r\n ") == std::string::npos;
}
} // namespace

SessionTokens::SessionTokens(std::string path) : path_(std::move(path)) {}

bool SessionTokens::ValidToken(const std::string& token) {
    return token.size() == 64 && std::all_of(token.begin(), token.end(), [](char c) {
        return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f');
    });
}

bool SessionTokens::Load(std::time_t now) {
    std::lock_guard<std::mutex> lock(mutex_);
    entries_.clear();
    std::ifstream in(path_, std::ios::binary);
    if (!in) return !std::filesystem::exists(path_);
    std::string line;
    while (std::getline(in, line)) {
        if (line.empty()) continue;
        std::istringstream row(line);
        std::string digest, user, salt, expiresText, extra;
        if (!(row >> digest >> user >> salt >> expiresText) || (row >> extra) ||
            !ValidToken(digest) || !SafeField(user) || !SafeField(salt) ||
            entries_.size() >= kTotalLimit) { entries_.clear(); return false; }
        std::time_t expires = 0;
        try { expires = static_cast<std::time_t>(std::stoll(expiresText)); }
        catch (...) { entries_.clear(); return false; }
        if (expires > now && expires <= now + kLifetime) entries_[digest] = {user, salt, expires};
    }
    return in.eof();
}

bool SessionTokens::SaveLocked() const {
    namespace fs = std::filesystem;
    const std::string temporary = path_ + ".tmp";
    std::ofstream out(temporary, std::ios::binary | std::ios::trunc);
    if (!out) return false;
    std::error_code ec;
    fs::permissions(temporary, fs::perms::owner_read | fs::perms::owner_write,
                    fs::perm_options::replace, ec);
    if (ec) { out.close(); fs::remove(temporary, ec); return false; }
    for (const auto& item : entries_)
        out << item.first << '\t' << item.second.user << '\t'
            << item.second.accountSalt << '\t' << item.second.expires << '\n';
    out.flush();
    const bool okay = out.good();
    out.close();
    if (!okay) { fs::remove(temporary, ec); return false; }
    fs::rename(temporary, path_, ec);
#ifdef _WIN32
    if (ec) { fs::remove(path_, ec); ec.clear(); fs::rename(temporary, path_, ec); }
#endif
    if (ec) { fs::remove(temporary, ec); return false; }
    return true;
}

std::string SessionTokens::Issue(const std::string& user, const std::string& salt, std::time_t now) {
    if (!SafeField(user) || !SafeField(salt)) return {};
    std::vector<unsigned char> bytes;
    if (!RandomBytes(32, &bytes)) return {};
    const std::string token = Hex(bytes);
    const std::string digest = Digest(token);
    if (digest.empty()) return {};
    std::lock_guard<std::mutex> lock(mutex_);
    const auto previous = entries_;
    for (auto it = entries_.begin(); it != entries_.end();) {
        if (it->second.expires <= now) it = entries_.erase(it); else ++it;
    }
    std::size_t count = 0;
    for (const auto& item : entries_) if (item.second.user == user) ++count;
    if (count >= kPerUserLimit) {
        auto oldest = entries_.end();
        for (auto it = entries_.begin(); it != entries_.end(); ++it)
            if (it->second.user == user &&
                (oldest == entries_.end() || it->second.expires < oldest->second.expires)) oldest = it;
        if (oldest != entries_.end()) entries_.erase(oldest);
    }
    if (entries_.size() >= kTotalLimit) { entries_ = previous; return {}; }
    entries_[digest] = {user, salt, now + kLifetime};
    if (!SaveLocked()) { entries_ = previous; return {}; }
    return token;
}

bool SessionTokens::Lookup(const std::string& token, std::time_t now,
                           std::string* user, std::string* salt) const {
    if (!ValidToken(token)) return false;
    const std::string digest = Digest(token);
    if (digest.empty()) return false;
    std::lock_guard<std::mutex> lock(mutex_);
    const auto it = entries_.find(digest);
    if (it == entries_.end() || it->second.expires <= now) return false;
    if (user) *user = it->second.user;
    if (salt) *salt = it->second.accountSalt;
    return true;
}

bool SessionTokens::Revoke(const std::string& token) {
    if (!ValidToken(token)) return false;
    const std::string digest = Digest(token);
    if (digest.empty()) return false;
    std::lock_guard<std::mutex> lock(mutex_);
    const auto previous = entries_;
    if (!entries_.erase(digest)) return true;
    if (SaveLocked()) return true;
    entries_ = previous;
    return false;
}

bool SessionTokens::RevokeUser(const std::string& user) {
    std::lock_guard<std::mutex> lock(mutex_);
    const auto previous = entries_;
    bool changed = false;
    for (auto it = entries_.begin(); it != entries_.end();) {
        if (it->second.user == user) { it = entries_.erase(it); changed = true; }
        else ++it;
    }
    if (!changed || SaveLocked()) return true;
    entries_ = previous;
    return false;
}

bool SessionTokens::Sweep(std::time_t now) {
    std::lock_guard<std::mutex> lock(mutex_);
    const auto previous = entries_;
    bool changed = false;
    for (auto it = entries_.begin(); it != entries_.end();) {
        if (it->second.expires <= now) { it = entries_.erase(it); changed = true; }
        else ++it;
    }
    if (!changed || SaveLocked()) return true;
    entries_ = previous;
    return false;
}
} // namespace dchat
