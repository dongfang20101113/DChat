#pragma once

#include <algorithm>
#include <string>

namespace dchat { namespace web {

inline std::string EscapeHtml(const std::string& input) {
    std::string out;
    out.reserve(input.size());
    for (char ch : input) {
        switch (ch) {
        case '&': out += "&amp;"; break;
        case '<': out += "&lt;"; break;
        case '>': out += "&gt;"; break;
        case '"': out += "&quot;"; break;
        case '\'': out += "&#39;"; break;
        default: out.push_back(ch); break;
        }
    }
    return out;
}

inline bool SafeReleaseName(const std::string& name) {
    if (name.empty() || name[0] == '.' || name.find("..") != std::string::npos) return false;
    return std::all_of(name.begin(), name.end(), [](unsigned char ch) {
        return (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') ||
               (ch >= '0' && ch <= '9') || ch == '.' || ch == '_' || ch == '-';
    });
}

inline std::string AsciiFileNameFallback(const std::string& name) {
    std::string out;
    for (unsigned char ch : name) {
        out.push_back((ch >= 0x20 && ch < 0x7f && ch != '"' && ch != '\\') ?
            static_cast<char>(ch) : '_');
    }
    return out.empty() ? std::string("download") : out;
}

inline std::string Rfc5987Encode(const std::string& text) {
    static constexpr char kHex[] = "0123456789ABCDEF";
    std::string out;
    for (unsigned char ch : text) {
        const bool safe = (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') ||
                          (ch >= '0' && ch <= '9') || ch == '-' || ch == '.' || ch == '_' ||
                          ch == '~';
        if (safe) out.push_back(static_cast<char>(ch));
        else { out.push_back('%'); out.push_back(kHex[ch >> 4]); out.push_back(kHex[ch & 15]); }
    }
    return out;
}

} }
