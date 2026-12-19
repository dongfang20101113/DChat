#pragma once

#include <algorithm>
#include <cmath>
#include <ctime>
#include <filesystem>
#include <fstream>
#include <map>
#include <string>
#include <vector>
#include "file_transfer.h"

namespace dchat::shares {

struct Listing {
    std::string path, title;
    long long created = 0;
    unsigned visitors = 0, engaged = 0, returning = 0;
    double score = 0;
};

// Stored alongside listed snapshots only. No account, address, or chat history.
struct Popularity {
    struct Visit {
        long long first = 0, last = 0, engaged = 0, previous = 0;
    };
    long long created = 0;
    std::string title;
    std::map<std::string,Visit> visits;
    static constexpr int day = 86400;

    void Create(const std::string& source) {
        created = std::time(nullptr);
        auto head = source.substr(0,8192);
        for (auto& c : head) if (c >= 'A' && c <= 'Z') c += 'a'-'A';
        const auto begin = head.find("<title>");
        if (begin == std::string::npos) return;
        const auto end = head.find("</title>",begin+7);
        if (end == std::string::npos || end-begin > 247) return;
        title = source.substr(begin+7,end-begin-7);
        for (auto& c : title) if (static_cast<unsigned char>(c) < 32) c = ' ';
    }

    bool Save(const std::filesystem::path& file) const {
        const auto tmp = file.string()+".tmp";
        std::ofstream out(tmp);
        out << created << ' ' << Base64Encode(title.empty() ? "HTML" : title) << '\n';
        for (const auto& [id,v] : visits)
            out << id << ' ' << v.first << ' ' << v.last << ' ' << v.engaged << ' ' << v.previous << '\n';
        out.close();
        if (!out) return false;
        std::error_code ec;
        std::filesystem::rename(tmp,file,ec);
        return !ec;
    }

    void Load(const std::filesystem::path& file) {
        std::ifstream in(file);
        std::string id;
        long long stamp;
        std::vector<unsigned char> bytes;
        if (!(in >> stamp >> id) || !Base64Decode(id,&bytes)) return;
        created = stamp;
        title.assign(bytes.begin(),bytes.end());
        Visit v;
        while (visits.size()<512 && in >> id >> v.first >> v.last >> v.engaged >> v.previous)
            if (v.last > std::time(nullptr)-7*day) visits.emplace(id,v);
    }

    bool Record(const std::string& id,bool engaged,long long now) {
        for (auto i=visits.begin();i!=visits.end();)
            if (i->second.last <= now-7*day) i=visits.erase(i); else ++i;
        if (!visits.count(id) && (engaged || visits.size()>=512)) return false;
        auto& v=visits[id];
        if (engaged) {
            if (now-v.first<15 || now-v.last>day || v.engaged>=v.first) return false;
            v.engaged=now;
        } else {
            if (now-v.last<day) return false;
            v.previous=v.last;
            v.first=v.last=now;
        }
        return true;
    }

    Listing Rank(const std::string& path,long long now) const {
        Listing row{path,title,created};
        double weight=0;
        for (const auto& [id,v] : visits) {
            if (now-v.last>=7*day) continue;
            ++row.visitors;
            const bool active=v.engaged && now-v.engaged<7*day;
            const bool repeat=v.previous && now-v.previous<7*day;
            row.engaged+=active;
            row.returning+=repeat;
            weight+=std::exp2(-std::max(0LL,now-v.last)/(2.0*day))*
                (1.0+1.5*active+2.0*repeat);
        }
        row.score=std::log1p(weight)+.8*std::exp2(-std::max(0LL,now-created)/double(day));
        return row;
    }
};
} // namespace dchat::shares
