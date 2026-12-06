#include "message_search.h"

#include "protocol.h"
#include "render.h"

#include <algorithm>
#include <cctype>

namespace dchat {
namespace {
std::string LowerAscii(std::string text) {
    for (char& ch : text) ch = static_cast<char>(
        std::tolower(static_cast<unsigned char>(ch)));
    return text;
}

bool ParseHistoryMessage(const std::string& line, SayInfo* info) {
    const Message message = ParseLine(line);
    if (message.command == "SAY") return ParseSay(line, "", info);
    if (message.command != "RMSG") return false;
    std::string rest = message.rest;
    std::string time;
    const std::size_t first = rest.find(' ');
    if (first != std::string::npos && LooksLikeTime(rest.substr(0, first))) {
        time = rest.substr(0, first);
        rest.erase(0, first + 1);
    }
    const std::size_t roomEnd = rest.find(' ');
    if (roomEnd == std::string::npos) return false;
    rest.erase(0, roomEnd + 1);
    return ParseSay("SAY " + (time.empty() ? "" : time + " ") + rest, "", info);
}
} // namespace

MessageSearchPage SearchMessageHistory(const std::vector<HistoryEntry>& entries,
                                       const std::string& query, const std::string& sender,
                                       unsigned long long before, std::size_t limit) {
    MessageSearchPage page;
    if (query.empty() || limit == 0) return page;
    const std::string needle = LowerAscii(query);
    for (auto it = entries.rbegin(); it != entries.rend(); ++it) {
        if (before != 0 && it->seq >= before) continue;
        SayInfo message;
        if (!ParseHistoryMessage(it->line, &message) ||
            (!sender.empty() && message.nick != sender) ||
            LowerAscii(message.text).find(needle) == std::string::npos) continue;
        if (page.hits.size() == limit) {
            page.nextBefore = page.hits.back().seq;
            break;
        }
        page.hits.push_back({it->seq, message.time, message.nick, message.text});
    }
    return page;
}

std::vector<HistoryEntry> MessageHistoryWindow(const std::vector<HistoryEntry>& entries,
                                                unsigned long long target, std::size_t radius) {
    const auto found = std::find_if(entries.begin(), entries.end(), [target](const HistoryEntry& entry) {
        return entry.seq == target;
    });
    if (found == entries.end()) return {};
    const std::size_t at = static_cast<std::size_t>(found - entries.begin());
    const std::size_t begin = at > radius ? at - radius : 0;
    const std::size_t end = std::min(entries.size(), at + radius + 1);
    return {entries.begin() + static_cast<std::ptrdiff_t>(begin),
            entries.begin() + static_cast<std::ptrdiff_t>(end)};
}

std::string MessageSearchExcerpt(const std::string& text, const std::string& query) {
    const std::size_t match = LowerAscii(text).find(LowerAscii(query));
    if (match == std::string::npos || text.size() <= 440) return text;
    std::size_t begin = match > 120 ? match - 120 : 0;
    while (begin < match && (static_cast<unsigned char>(text[begin]) & 0xc0) == 0x80) ++begin;
    std::size_t end = std::min(text.size(), match + query.size() + 300);
    while (end < text.size() && (static_cast<unsigned char>(text[end]) & 0xc0) == 0x80) ++end;
    return (begin ? "…" : "") + text.substr(begin, end - begin) +
           (end < text.size() ? "…" : "");
}
} // namespace dchat
