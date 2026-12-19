import * as T from './engine.js';
import {yard,sentinel,weapon} from './models.js';

const $=id=>document.getElementById(id);
const canvas=$('world'),screen=$('screen'),status=$('status');
const layout=JSON.parse($('layout').content.textContent);
const coarse=matchMedia('(pointer:coarse)').matches;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const names=['雨燕','砂砾','北风','白鲨','远岬','铁杉'];
const name=(p,i)=>p[7]?'玩家 '+(i+1):'BOT · '+names[i];
const scene=new T.Scene(),camera=new T.PerspectiveCamera(72,1,.055,150);
const hands=new T.Scene(),view=new T.PerspectiveCamera(62,1,.012,4);
const models=[],guns=[],traces=[];
function tracer(player,own){
  const [x,z,h,yaw]=player;
  const end=new T.Vector3(player[16],player[17],player[18]);
  const offset=own?.2:.045,front=own?.94:1.1;
  const start=new T.Vector3(x+Math.sin(yaw)*front+Math.cos(yaw)*offset,
    h+(own?1.36:1.29)+Math.sin(player[15])*front,z-Math.cos(yaw)*front+Math.sin(yaw)*offset);
  const geometry=new T.BufferGeometry().setFromPoints([start,end]);
  const line=new T.Line(geometry,new T.LineBasicMaterial({color:own?0xfff1ae:0xffae4b,transparent:true}));
  const spark=new T.Mesh(new T.OctahedronGeometry(.072),new T.MeshBasicMaterial({color:0xffcc5b}));
  spark.position.copy(end);
  scene.add(line,spark);traces.push({line,spark,life:.105});
}
function fadeTraces(dt){
  for(let i=traces.length-1;i>=0;i--){
    const effect=traces[i];effect.life-=dt;
    effect.line.material.opacity=Math.max(0,effect.life*7);
    effect.spark.scale.setScalar(Math.max(0,effect.life*11));
    if(effect.life<=0){
      for(const obj of [effect.line,effect.spark]){
        scene.remove(obj);obj.material.dispose();obj.geometry.dispose();
      }
      traces.splice(i,1);
    }
  }
}
let socket=null,state=null,code='',practice=false,yaw=0,pitch=0,sensitivity=1,selected=0;
let firing=false,ads=false,pulse=0,unlockedDrag=false,showBoard=false,connecting=false;
let inspect=0,recoil=0,hit=0,damage=0,feedTime=0,foot=0,zoom=0,prev=0,quality=1;
let renderer,sun,ready=false,stamp=0,lastScore='';
let eye=new T.Vector3(),keys=new Set(),drag=null,stick=0;
const active=()=>!!state&&screen.hidden;
const me=()=>state.players[state.id];
// Short noise transients for pulse fire and impacts. Only start after a user gesture.
let audio,noise,muted=false;
function enableAudio(){
  if(muted||!window.AudioContext)return;
  try{
    if(!audio){
      audio=new AudioContext();
      noise=audio.createBuffer(1,Math.round(audio.sampleRate*.25),audio.sampleRate);
      const samples=noise.getChannelData(0);
      for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
    }
    audio.resume().catch(()=>{});
  }catch{muted=true}
}
function effect(volume,filter,duration,pan=0){
  if(muted||!audio||audio.state!=='running'||!active())return;
  const source=audio.createBufferSource(),tone=audio.createBiquadFilter();
  const gain=audio.createGain(),stereo=audio.createStereoPanner(),t=audio.currentTime;
  source.buffer=noise;stereo.pan.value=pan;
  tone.type='bandpass';tone.frequency.setValueAtTime(filter,t);
  tone.frequency.exponentialRampToValueAtTime(filter*.22,t+duration);
  gain.gain.setValueAtTime(volume,t);gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
  source.connect(tone).connect(gain).connect(stereo).connect(audio.destination);
  source.start();source.stop(t+duration);
}
$('sound').onclick=()=>{
  muted=!muted;
  if(!muted)enableAudio();
  $('sound').textContent=muted?'音效 · 关':'音效 · 开';
};
function settings(){
  try{localStorage.setItem('breakwater.v1',JSON.stringify({sensitivity,quality}))}catch{}
}
function resize(){
  if(!renderer)return;
  const w=innerWidth,h=innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio,[.78,1.25,1.8][quality],Math.sqrt(2400000/(w*h))));
  renderer.setSize(w,h,false);
  renderer.shadowMap.enabled=quality>0;
  if(sun)sun.castShadow=quality>0;
  camera.aspect=view.aspect=w/h;
  camera.updateProjectionMatrix();view.updateProjectionMatrix();
  $('quality').textContent='画质 · '+['流畅','标准','高清'][quality];
}
function poseMenu(){
  const spots=[[1.87,6.92],[-1.8,4],[3.6,1.7],[-10,12],[12,8],[11,10]];
  models.forEach((m,i)=>{
    m.detail(i!==0);
    m.body.visible=true;m.flash.visible=false;
    m.shade.position.y=.012;m.shade.visible=true;m.shade.scale.setScalar(1);
    m.body.position.set(spots[i][0],0,spots[i][1]);
    m.body.rotation.y=Math.PI-.18;m.top.rotation.x=0;
    m.legs[0].rotation.x=m.legs[1].rotation.x=0;
  });
  camera.fov=66;camera.updateProjectionMatrix();
}
function init(){
  try {
    const opt=JSON.parse(localStorage.getItem('breakwater.v1')||'{}');
    if([0,1,2].includes(opt.quality))quality=opt.quality;
    if(opt.sensitivity>=.15&&opt.sensitivity<=3)sensitivity=Number(opt.sensitivity);
  } catch {}
  $('sens').value=sensitivity;$('value').value=sensitivity.toFixed(2)+'×';
  renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
  renderer.autoClear=false;renderer.shadowMap.type=T.PCFSoftShadowMap;
  sun=yard(scene,layout.map);resize();
  for(let i=0;i<6;i++){
    const model=sentinel();scene.add(model.body);models.push(model);
  }
  poseMenu();
  hands.add(new T.HemisphereLight(0xf5f8ff,0xbdaca2,1.85));
  const light=new T.DirectionalLight(0xffeed3,2.15);
  light.position.set(-3,4,-1);hands.add(light);
  const rim=new T.DirectionalLight(0xbde4ff,2.05);
  rim.position.set(3,1,-4);hands.add(rim);
  for(const kind of [false,true]){
    const gun=weapon(kind);guns.push(gun);hands.add(gun.root);
  }
  const invitation=location.hash.slice(1).toUpperCase();
  if(/^[A-Z0-9]{6}$/.test(invitation))$('code').value=invitation;
  status.textContent=coarse?'建议横屏，右侧滑动转向。':'';
  if(coarse)$('controls').textContent='左侧移动，右侧滑动转向，按住开火可连续射击。';
  ready=true;busy(false);requestAnimationFrame(draw);
}
function busy(value){
  connecting=value;
  for(const b of document.querySelectorAll('#setup button,#start'))b.disabled=value||!ready;
}
function randomCode(){
  return Array.from(crypto.getRandomValues(new Uint8Array(6)),n=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n%32]).join('');
}
function resetInput(){
  keys.clear();ads=firing=showBoard=false;stick=pulse=0;drag=null;
}
function toggleMenu(open){
  resetInput();
  screen.hidden=!open;$('hud').hidden=open;
  $('setup').hidden=!!state;$('playing').hidden=!state;$('copy').hidden=practice;
  $('start').textContent=state?'继续对战　 →':'人机练习　 →';
  if(open){
    if(document.pointerLockElement)document.exitPointerLock();
    $('board').hidden=true;
    status.textContent=state?(practice?'人机练习':'房间 '+code)+' · 菜单打开时对局仍在继续':'';
  }else{
    canvas.focus();
    if(!coarse&&document.pointerLockElement!==canvas){
      unlockedDrag=true;
      try{canvas.requestPointerLock?.()?.catch(()=>{});}catch{}
    }
  }
}
function leave(reason=''){
  const old=socket;socket=null;state=null;
  old?.close();busy(false);toggleMenu(true);status.textContent=reason;
  poseMenu();fadeTraces(1);
  $('feed').textContent='';$('note').textContent='';lastScore='';
}
function connect(room,kind='join'){
  const solo=kind==='solo';
  if(!ready||connecting||socket)return;
  if(!/^[A-Z0-9]{6}$/.test(room)){status.textContent='请输入 6 位字母或数字房间码';return}
  enableAudio();
  code=room;practice=solo;busy(true);status.textContent='正在加入 '+room+'…';
  const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/arena/ws');
  socket=ws;
  const timeout=setTimeout(()=>{if(ws===socket&&!state)leave('连接超时，请重试')},8500);
  ws.onopen=()=>ws.send(room+' '+$('level').selectedIndex+' '+kind);
  ws.onclose=()=>{clearTimeout(timeout);if(socket===ws)leave('连接已断开，可用房间码 '+room+' 重新加入')};
  ws.onmessage=e=>{
    if(socket!==ws)return;
    const data=JSON.parse(e.data);
    if(data.error){
      leave(({full:'房间已满，请换个房间',missing:'房间不存在或已结束',busy:'对局繁忙，请稍后重试'})[data.error]);
      return;
    }
    if(!state){
      clearTimeout(timeout);busy(false);$('code').value=room;
      history.replaceState(null,'',practice?location.pathname:'#'+room);
      state=data;spawn();toggleMenu(false);
      for(let i=0;i<6;i++){
        models[i].body.position.set(data.players[i][0],0,data.players[i][1]);
        models[i].body.visible=i!==data.id;
        models[i].flash.visible=false;
      }
    }else{
      const previous=state,old=me();state=data;
      const p=me();
      if((!old[4]&&p[4])||previous.round!==data.round)spawn();
      if(p[8]>old[8]){recoil=1;pitch=Math.min(pitch+(selected?.019:.006),1.48)}
      if(p[9]>old[9]){hit=1;effect(.14,5400,.075)}
      if(p[4]<old[4])damage=1;
      if(previous.event[0]!==data.event[0]){
        const [,a,b]=data.event;
        $('feed').textContent=name(data.players[a],a)+'　›　'+name(data.players[b],b);
        feedTime=2.6;
      }
      for(let i=0;i<6;i++){
        if(data.players[i][8]>previous.players[i][8]){
          models[i].flashTime=.085;
          tracer(data.players[i],i===state.id);
          const o=data.players[i],dx=o[0]-p[0],dz=o[1]-p[1],dist=Math.hypot(dx,dz);
          if(i===state.id)effect(.47,o[14]?740:1260,.22);
          else effect(.16/(1+dist*.17),850,.16,clamp((dx*Math.cos(yaw)+dz*Math.sin(yaw))/Math.max(1,dist),-1,1));
        }
      }
    }
    stamp=performance.now();hud();
  };
}
function spawn(){
  const p=me();yaw=p[3];pitch=0;selected=0;eye.set(p[0],p[2]+1.58,p[1]);
  resetInput();inspect=recoil=hit=damage=0;
}
function send(){
  if(!state||socket?.readyState!==1||socket.bufferedAmount>4096)return;
  let mask=0;
  if(active()){
    mask=stick|pulse|(firing?16:0)|(ads?128:0);
    for(const [key,bit] of [['KeyW',1],['KeyS',2],['KeyA',4],['KeyD',8],['Space',64]])
      if(keys.has(key))mask|=bit;
  }
  socket.send([mask,yaw.toFixed(5),pitch.toFixed(5),selected].join(' '));
  pulse=0;
}
setInterval(()=>{
  if(state&&performance.now()-stamp>9000)leave('对局超时，请重新加入');
  else send();
},40);
function hud(){
  const p=me(),all=state.players;
  const order=all.map((_,i)=>i).sort((a,b)=>all[b][5]-all[a][5]||all[a][6]-all[b][6]);
  const seconds=Math.ceil(state.left);
  const humans=all.filter(o=>o[7]).length;
  const text=(id,value)=>{if($(id).textContent!==value)$(id).textContent=value};
  text('clock',Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'));
  text('room',(practice&&humans===1?'练习':code)+' · '+humans+'人');
  text('rank','#'+(order.indexOf(state.id)+1)+'　'+p[5]+'/15');
  text('vitals','✚ '+p[4]+(p[10]>0?'　保护':''));
  text('ammo',(p[14]?'长弓':'海隼')+'　'+p[11]+' / '+(p[14]?10:30));
  text('note',state.end?'':!p[4]?'重新部署　'+p[13].toFixed(1)+' s':
    p[12]>0?'装填中　'+p[12].toFixed(1)+' s':
    unlockedDrag&&!coarse?'单击画面锁定鼠标，或按住中键拖动转向':'');
  $('board').hidden=!active()||(!state.end&&!showBoard);
  if(!$('board').hidden){
    const rows=order.map(i=>[i,name(all[i],i),all[i][5],all[i][6]]);
    const signature=JSON.stringify(rows);
    if(signature!==lastScore){
      lastScore=signature;
      $('scores').replaceChildren(...rows.map(([i,n,k,d])=>{
        const row=document.createElement('div'),number=document.createElement('b');
        if(i===state.id)row.className='me';
        number.textContent=k+' / '+d;row.append(n+(i===state.id?'（你）':''),number);
        return row;
      }));
    }
    text('round',state.end?'本局结束 · '+Math.ceil(state.end)+' 秒后再战':'战绩　 /　 击破与阵亡');
  }
}
function look(dx,dy){
  const gain=.00225*sensitivity*(ads?.52:1)*(coarse?1.9:1);
  yaw=(yaw+dx*gain)%(Math.PI*2);
  pitch=clamp(pitch-dy*gain,-1.48,1.48);
}
document.onpointerlockchange=()=>{
  if(document.pointerLockElement===canvas&&state){unlockedDrag=false;hud()}
  else if(active()&&!unlockedDrag)toggleMenu(true);
};
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
  if(!active())return;
  if(e.pointerType==='touch'||e.button===1){
    canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY];return;
  }
  if(unlockedDrag&&canvas.requestPointerLock){
    try{canvas.requestPointerLock()?.catch(()=>{})}catch{}
  }
  if(e.button===0){firing=true;pulse|=16}
  if(e.button===2)ads=true;
};
document.onmousemove=e=>{if(active()&&document.pointerLockElement===canvas)look(e.movementX,e.movementY)};
canvas.onpointermove=e=>{
  if(active()&&drag&&!document.pointerLockElement){
    look(e.clientX-drag[0],e.clientY-drag[1]);drag=[e.clientX,e.clientY];
  }
};
canvas.onpointercancel=canvas.onpointerup=e=>{
  if(e.button===0)firing=false;
  if(e.button===2)ads=false;
  drag=null;
};
window.onkeydown=e=>{
  if(!active())return;
  if(e.code==='Tab'||e.code==='Space')e.preventDefault();
  keys.add(e.code);
  if(e.repeat)return;
  if(e.code==='Tab')showBoard=true;
  if(e.code==='Escape'||e.code==='KeyP')toggleMenu(true);
  if(e.code==='KeyR')pulse|=32;
  if(e.code==='Space')pulse|=64;
  if(e.code==='Digit1'||e.code==='Digit2')selected=e.code==='Digit1'?0:1;
};
window.onkeyup=e=>{keys.delete(e.code);if(e.code==='Tab')showBoard=false};
window.onblur=()=>{if(active())toggleMenu(true)};
window.onresize=resize;
const pad=$('pad');
pad.onpointerdown=e=>{pad.setPointerCapture(e.pointerId);pad.onpointermove(e)};
pad.onpointermove=e=>{
  if(!pad.hasPointerCapture(e.pointerId))return;
  const r=pad.getBoundingClientRect(),x=e.clientX-r.left-59,y=e.clientY-r.top-59;
  stick=(x<-16?4:x>16?8:0)|(y<-16?1:y>16?2:0);
};
pad.onlostpointercapture=()=>stick=0;
$('fire').onpointerdown=e=>{$('fire').setPointerCapture(e.pointerId);firing=true;pulse|=16};
$('fire').onlostpointercapture=()=>firing=false;
$('jump').onclick=()=>pulse|=64;$('reload').onclick=()=>pulse|=32;$('swap').onclick=()=>selected=1-selected;
$('quality').onclick=()=>{quality=(quality+1)%3;resize();settings()};
$('sens').oninput=e=>{sensitivity=+e.target.value;$('value').value=sensitivity.toFixed(2)+'×';settings()};
$('code').oninput=e=>e.target.value=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,'');
$('join').onclick=()=>connect($('code').value);
$('create').onclick=()=>connect(randomCode(),'create');
$('quick').onclick=()=>connect('PORT07','quick');
$('start').onclick=()=>state?toggleMenu(false):connect(randomCode(),'solo');
$('menu').onclick=()=>toggleMenu(true);
$('leave').onclick=()=>leave();
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText(location.origin+'/arena#'+code);status.textContent='已复制，好友打开链接后点击「加入房间」'}
  catch{status.textContent='房间码 '+code+'，请复制浏览器地址栏链接'}
};

