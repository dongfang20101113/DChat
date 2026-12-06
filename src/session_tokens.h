#pragma once

#include <cstddef>
#include <ctime>
#include <map>
#include <mutex>
#include <string>

namespace dchat {

// Server-owned, revocable browser sessions. Only SHA-256 token digests reach disk.
class SessionTokens {
public:
    explicit SessionTokens(std::string path);
    bool Load(std::time_t now);
    std::string Issue(const std::string& user, const std::string& accountSalt, std::time_t now);
    bool Lookup(const std::string& token, std::time_t now,
                std::string* user, std::string* accountSalt) const;
    bool Revoke(const std::string& token);
    bool RevokeUser(const std::string& user);
    bool Sweep(std::time_t now);
    static bool ValidToken(const std::string& token);

private:
    struct Entry {
        std::string user;
        std::string accountSalt;
        std::time_t expires = 0;
    };
    bool SaveLocked() const;
    std::string path_;
    mutable std::mutex mutex_;
    std::map<std::string, Entry> entries_; // key: SHA-256 of 256-bit random token
};

} // namespace dchat
