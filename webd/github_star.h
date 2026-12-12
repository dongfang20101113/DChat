#pragma once
#include <string>

namespace dchat::star {
struct Response {
    std::string status, body, cookie;
    bool html = false;
};
#ifdef DCHAT_GITHUB_STAR
void Init();
bool Enabled(const std::string& host, bool https);
Response Handle(const std::string& path, const std::string& method, const std::string& origin,
                const std::string& browser, bool intent);
#else
inline void Init() {}
inline bool Enabled(const std::string&, bool) { return false; }
inline Response Handle(const std::string&, const std::string&, const std::string&,
                       const std::string&, bool) { return {"404 Not Found", "", ""}; }
#endif
}
