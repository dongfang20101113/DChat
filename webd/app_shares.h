#pragma once

#include <algorithm>
#include <filesystem>
#include <fstream>
#include <map>
#include <mutex>
#include <string>
#include <vector>
#include <sys/stat.h>

#include "file_transfer.h"
#include "plaza.h"

// A separate, bounded store for explicitly published snapshots. Paths are derived
// only from gateway-generated random IDs, never file names or attachment tickets.
namespace dchat::shares {

inline constexpr std::size_t kMaxBytes = 1024 * 1024;
inline bool ValidToken(const std::string& token) {
    return token.size() == 48 && std::all_of(token.begin(), token.end(), [](char c) {
        return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f');
    });
}

class Store {
    struct Entry {
        std::string room, owner;
        std::uintmax_t bytes;
        bool live;
        Popularity popularity{};
    };
    const std::filesystem::path root_ = "webd-shares";
    std::mutex lock_;
    std::map<std::string,Entry> entries_;
    bool initialized_ = false;

    bool Init() {
        namespace fs = std::filesystem;
        if (initialized_) return true;
        ::mkdir(root_.c_str(),0700);
        std::error_code ec;
        if (!fs::is_directory(fs::symlink_status(root_,ec)) || ec) return false;
        for (fs::directory_iterator it(root_,ec), end; !ec && it != end; it.increment(ec)) {
            const auto path = it->path();
            const auto token = path.filename().string();
            if (path.extension() == ".pending" && ValidToken(path.stem().string())) {
                fs::remove(path,ec);
                if (ec) return false;
                continue;
            }
            if (!ValidToken(token) || !fs::is_regular_file(it->symlink_status(ec))) continue;
            const auto size = it->file_size(ec);
            if (ec || size > kMaxBytes + 1024) return false;
            std::ifstream file(path,std::ios::binary);
            std::string room, owner;
            if (std::getline(file,room) && std::getline(file,owner)) {
                entries_[token] = {room,owner,size,true};
                entries_[token].popularity.Load(root_ / (token + ".plaza"));
            }
        }
        initialized_ = !ec;
        return initialized_;
    }

public:
    // The input is a caller-supplied copy, never a reference to another user's file.
    bool Stage(const std::string& room, const std::string& nick, const std::string& token,
               const std::string& source, bool listed) {
        if (!ValidToken(token) || source.empty() || source.size() > kMaxBytes ||
            source.find('\0') != std::string::npos || nick.empty()) return false;
        std::lock_guard<std::mutex> guard(lock_);
        if (!Init() || entries_.count(token) || entries_.size() >= 4096) return false;
        const std::string owner = Base64Encode(nick);
        const auto size = room.size() + owner.size() + 2 + source.size();
        std::uintmax_t total = size, own = size;
        std::size_t count = 0;
        for (const auto& pair : entries_) {
            total += pair.second.bytes;
            if (pair.second.owner == owner) { own += pair.second.bytes; ++count; }
        }
        if (total > 512 * kMaxBytes || own > 64 * kMaxBytes || count >= 128) return false;
        const auto path = root_ / (token + ".pending");
        std::ofstream out(path,std::ios::binary);
        out << room << '\n' << owner << '\n' << source;
        out.close();
        if (!out) {
            std::error_code ec;
            std::filesystem::remove(path,ec);
            return false;
        }
        entries_[token] = {room,owner,size,false};
        if (listed) entries_[token].popularity.Create(source);
        return true;
    }

    bool Finish(const std::vector<std::string>& tokens, bool publish) {
        std::lock_guard<std::mutex> guard(lock_);
        std::error_code ec;
        if (publish) {
            for (const auto& token : tokens) {
                auto it = entries_.find(token);
                if (it == entries_.end() || it->second.live) return false;
                std::filesystem::rename(root_ / (token + ".pending"),root_ / token,ec);
                if (ec) break;
                it->second.live = true;
                const auto& stats = it->second.popularity;
                if (stats.created && !stats.Save(root_ / (token+".plaza")))
                    it->second.popularity = {}; // Keep the working chat link if indexing fails.
            }
            if (!ec) return true;
        }
        for (const auto& token : tokens) {
            const auto it = entries_.find(token);
            if (it == entries_.end()) continue;
            std::filesystem::remove(root_ / (it->second.live ? token : token + ".pending"),ec);
            if (!ec) {
                entries_.erase(it);
                std::filesystem::remove(root_ / (token+".plaza"),ec);
            }
        }
        return false;
    }

