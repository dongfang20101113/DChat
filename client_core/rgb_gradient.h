#pragma once

#include <algorithm>
#include <array>
#include <cstdint>
#include <string>
#include <vector>

// Shared by the UTF-8 client core and the Win32 UTF-16 renderer.
// Only <gradient:#rrggbb:#rrggbb>text</gradient>, with 2 to 8 RGB stops.
namespace dchat::gradient {

inline std::uint32_t Blend(const std::array<std::uint32_t, 8>& stops, std::size_t count,
                           std::size_t index, std::size_t steps) {
    if (steps <= 1) return stops[0];
    const auto position = index * (count - 1);
    const auto left = position / (steps - 1);
    if (left == count - 1) return stops[left];
    const auto weight = position % (steps - 1);
    std::uint32_t result = 0;
    for (unsigned shift : {0u, 8u, 16u}) {
        const auto a = (stops[left] >> shift) & 255u;
        const auto b = (stops[left + 1] >> shift) & 255u;
        const auto channel = (a * (steps - 1 - weight) + b * weight + (steps - 1) / 2) / (steps - 1);
        result |= static_cast<std::uint32_t>(channel) << shift;
    }
    return result;
}

template<class String>
std::uint32_t Next(const String& s, std::size_t& i) {
    if constexpr (sizeof(typename String::value_type) == 1) {
        auto ch = static_cast<unsigned char>(s[i++]);
        if (ch < 0xc2 || ch > 0xf4) return ch;
        unsigned more = ch < 0xe0 ? 1 : ch < 0xf0 ? 2 : 3;
        std::uint32_t value = ch & (0x3f >> more);
        while (more-- && i < s.size() && (s[i] & 0xc0) == 0x80)
            value = (value << 6) | (s[i++] & 0x3f);
        return value;
    } else {
        std::uint32_t ch = s[i++];
        if (ch >= 0xd800 && ch <= 0xdbff && i < s.size() && s[i] >= 0xdc00 && s[i] <= 0xdfff)
            ch = 0x10000 + ((ch - 0xd800) << 10) + (s[i++] - 0xdc00);
        return ch;
    }
}

template<class String>
bool Match(const String& text, std::size_t offset, const char* word) {
    while (*word) {
        if (offset >= text.size() || text[offset++] != *word++) return false;
    }
    return true;
}

// Returns the position after the closing tag, or zero without consuming malformed input.
template<class String, class Emit>
std::size_t Read(const String& text, std::size_t start, std::size_t budget, Emit emit) {
    if (!Match(text, start, "<gradient:")) return 0;
    std::array<std::uint32_t, 8> stops{};
    std::size_t count = 0, pos = start + 10;
    for (;;) {
        if (count == stops.size() || pos + 7 >= text.size() || text[pos++] != '#') return 0;
        std::uint32_t rgb = 0;
        for (int j = 0; j < 6; ++j) {
            auto c = text[pos++];
            if (c >= '0' && c <= '9') rgb = rgb * 16 + c - '0';
            else if (c >= 'a' && c <= 'f') rgb = rgb * 16 + c - 'a' + 10;
            else if (c >= 'A' && c <= 'F') rgb = rgb * 16 + c - 'A' + 10;
            else return 0;
        }
        stops[count++] = rgb;
        if (text[pos++] == '>') break;
        if (text[pos - 1] != ':') return 0;
    }
    const auto body = pos;
    while (pos < text.size() && text[pos] != '<' && text[pos] != '\n' && text[pos] != '\r') ++pos;
    if (count < 2 || pos == body || !Match(text, pos, "</gradient>")) return 0;
    // Keep combining marks, variation selectors and joined emoji with their base.
    std::vector<std::size_t> offsets;
    std::uint32_t previous = 0;
    bool flag = false;
    for (auto i = body; i < pos;) {
        const auto at = i;
        const auto ch = Next(text, i);
        const bool regional = ch >= 0x1f1e6 && ch <= 0x1f1ff;
        if (at == body || (ch != 0x200d && previous != 0x200d && !(regional && flag) &&
            !(ch >= 0x300 && ch <= 0x36f) && !(ch >= 0xfe00 && ch <= 0xfe0f) &&
            !(ch >= 0x1f3fb && ch <= 0x1f3ff))) offsets.push_back(at);
        flag = regional && !flag;
        previous = ch;
    }
    const auto size = offsets.size();
    offsets.push_back(pos);
    const auto steps = (std::min)({size, budget, std::size_t(64)});
    if (!steps) emit(text.substr(body, pos - body), 0, false);
    for (std::size_t n = 0; n < steps; ++n) {
        const auto begin = offsets[n * size / steps];
        const auto end = offsets[(n + 1) * size / steps];
        emit(text.substr(begin, end - begin), Blend(stops, count, n, steps), true);
    }
    return pos + 11;
}

}  // namespace dchat::gradient
