#include "web_security.h"

#include <cassert>
#include <string>

int main() {
    using dchat::web::AsciiFileNameFallback;
    using dchat::web::EscapeHtml;
    using dchat::web::Rfc5987Encode;
    using dchat::web::SafeReleaseName;

    assert(EscapeHtml("<script>\"'&") == "&lt;script&gt;&quot;&#39;&amp;");
    assert(EscapeHtml("中文") == "中文");
    assert(SafeReleaseName("dchat-linux-x86_64.tar.gz"));
    for (const std::string& bad : {"", "../token", ".hidden", "report\r\nHeader: value",
                                   "a\".zip", "folder/file.zip", "x\\y.zip", "bad%0a.zip"}) {
        assert(!SafeReleaseName(bad));
    }
    assert(Rfc5987Encode("name with space.txt") == "name%20with%20space.txt");
    assert(AsciiFileNameFallback("a\r\nb.txt") == "a__b.txt");
    return 0;
}