function draw(now){
  requestAnimationFrame(draw);
  const dt=clamp((now-prev)/1000,0,.1),t=now/1000;prev=now;
  if(!state){
    camera.position.set(1.76+Math.sin(t*.2)*.14,1.05,8.79);
    camera.lookAt(.35,1.17,5.6);
    models[0].body.rotation.y=Math.PI-.67+Math.sin(t)*.07;
    models[0].top.position.y=1.03+Math.sin(t*2)*.014;
  }else{
    fadeTraces(dt);
    const p=me(),ease=1-Math.exp(-dt*27);
    zoom+=((ads&&!p[12]&&p[4]?1:0)-zoom)*(1-Math.exp(-dt*16));
    const examining=active()&&keys.has('KeyF')&&!firing&&!ads&&!p[12]&&p[4]&&!recoil&&!state.end;
    inspect+=((examining?1:0)-inspect)*(1-Math.exp(-dt*(examining?9:28)));
    const fov=72-zoom*(p[14]?42:21);
    if(Math.abs(camera.fov-fov)>.05){camera.fov=fov;camera.updateProjectionMatrix()}
    const dx=p[0]-eye.x,dz=p[1]-eye.z;
    foot+=Math.min(.8,Math.hypot(dx,dz)*ease*2);
    eye.lerp(new T.Vector3(p[0],1.58+p[2],p[1]),ease);
    camera.position.copy(eye);camera.position.y+=.018*Math.sin(foot)*(1-zoom);
    if(!p[4])camera.position.y=.58;
    camera.rotation.set(pitch,-yaw,0,'YXZ');
    for(let i=0;i<6;i++){
      const o=state.players[i],m=models[i],b=m.body;
      if(!o[4]||i===state.id){b.visible=false;continue}
      const goal=new T.Vector3(o[0],o[2],o[1]);
      const dist=b.position.distanceTo(goal);
      b.position.lerp(goal,!b.visible||dist>2?1:1-Math.exp(-dt*18));b.visible=true;
      const range=camera.position.distanceTo(b.position);
      m.detail(range>(zoom>.5?19:[4,8,13][quality]));
      m.shade.position.y=.012-b.position.y;
      m.shade.visible=range<15;
      m.shade.scale.setScalar(1+o[2]*.45);
      const turn=-o[3]-b.rotation.y;
      b.rotation.y+=Math.atan2(Math.sin(turn),Math.cos(turn))*ease;
      m.top.rotation.x=clamp(o[15],-.48,.48);
      const wave=Math.sin(t*11+i)*Math.min(.67,dist*2);
      m.legs[0].rotation.x=wave;m.legs[1].rotation.x=-wave;
      m.top.position.y=1.03+Math.abs(wave)*.035;
      m.flash.visible=m.flashTime>0;m.flashTime=(m.flashTime||0)-dt;
    }
    feedTime-=dt;if(feedTime<=0&&$('feed').textContent)$('feed').textContent='';
    recoil=Math.max(0,recoil-8*dt);hit=Math.max(0,hit-6*dt);damage=Math.max(0,damage-3.7*dt);
    $('aim').hidden=inspect>.25;
    $('aim').classList.toggle('hit',hit>0);$('hurt').style.opacity=damage;
    $('scope').hidden=!(p[14]&&zoom>.74&&p[4]);
    for(let i=0;i<2;i++){
      const g=guns[i];g.root.visible=p[14]===i&&(!i||zoom<.74);
      if(!g.root.visible)continue;
      const loading=Math.sin(p[12]*Math.PI/(i?1.8:1.45));
      const bob=Math.sin(foot)*.009*(1-zoom);
      g.root.position.set((Math.min(.25,view.aspect*.18)+bob)*(1-zoom),
        -.285+Math.abs(bob)-loading*.165+zoom*(i?-.09:.086),
        -.53+recoil*.046);
      g.root.rotation.set(.065-.052*zoom+recoil*.054-loading*.38,.159*(1-zoom),-.038*(1-zoom)+loading*.91);
      g.root.rotation.y+=inspect*(1.02+.11*Math.sin(t*1.9));
      g.root.rotation.z-=inspect*.14;
      g.root.rotation.x+=inspect*.11;
      g.root.position.y+=inspect*.257;
      g.root.position.z-=inspect*(.14+Math.max(0,1-view.aspect)*.58);
      g.glove.position.y=-loading*.148;g.glove.position.z=loading*.18;
      g.glove.position.x=-loading*.055;
      g.magazine.position.y=-.29*loading**4;
      g.magazine.rotation.x=loading*.19;
      g.flash.visible=recoil>.64;g.flash.material.rotation=t*33;
    }
  }
  renderer.clear();renderer.render(scene,camera);
  if(state&&me()[4]&&active()){renderer.clearDepth();renderer.render(hands,view)}
}
try{init()}catch(error){
  status.textContent='无法初始化 3D 场景，请开启浏览器硬件加速并刷新页面。';
  console.error(error);
}
