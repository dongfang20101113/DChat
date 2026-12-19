#pragma once
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <iomanip>
#include <map>
#include <memory>
#include <mutex>
#include <random>
#include <sstream>
#include <string>

namespace dchat::arena {
constexpr double pi=3.14159265359;
struct Point { double x=0,z=0; };
inline double distance(Point a,Point b){return std::hypot(a.x-b.x,a.z-b.z);}
struct Block { double x,z,w,d,h; int style; };
// Shared by navigation, hit tests, and the rendered geometry sent at join.
constexpr Block yard[]={
    {-7,-6,5,6,5.6,0},{7,6,5,6,5.6,0},
    {-7,7,4,4,3.5,1},{7,-7,4,4,3.5,1},
    {0,0,3,3,3.2,2},{-1.8,-10,4.6,2,2.3,3},{1.8,10,4.6,2,2.3,3},
    {-12,1,2.3,5,2.4,4},{12,-1,2.3,5,2.4,4},
    {-3,4,1.8,1.8,1.9,2},{3,-4,1.8,1.8,1.9,2},
    {-12,-11,2,2,2,2},{12,11,2,2,2,2},
    {-6,0,2,1.6,2,2},{6,0,2,1.6,2,2}
};
constexpr Point starts[]={{-5,13},{5,-13},{-14,-6},{14,6},{11,-13},{-11,13},{0,6},{0,-6}};
inline bool clear(Point p){
    if(std::abs(p.x)>15.6||std::abs(p.z)>15.6)return false;
    for(auto b:yard)if(std::abs(p.x-b.x)<b.w*.5+.36&&std::abs(p.z-b.z)<b.d*.5+.36)return false;
    return true;
}
inline void move(Point& p,double dx,double dz){
    if(clear({p.x+dx,p.z}))p.x+=dx;
    if(clear({p.x,p.z+dz}))p.z+=dz;
}
// Slab intersections along a horizontal unit ray. Heights are relative to the floor.
inline double limit(Point p,double x,double z,double eye,double slope){
    double far=50;
    for(auto b:yard){
        double l=0,h=far;
        auto clip=[&](double center,double half,double start,double speed){
            if(std::abs(speed)<1e-7)return std::abs(center-start)<=half;
            double a=(center-half-start)/speed,c=(center+half-start)/speed;
            l=std::max(l,std::min(a,c));h=std::min(h,std::max(a,c));return h>=l;
        };
        if(clip(b.x,b.w*.5,p.x,x)&&clip(b.z,b.d*.5,p.z,z)&&clip(b.h*.5,b.h*.5,eye,slope))
            far=l;
    }
    return far;
}
inline bool sees(Point p,Point q){
    double d=distance(p,q);
    return d<.01||limit(p,(q.x-p.x)/d,(q.z-p.z)/d,1.5,0)>d;
}
// Grid search only when an occluded bot needs a new waypoint.
inline Point route(Point p,Point q){
    constexpr int n=31;
    auto cell=[](Point v){
        return (std::clamp(int(std::round(v.z)),-15,15)+15)*31+
               std::clamp(int(std::round(v.x)),-15,15)+15;
    };
    auto at=[](int k){return Point{double(k%31-15),double(k/31-15)};};
    std::array<int,n*n> queue{},prev{};
    prev.fill(-1);
    int begin=cell(p),end=cell(q),best=begin,count=1;
    queue[0]=begin;prev[begin]=begin;
    for(int i=0;i<count;i++){
        int k=queue[i];
        if(distance(at(k),q)<distance(at(best),q))best=k;
        if(k==end)break;
        for(int j:{k+1,k-1,k+n,k-n}){
            if(j<0||j>=n*n||prev[j]>=0||distance(at(j),at(k))>1.1||!clear(at(j)))continue;
            prev[j]=k;queue[count++]=j;
        }
    }
    while(best!=begin&&prev[best]!=begin)best=prev[best];
    return at(best);
}
struct Input {
    int keys=0,weapon=0;
    double yaw=0,pitch=0;
    bool parse(const std::string& line){
        std::istringstream in(line);
        return (in>>keys>>yaw>>pitch>>weapon)&&keys>=0&&keys<256&&
            std::abs(yaw)<=7&&std::abs(pitch)<=1.52&&(weapon==0||weapon==1);
    }
};
struct Pilot {
    bool human=false;
    Point pos,goal;
    std::array<double,3> impact{};
    Input input;
    int hp=100,score=0,deaths=0,shots=0,hits=0,killer=-1,target=-1;
    int ammo[2]={30,10};
    double up=0,vy=0,cool=0,reload=0,respawn=0,safe=0,think=0,seen=0,idle=0;
};
struct Match {
    std::array<Pilot,6> players;
    std::mt19937 random{std::random_device{}()};
    double left=180,end=0,clock=0;
    int difficulty=1,lastKiller=-1,lastVictim=-1,events=0,round=1;
    explicit Match(int level=1):difficulty(level){
        for(int i=0;i<6;i++)spawn(i,true);
    }
    void spawn(int i,bool initial=false){
        auto& p=players[i];
        Point pos=starts[i];
        if(!initial){
            double best=-1;
            for(auto s:starts){
                double nearest=50;
                for(auto& other:players)if(&other!=&p&&other.hp>0)nearest=std::min(nearest,distance(s,other.pos));
                if(nearest>best){best=nearest;pos=s;}
            }
        }
        Pilot fresh;
        fresh.pos=pos;fresh.human=p.human;fresh.score=p.score;fresh.deaths=p.deaths;
        fresh.input.yaw=std::atan2(-pos.x,pos.z);
        fresh.safe=1.7;fresh.hits=p.hits;fresh.shots=p.shots;
        p=fresh;
    }
    void bot(int i,double dt){
        auto& p=players[i];auto& u=p.input;
        p.think-=dt;
        if(p.think<=0){
            p.think=.19;
            double best=1e6;int next=-1;
            for(int j=0;j<6;j++){
                auto& o=players[j];if(j==i||o.hp<=0)continue;
                double cost=distance(p.pos,o.pos)+(sees(p.pos,o.pos)?0:50)+(o.safe>0?20:0);
                if(cost<best){best=cost;next=j;}
            }
            if(next!=p.target)p.seen=0;
            p.target=next;
            if(next>=0)p.goal=route(p.pos,players[next].pos);
        }
        u.keys=0;
        if(p.target<0)return;
        auto& other=players[p.target];
        if(other.hp<=0)return;
        const bool visible=sees(p.pos,other.pos);
        Point t=visible?other.pos:p.goal;
        double d=distance(p.pos,t);
        double yaw=std::atan2(t.x-p.pos.x,p.pos.z-t.z);
        if(!visible){
            p.seen=0;u.yaw=yaw;u.pitch=0;
            if(d>.1)u.keys=1;
            return;
        }
        p.seen+=dt;
        u.yaw+=std::clamp(std::remainder(yaw-u.yaw,2*pi),-dt*5,dt*5);
        u.pitch=std::atan2(other.up-.38,std::max(1.,d));
        if(d>10)u.keys=1;
        else if(d<3)u.keys=2;
        if(d<14)u.keys|=std::sin(clock*2+i)>0?4:8;
        if(p.seen>.85-.24*difficulty&&p.safe<1.1)u.keys|=16;
    }
    void fire(int i){
        auto& p=players[i];auto u=p.input;
        if(p.cool>0||p.reload>0||p.ammo[u.weapon]<=0)return;
        p.ammo[u.weapon]--;p.shots++;p.safe=0;
        p.cool=p.human?(u.weapon?.48:.105):(.48-difficulty*.115);
        auto noise=[&](){return (std::generate_canonical<double,16>(random)-.5)*2;};
        double spread=p.human?((u.keys&128)?.001:(u.weapon?.005:.012)):(.15-.052*difficulty);
        double yaw=u.yaw+noise()*spread,slope=std::tan(u.pitch+noise()*spread);
        double x=std::sin(yaw),z=-std::cos(yaw),eye=1.58+p.up;
        double reach=limit(p.pos,x,z,eye,slope);int target=-1;bool head=false;
        for(int j=0;j<6;j++){
            auto& o=players[j];if(j==i||o.hp<=0||o.safe>0)continue;
            double a=o.pos.x-p.pos.x,b=o.pos.z-p.pos.z,t=a*x+b*z;
            if(t<=0||t>=reach)continue;
            double y=eye+t*slope-o.up;
            if(y<0||y>1.93||std::abs(a*z-b*x)>(y>1.5?.265:.405))continue;
            reach=t;target=j;head=y>1.5;
        }
        // Authoritative end point for short-lived client tracers and sparks.
        if(slope<-.001)reach=std::min(reach,-eye/slope);
        p.impact={p.pos.x+x*reach,eye+slope*reach,p.pos.z+z*reach};
        if(target<0)return;
        auto& o=players[target];p.hits++;
        int damage=p.human?(u.weapon?68:27):(12+4*difficulty);
        o.hp=std::max(0,o.hp-damage*(head?2:1));
        if(!o.hp){
            o.respawn=2.4;o.killer=i;o.deaths++;p.score++;
            lastKiller=i;lastVictim=target;events++;
            if(p.score>=15)end=7;
        }
    }
    void step(double dt){
        if(end>0){
            if((end-=dt)<=0){
                for(int i=0;i<6;i++){
                    auto& p=players[i];p.score=p.deaths=p.hits=p.shots=0;spawn(i,true);
                }
                end=0;left=180;lastKiller=lastVictim=-1;round++;
            }
            return;
        }
        clock+=dt;
        if((left-=dt)<=0){left=0;end=7;return;}
        for(int i=0;i<6;i++){
            auto& p=players[i];
            if(p.hp<=0){if((p.respawn-=dt)<=0)spawn(i);continue;}
            p.cool=std::max(0.,p.cool-dt);p.safe=std::max(0.,p.safe-dt);
            if(!p.human)bot(i,dt);
            if(p.human&&(p.idle+=dt)>.35)p.input.keys=0;
            auto u=p.input;
            if(p.reload>0&&(p.reload-=dt)<=0){p.ammo[u.weapon]=u.weapon?10:30;p.reload=0;}
            if(p.reload<=0&&(p.ammo[u.weapon]==0||((u.keys&32)&&p.ammo[u.weapon]<(u.weapon?10:30))))
                p.reload=u.weapon?1.8:1.45;
            if(p.up<=0&&(u.keys&64))p.vy=5.1;
            p.vy-=14*dt;p.up=std::max(0.,p.up+dt*p.vy);
            if(!p.up)p.vy=0;
            double f=bool(u.keys&1)-bool(u.keys&2),r=bool(u.keys&8)-bool(u.keys&4);
            double speed=(p.human?((u.keys&128)?2.65:5.6):3.2)*dt/std::max(1.,std::hypot(f,r));
            double sn=std::sin(u.yaw),cs=std::cos(u.yaw);
            move(p.pos,(f*sn+r*cs)*speed,(-f*cs+r*sn)*speed);
            if(u.keys&16)fire(i);
        }
    }
    void control(int i,Input u){
        auto& p=players[i];
        if(u.weapon!=p.input.weapon){p.reload=0;p.cool=std::max(.23,p.cool);}
        p.input=u;p.idle=0;
        if((u.keys&16)&&!end&&p.hp>0)fire(i);
    }
    std::string state(int id,bool initial) const {
        std::ostringstream s;s<<std::fixed<<std::setprecision(3);
        s<<"{\"id\":"<<id<<",\"left\":"<<left<<",\"end\":"<<end<<",\"round\":"<<round
         <<",\"level\":"<<difficulty<<",\"event\":["<<events<<','<<lastKiller<<','<<lastVictim<<']';
        if(initial){
            s<<",\"map\":[";
            bool first=true;
            for(auto b:yard){
                if(!first)s<<',';
                first=false;
                s<<'['<<b.x<<','<<b.z<<','<<b.w<<','<<b.d<<','<<b.h<<','<<b.style<<']';
            }
            s<<']';
        }
        s<<",\"players\":[";
        for(int i=0;i<6;i++){
            const auto& p=players[i];
            if(i)s<<',';
            s<<'['<<p.pos.x<<','<<p.pos.z<<','<<p.up<<','<<p.input.yaw<<','<<p.hp<<','
             <<p.score<<','<<p.deaths<<','<<p.human<<','<<p.shots<<','<<p.hits<<','<<p.safe<<','
             <<p.ammo[p.input.weapon]<<','<<p.reload<<','<<p.respawn<<','<<p.input.weapon<<','<<p.input.pitch
             <<','<<p.impact[0]<<','<<p.impact[1]<<','<<p.impact[2]<<']';
        }
        s<<"]}";return s.str();
    }
};
using Clock=std::chrono::steady_clock;
struct Room {
    explicit Room(int difficulty):game(difficulty){}
    Match game;
    Clock::time_point last=Clock::now();
    std::mutex lock;
    void advance(){
        const auto now=Clock::now();
        double dt=std::chrono::duration<double>(now-last).count();
        if(dt<.008)return;
        last=now;
        for(dt=std::min(dt,.3);dt>0;dt-=.025)game.step(std::min(dt,.025));
    }
};

class Connection {
    inline static std::mutex lobby;
    inline static std::map<std::string,std::weak_ptr<Room>> rooms;
    std::shared_ptr<Room> room;
    int id=-1,packets=0;
    Clock::time_point start=Clock::now();
public:
    ~Connection(){
        if(id>=0){
            std::lock_guard<std::mutex> guard(room->lock);
            auto& p=room->game.players[id];p.human=false;p.input={};p.reload=0;p.target=-1;
        }
    }
    std::string receive(const std::string& msg){
        if(msg.size()>128)return {};
        if(id<0){
            std::istringstream line(msg);
            std::string code,kind;int level;
            if(!(line>>code>>level>>kind)||level<0||level>2||code.size()!=6||
               code.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")!=std::string::npos)return {};
            std::lock_guard<std::mutex> access(lobby);
            for(auto it=rooms.begin();it!=rooms.end();)
                if(it->second.expired())it=rooms.erase(it);else ++it;
            if(kind=="solo")code="#"+code;
            else if(kind=="quick")code="PORT07";
            else if(kind!="join"&&kind!="create")return {};
            if(kind=="join"&&!rooms.count(code))return "{\"error\":\"missing\"}";
            if((kind=="create"||kind=="solo")&&(rooms.count(code)||code=="PORT07"))
                return "{\"error\":\"busy\"}";
            if(!rooms.count(code)&&rooms.size()>=24)return "{\"error\":\"busy\"}";
            room=rooms[code].lock();
            if(!room){room=std::make_shared<Room>(level);rooms[code]=room;}
            std::lock_guard<std::mutex> guard(room->lock);
            auto& game=room->game;
            for(int i=0;i<6;i++)if(!game.players[i].human){
                id=i;game.players[i]=Pilot{};game.players[i].human=true;game.spawn(i,true);
                return game.state(i,true);
            }
            return "{\"error\":\"full\"}";
        }
        if(Clock::now()-start>=std::chrono::seconds(1)){packets=0;start=Clock::now();}
        if(++packets>65)return {};
        Input u;if(!u.parse(msg))return {};
        std::lock_guard<std::mutex> guard(room->lock);
        room->advance();room->game.control(id,u);
        return room->game.state(id,false);
    }
};
} // namespace dchat::arena
