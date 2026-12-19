#include "arena.h"
#include <iostream>
#define CHECK(x) do { if(!(x)){ std::cerr << #x << " failed\n"; return 1; } } while(0)
using namespace dchat::arena;
int main(){
    for(auto p:starts)CHECK(clear(p));
    CHECK(!sees({0,4},{0,-4}));
    CHECK(sees({-5,13},{-5,10}));
    Match game;
    for(auto& p:game.players){p.human=true;p.safe=0;}
    auto& a=game.players[0];auto& b=game.players[1];
    a.pos={0,4};b.pos={0,-4};
    game.control(0,{16,0,0,0});
    CHECK(b.hp==100&&a.ammo[0]==29);
    for(int i=0;i<50;i++){game.control(0,{1,0,0,0});game.step(.02);}
    CHECK(a.pos.z>=1.86&&a.pos.z<2.0);
    a.pos={0,7};b.pos={0,3};game.players[2].pos={-12,-4};
    game.control(0,{16,0,0,0});
    CHECK(b.hp==46&&a.hits==1);
    for(int i=0;i<8;i++)game.step(.02);
    CHECK(b.hp==0&&a.score==1&&b.deaths==1);
    game.control(0,{32,0,0,0});
    for(int i=0;i<130;i++)game.step(.02);
    CHECK(b.hp==100&&a.ammo[0]==30);
    game.left=.01;game.step(.02);CHECK(game.end>0);
    for(int i=0;i<360;i++)game.step(.02);
    CHECK(game.round==2&&a.score==0);
    Match bots;
    for(int i=0;i<900;i++)bots.step(.02);
    for(auto& p:bots.players)CHECK(clear(p.pos));
    CHECK(bots.events>0);
    Connection users[8];
    for(int i=0;i<6;i++)CHECK(users[i].receive(i==0?"ABC123 1 create":"ABC123 1 join").find("\"id\":"+std::to_string(i))!=std::string::npos);
    CHECK(users[6].receive("ABC123 1 join").find("full")!=std::string::npos);
    CHECK(users[7].receive("DEF456 1 solo").find("\"id\":0")!=std::string::npos);
    Connection outsider;
    CHECK(outsider.receive("DEF456 1 join").find("missing")!=std::string::npos);
    CHECK(users[0].receive("1 8 0 0").empty());
    CHECK(users[1].receive("8 0 0 1").find("players")!=std::string::npos);
}
