#include "session_tokens.h"

#include <filesystem>
#include <fstream>
#include <iterator>
#include <stdexcept>
#include <string>

void Check(bool okay, const char* message) {
    if (!okay) throw std::runtime_error(message);
}

int main() {
    const auto path = std::filesystem::temp_directory_path() /
        ("dchat-session-tokens-" + std::to_string(std::time(nullptr)) + ".txt");
    std::filesystem::remove(path);
    const std::time_t now = std::time(nullptr);
    dchat::SessionTokens store(path.string());
    Check(store.Load(now), "load empty store");
    const std::string first = store.Issue("alice", "salt1", now);
    Check(dchat::SessionTokens::ValidToken(first), "issue valid token");
    std::string user, salt;
    Check(store.Lookup(first, now, &user, &salt), "lookup issued token");
    Check(user == "alice" && salt == "salt1", "lookup account binding");
    std::ifstream saved(path);
    const std::string disk((std::istreambuf_iterator<char>(saved)),
                           std::istreambuf_iterator<char>());
    Check(disk.find(first) == std::string::npos, "raw token absent from disk");
    dchat::SessionTokens reloaded(path.string());
    Check(reloaded.Load(now), "reload persisted store");
    Check(reloaded.Lookup(first, now, &user, &salt), "lookup after restart");
    Check(!reloaded.Lookup(first, now + 12 * 3600, nullptr, nullptr), "expiry");
    Check(reloaded.Revoke(first), "revoke token");
    Check(!reloaded.Lookup(first, now, nullptr, nullptr), "revoked token rejected");
    const std::string second = reloaded.Issue("alice", "salt2", now);
    Check(!second.empty(), "second token issued");
    Check(reloaded.RevokeUser("alice"), "revoke all user sessions");
    Check(!reloaded.Lookup(second, now, nullptr, nullptr), "user sessions rejected");
    std::filesystem::remove(path);
    {
        std::ofstream broken(path);
        broken << "not a valid session row\n";
    }
    dchat::SessionTokens malformed(path.string());
    Check(!malformed.Load(now), "corrupt session file rejected");
    std::filesystem::remove(path);
}
