#pragma once

#include "history_store.h"

#include <cstddef>
#include <string>
#include <vector>

namespace dchat {

struct MessageSearchHit {
    unsigned long long seq = 0;
    std::string time;
    std::string sender;
    std::string text;
};

struct MessageSearchPage {
    std::vector<MessageSearchHit> hits; // newest first
    unsigned long long nextBefore = 0; // zero means no older matches
};

MessageSearchPage SearchMessageHistory(const std::vector<HistoryEntry>& entries,
                                       const std::string& query, const std::string& sender,
                                       unsigned long long before, std::size_t limit);
std::vector<HistoryEntry> MessageHistoryWindow(const std::vector<HistoryEntry>& entries,
                                                unsigned long long target, std::size_t radius);
std::string MessageSearchExcerpt(const std::string& text, const std::string& query);

} // namespace dchat