    std::vector<Listing> Gallery() {
        std::vector<Listing> rows;
        {
            std::lock_guard<std::mutex> guard(lock_);
            if (!Init()) return rows;
            const auto now = std::time(nullptr);
            for (const auto& [token,e] : entries_)
                if (e.live && e.popularity.created)
                    rows.push_back(e.popularity.Rank("/room/"+e.room+"/"+token,now));
        }
        std::stable_sort(rows.begin(),rows.end(),[](const Listing& a,const Listing& b){
            return a.score!=b.score ? a.score>b.score : a.created>b.created;
        });
        return rows;
    }

    void Activity(const std::string& token,const std::string& id,bool engaged) {
        if (!ValidToken(token) || !ValidToken(id)) return;
        std::lock_guard<std::mutex> guard(lock_);
        if (!Init()) return;
        auto it=entries_.find(token);
        if (it==entries_.end() || !it->second.live) return;
        auto& stats=it->second.popularity;
        if (stats.created && stats.Record(id,engaged,std::time(nullptr)))
            stats.Save(root_ / (token+".plaza"));
    }

    std::string Links(const std::string& nick) {
        const auto owner = Base64Encode(nick);
        std::lock_guard<std::mutex> guard(lock_);
        if (!Init() || owner.empty()) return {};
        std::string out;
        for (const auto& pair : entries_) {
            const auto& entry = pair.second;
            if (entry.live && entry.owner == owner)
                out += "\t/room/" + entry.room + "/" + pair.first;
        }
        return out;
    }

    bool Revoke(const std::string& room, const std::string& nick, const std::string& token) {
        if (!ValidToken(token)) return false;
        std::lock_guard<std::mutex> guard(lock_);
        if (!Init()) return false;
        const auto it = entries_.find(token);
        if (it == entries_.end() || !it->second.live || it->second.room != room ||
            it->second.owner != Base64Encode(nick)) return false;
        std::error_code ec;
        std::filesystem::remove(root_ / token,ec);
        if (ec) return false;
        entries_.erase(it);
        std::filesystem::remove(root_ / (token+".plaza"),ec);
        return true;
    }

    std::string Read(const std::string& room, const std::string& token) {
        if (!ValidToken(token)) return {};
        std::lock_guard<std::mutex> guard(lock_);
        if (!Init()) return {};
        const auto it = entries_.find(token);
        if (it == entries_.end() || !it->second.live || it->second.room != room) return {};
        std::ifstream in(root_ / token,std::ios::binary);
        std::string header, owner;
        if (!std::getline(in,header) || header != room || !std::getline(in,owner) ||
            owner != it->second.owner) return {};
        return {std::istreambuf_iterator<char>(in),std::istreambuf_iterator<char>()};
    }
};

class Pending {
    Store& store_;
    std::vector<std::string> tokens_;
public:
    explicit Pending(Store& store) : store_(store) {}
    Pending(const Pending&) = delete;
    Pending& operator=(const Pending&) = delete;
    ~Pending() { if (!tokens_.empty()) store_.Finish(tokens_,false); }
    bool Add(const std::string& room, const std::string& nick, const std::string& token,
             const std::string& html, bool listed) {
        if (!store_.Stage(room,nick,token,html,listed)) return false;
        tokens_.push_back(token);
        return true;
    }
    bool Publish() {
        const bool ok = store_.Finish(tokens_,true);
        tokens_.clear();
        return ok;
    }
};
}  // namespace dchat::shares
