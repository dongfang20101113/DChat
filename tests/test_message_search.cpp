#include "message_search.h"

#include <stdexcept>
#include <string>
#include <vector>

void Check(bool okay, const char* message) {
    if (!okay) throw std::runtime_error(message);
}

int main() {
    const std::vector<dchat::HistoryEntry> entries = {
        {1, "SAY 10:00 alice Hello one"},
        {2, "RMSG 10:01 private bob 你好\\n世界"},
        {3, "SYS 10:02 Hello system notice"},
        {4, "RMSG 10:03 private alice hello two"},
        {5, "SAY 10:04 bob HELLO three"},
    };
    const auto first = dchat::SearchMessageHistory(entries, "hello", "", 0, 2);
    Check(first.hits.size() == 2 && first.hits[0].seq == 5 && first.hits[1].seq == 4,
          "newest matching chat messages first");
    Check(first.nextBefore == 4, "older-match cursor available");
    const auto older = dchat::SearchMessageHistory(entries, "hello", "", first.nextBefore, 2);
    Check(older.hits.size() == 1 && older.hits[0].seq == 1 && older.nextBefore == 0,
          "pagination excludes already returned results");
    const auto sender = dchat::SearchMessageHistory(entries, "hello", "alice", 0, 10);
    Check(sender.hits.size() == 2 && sender.hits[0].sender == "alice", "sender filter");
    const auto chinese = dchat::SearchMessageHistory(entries, "世界", "", 0, 10);
    Check(chinese.hits.size() == 1 && chinese.hits[0].text == "你好\n世界", "UTF-8 and newline");
    const auto window = dchat::MessageHistoryWindow(entries, 4, 1);
    Check(window.size() == 3 && window[0].seq == 3 && window[2].seq == 5,
          "history window surrounds target");
    Check(dchat::MessageHistoryWindow(entries, 99, 2).empty(), "missing target rejected");
    const std::string longText = std::string(600, 'a') + "needle" + std::string(300, 'z');
    const std::string excerpt = dchat::MessageSearchExcerpt(longText, "needle");
    Check(excerpt.find("needle") != std::string::npos && excerpt.size() < longText.size(),
          "long result shows match in bounded excerpt");
}
