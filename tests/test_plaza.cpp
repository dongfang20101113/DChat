#include "plaza.h"
#include <iostream>

#define CHECK(expr) do { if (!(expr)) { std::cerr << #expr << " failed\n"; return 1; } } while (0)

int main() {
    using dchat::shares::Popularity;
    const long long t=1700000000;
    Popularity stats;
    stats.Create("<TITLE>Demo</TITLE>");
    CHECK(stats.title=="Demo");
    stats.created=t;
    const auto initial=stats.Rank("",t);
    CHECK(!stats.Record("a",true,t));
    CHECK(stats.Record("a",false,t));
    CHECK(!stats.Record("a",false,t+1));
    CHECK(!stats.Record("a",true,t+14));
    auto opened=stats.Rank("",t+15);
    CHECK(opened.visitors==1 && opened.score>initial.score);
    CHECK(stats.Record("a",true,t+15));
    CHECK(!stats.Record("a",true,t+16));
    auto engaged=stats.Rank("",t+15);
    CHECK(engaged.engaged==1 && engaged.score>opened.score);
    const auto tomorrow=t+Popularity::day;
    CHECK(stats.Rank("",tomorrow).score<engaged.score);
    CHECK(stats.Record("a",false,tomorrow));
    const auto again=stats.Rank("",tomorrow);
    CHECK(again.returning==1 && again.visitors==1);
    CHECK(stats.Record("b",false,tomorrow));
    CHECK(stats.Rank("",tomorrow).visitors==2);
    CHECK(stats.Rank("",tomorrow+7*Popularity::day).visitors==0);
    return 0;
}
