import * as T from './engine.js';
const PI=Math.PI, tau=PI*2, HALF=PI/2;
const ink=0x182534, midnight=0x263949,steel=0x536778,edge=0x92a2a4,foam=0xe4dfca,
      accent=0xfe621e,teal=0x147987,gold=0xf8bb48,glass=0x183744;
const solid=new T.MeshStandardMaterial({vertexColors:true,roughness:.73,metalness:.16});
const enamel=new T.MeshStandardMaterial({vertexColors:true,roughness:.43,metalness:.36});
const bright=new T.MeshBasicMaterial({vertexColors:true});
function group(parent,x=0,y=0,z=0){
  const o=new T.Group();o.position.set(x,y,z);parent.add(o);return o;
}
// Build geometry in local coordinates, then batch by finish rather than by part.
class Kit {
  parts=[];
  add(g,color,x,y,z,rx=0,ry=0,rz=0){
    if(g.index)g=g.toNonIndexed();
    g.deleteAttribute('uv');
    const tint=new T.Color(color),colors=new Float32Array(g.attributes.position.count*3);
    for(let i=0;i<colors.length;i+=3)tint.toArray(colors,i);
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    g.rotateX(rx);g.rotateY(ry);g.rotateZ(rz);g.translate(x,y,z);
    this.parts.push(g);
  }
  box(color,x,y,z,w,h,d,r=0,rx=0,ry=0,rz=0){
    this.add(r?new T.RoundedBoxGeometry(w,h,d,1,r):new T.BoxGeometry(w,h,d),color,x,y,z,rx,ry,rz);
  }
  tube(col,x,y,z,r,h,rx=0,rz=0,top=r,n=12){
    this.add(new T.CylinderGeometry(top,r,h,n),col,x,y,z,rx,0,rz);
  }
  beam(col,a,b,r){
    const u=new T.Vector3(...a),v=new T.Vector3(...b),dir=v.clone().sub(u);
    const shape=new T.CylinderGeometry(r,r,dir.length(),7);
    shape.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),dir.normalize()));
    this.add(shape,col,...u.lerp(v,.5).toArray());
  }
  build(parent,mat=solid,shadow=true){
    const geo=T.mergeGeometries(this.parts);
    const mesh=new T.Mesh(geo,mat);
    mesh.castShadow=mesh.receiveShadow=shadow;
    this.parts=[];parent.add(mesh);return mesh;
  }
}
function texture(size,fill){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  fill(canvas.getContext('2d'),size);
  const t=new T.CanvasTexture(canvas);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;return t;
}
let seed=41;
function rand(){seed=(seed*16807)%2147483647;return seed/2147483647}
// World-space grain keeps large walls and metal panels textured.
function weather(mesh){
  const geo=mesh.geometry,pos=geo.getAttribute('position'),normal=geo.getAttribute('normal');
  const uv=new Float32Array(pos.count*2);
  for(let i=0;i<pos.count;i++){
    uv[2*i]=(Math.abs(normal.getX(i))>.6?pos.getZ(i):pos.getX(i))*.52;
    uv[2*i+1]=(Math.abs(normal.getY(i))>.6?pos.getZ(i):pos.getY(i))*.52;
  }
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  const grain=texture(512,(c,s)=>{
    c.fillStyle='#fafafa';c.fillRect(0,0,s,s);
    for(let n=0;n<49000;n++){
      c.fillStyle=n%6?'#71685e16':'#5e545326';
      c.fillRect(rand()*s,rand()*s,rand()*2,rand()*3);
    }
    for(let n=0;n<360;n++){
      c.fillStyle='#695b5318';c.fillRect(rand()*s,rand()*s,.9,rand()*26);
    }
  });
  grain.wrapS=grain.wrapT=T.RepeatWrapping;
  mesh.material=solid.clone();mesh.material.map=grain;
}
function surface(scene){
  const tiles=texture(1024,(c,s)=>{
    c.fillStyle='#bdb9a8';c.fillRect(0,0,s,s);
    for(let i=0;i<140000;i++){
      c.fillStyle=i%2?'#53433315':'#fffdeb30';
      c.fillRect(rand()*s,rand()*s,rand()*3,rand()*4);
    }
    for(let a=0;a<s;a+=512)for(let b=0;b<s;b+=512){
      c.strokeStyle='#72695899';c.lineWidth=2;c.strokeRect(a,b,512,512);
      c.strokeStyle='#edead5';c.strokeRect(a+3,b+3,506,506);
      for(let i=0;i<4;i++){
        c.fillStyle='#666150';c.beginPath();c.arc(a+16+(i%2)*480,b+16+Math.floor(i/2)*480,3,0,tau);c.fill();
      }
    }
  });
  tiles.wrapS=tiles.wrapT=T.RepeatWrapping;tiles.repeat.set(6,6);
  const floor=new T.Mesh(new T.PlaneGeometry(32,32),new T.MeshStandardMaterial({map:tiles,roughness:.9}));
  floor.rotation.x=-HALF;floor.receiveShadow=true;scene.add(floor);
  const sky=new T.Mesh(new T.SphereGeometry(110,40,20),new T.MeshBasicMaterial({side:T.DoubleSide,fog:false,
    map:texture(512,(c,s)=>{
      const g=c.createLinearGradient(0,0,0,s);g.addColorStop(.12,'#2476b0');g.addColorStop(.39,'#73bce1');
      g.addColorStop(.505,'#fff4d3');g.addColorStop(1,'#d6f1ff');c.fillStyle=g;c.fillRect(0,0,s,s);
    })}));
  scene.add(sky);
  const water=new T.Mesh(new T.PlaneGeometry(150,150),new T.MeshBasicMaterial({color:0x47abc1}));
  water.rotation.x=-HALF;water.position.y=-1.7;scene.add(water);
}
function badge(scene,str,x,y,z,yaw,size=1.2,color='#ffefc8'){
  const panel=texture(256,(c,s)=>{
    c.fillStyle=color;c.font='900 171px Arial';c.textAlign='center';c.textBaseline='middle';c.fillText(str,128,136,240);
    c.fillRect(15,224,225,7);
  });
  const m=new T.Mesh(new T.PlaneGeometry(size,size),new T.MeshBasicMaterial({map:panel,transparent:true,depthWrite:false}));
  m.position.set(x,y,z);m.rotation.y=yaw;scene.add(m);
}
function freight(k,x,z,w,d,h,color){
  k.box(color,x,h/2,z,w-.09,h-.12,d-.09);
  for(const s of [-1,1]){
    for(const v of [0,h-.1])k.box(midnight,x,v+.05,z+s*(d/2-.06),w,.12,.12);
    for(let a=-w/2+.22;a<w/2-.1;a+=.26)
      k.box(color,x+a,h/2,z+s*(d/2-.045),.11,h-.2,.09);
    for(const j of [-1,1]){
      k.box(midnight,x+s*(w/2-.07),h/2,z+j*(d/2-.07),.14,h,.14);
      k.box(steel,x+s*(w/2-.045),h/2,z+j*d*.225,.1,h-.16,d*.42);
      k.tube(edge,x+s*w/2,h/2,z+j*d*.15,.027,h-.34);
      k.box(gold,x+s*(w/2-.18),h-.22,z+j*d*.5,.2,.13,.03);
    }
  }
}
function crate(k,x,z,w,d,h){
  k.box(0x936047,x,h/2,z,w-.1,h,d-.1);
  for(const s of [-1,1]){
    for(let i=0;i<6;i++){
      k.box(i%2?0xbe875e:0xc69367,x,(i+.5)*h/6,z+s*(d/2-.05),w-.16,h/6-.02,.07);
      k.box(0xb37852,x+s*(w/2-.05),(i+.5)*h/6,z,.07,h/6-.02,d-.16);
    }
    for(const j of [-1,1]){
      k.box(midnight,x+s*(w/2-.065),h/2,z+j*(d/2-.065),.13,h,.13);
      k.box(0x604839,x+j*w*.32,h/2,z+s*(d/2-.03),.085,h,.06);
    }
    k.box(0xdfb98b,x,h/2,z+s*d/2,Math.hypot(h-.26,w-.26),.16,.06,0,0,0,s*Math.atan2(h-.26,w-.26));
  }
  for(const v of [.075,h-.075])k.box(midnight,x,v,z,w,.15,d);
}
function depot(scene,k,x,z,w,d,h,small){
  const wall=small?0xba6748:0xe4d5b6;
  k.box(wall,x,h/2,z,w,h,d);
  k.box(teal,x,.53,z,w+.035,1.06,d+.035);
  k.box(midnight,x,.11,z,w+.065,.22,d+.065);
  k.box(foam,x,h-.15,z,w+.28,.2,d+.28);
  k.box(steel,x,h+.04,z,w+.12,.18,d+.12);
  k.box(midnight,x,h+.46,z,2.8,.8,1.7);
  for(let i=-3;i<=3;i++)k.box(edge,x,h+.44+i*.095,z,2.92,.044,1.79);
  for(const s of [-1,1]){
    const f=z+s*(d/2+.03);
    k.box(steel,x,1.29,f,2.5,2.51,.07);
    for(let i=0;i<13;i++)k.box(0x41647a,x,.17+i*.18,f+s*.04,2.36,.14,.06);
    k.box(midnight,x,2.64,f,2.84,.19,.44);
    k.box(foam,x,2.71,f,2.48,.09,.48);
    k.tube(steel,x+w*.43,h*.48,f,.067,h*.96);
    const side=x+s*(w/2+.02);
    if(!small){
      for(const j of [-1,0,1]){
        k.box(ink,side,3.99,z+j*1.61,.12,1.63,1.26);
        k.box(glass,side+s*.03,4,z+j*1.61,.13,1.47,1.1);
        k.box(foam,side,3.14,z+j*1.61,.47,.14,1.45);
        k.box(steel,side+s*.1,4,z+j*1.61,.06,.05,1.14);
        k.box(steel,side+s*.1,4,z+j*1.61,.06,1.45,.055);
      }
      k.box(teal,x,3.25,f,w-.4,.12,.82,0,s*.14);
      k.box(0x9d5136,x,4.04,f,2.1,1.29,.08);
      badge(scene,'07',x,4.04,f+s*.05,s===1?0:PI,1.38);
    }
    badge(scene,small?'B':'A',side+s*.06,1.97,z,s*HALF,1.42,small?'#f9e3b8':'#126677');
    for(let i=-1;i<=1;i++)k.box(gold,side+s*.04,.8,z+1.37+i*.24,.036,.33,.13,0,.38);
  }
  k.tube(steel,x+1.4,h+1.12,z-.6,.04,2.25);
  k.tube(accent,x+1.4,h+2.24,z-.6,.08,.16);
}
function backdrop(k){
  for(let i=0;i<32;i++){
    const a=tau*i/32;
    k.add(new T.ConeGeometry(7+rand()*7,8+rand()*22,7),i%2?0x89a6ac:0x788f9a,Math.cos(a)*64,-1,Math.sin(a)*64,0,a);
  }
  for(let i=0;i<32;i++){
    const u=rand()*55-27,v=i%2?24+rand()*8:-24-rand()*8,h=rand()*10+3;
    k.box(i%3?0xe8d4b5:0xe7ad86,u,h/2-1,v,5,h,5);
    k.box(foam,u,h-1,v,5.35,.27,5.35);
    for(const j of [-1,0,1])k.box(glass,u+j*1.3,h-2.2,v-Math.sign(v)*2.52,.85,1.35,.12);
  }
  for(const x of [-25,25]){
    const z=x>0?-8:10;
    for(let i=0;i<6;i++){
      for(let j of [-1,1]){
        k.box(0xdd6638,x+j*.72,5,z,.2,13,.23);
        k.beam(0xcd5d2e,[x+j*.72,i*2,z],[x-j*.72,i*2+2,z],.09);
      }
    }
    k.box(accent,x,12,z,1.8,.42,23);k.box(steel,x,11.6,z+8,2,1.45,3);
    k.box(gold,x,13,z,1.72,1.6,2.14);
    k.beam(ink,[x,12,z-10],[x,4,z-10],.045);
    k.beam(steel,[x,12,z-10],[x,16,z],.1);k.beam(steel,[x,16,z],[x,12,z+10],.1);
  }
  for(const [x,z,h] of [[-19,4,8],[-17,-11,6],[17,12,9],[20,-4,7],[9,19,7],[-11,-18,9]]){
    k.tube(0x75513d,x,h/2-1,z,.35,h+2,0,0,.17);
    for(let j=0;j<14;j++){
      const a=j*2.41,dx=Math.cos(a),dz=Math.sin(a),rise=rand()*2;
      for(let n=0;n<6;n++){
        const t=(n+.5)/6;
        k.box(n%3?0x41744c:0x698a44,x+dx*t*3,h+rise*t-2*t*t,z+dz*t*3,.74*(1-t*.88),.13,.62,0,
          Math.atan((4*t-rise)/3),HALF-a);
      }
    }
  }
}
export function yard(scene,blocks){
  surface(scene);scene.fog=new T.Fog(0xece7d1,21,83);
  const k=new Kit();
  backdrop(k);k.build(scene,solid,false);
  for(const s of [-1,1]){
    for(const j of [0,1]){
      const h=j?3:1.34;
      k.box(0xd6cbbb,j?0:s*16.15,h/2,j?s*16.15:0,j?32.5:.32,h,j?.32:32.5);
      k.box(0x366376,j?0:s*16.15,h,j?s*16.15:0,j?32.5:.4,.14,j?.4:32.5);
    }
    for(let i=-16;i<=16;i+=4){
      k.box(steel,s*16,1.35,i,.11,2.7,.11);
      k.box(0xa39888,i,1.5,s*16,.28,3,.33);
    }
    for(const h of [1.7,2.15,2.6])k.box(midnight,s*16,h,0,.048,.048,32);
    for(let j=-3;j<=3;j++){
      k.box(0xe8ce75,s*10.29,.012,j*4,.105,.016,2.9);
      k.box(foam,j*4,.013,s*12,.94,.018,.085);
    }
    for(const j of [-1,1]){
      k.tube(midnight,s*15.9,4,j*9,.088,8);
      k.box(ink,s*15.9,7.8,j*9,.38,.24,1.2);
    }
    for(let i=0;i<20;i++){
      const point=n=>[s*15.9,7.9-1.7*Math.sin(n*PI/20),-9+n*.9];
      k.beam(ink,point(i),point(i+1),.028);
    }
  }
  for(const [x,z,w,d,h,type] of blocks){
    if(type<2)depot(scene,k,x,z,w,d,h,type);
    else if(type===2)crate(k,x,z,w,d,h);
    else freight(k,x,z,w,d,h,type===3?0xc85232:teal);
  }
  weather(k.build(scene));
  scene.add(new T.HemisphereLight(0xe5f6ff,0xe1c4a3,1.87));
  const sun=new T.DirectionalLight(0xffecd0,2.7);
  sun.position.set(-14,22,11);sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-24,right:24,top:24,bottom:-24,near:1,far:65});
  sun.shadow.mapSize.set(1536,1536);sun.shadow.normalBias=.023;sun.shadow.bias=-.00035;
  scene.add(sun);return sun;
}

export function sentinel(){
  const body=new T.Group(),top=group(body,0,1.03,0),legs=[],k=new Kit();
  k.box(ink,0,.16,0,.49,.48,.33,.09);
  k.box(0xb33824,0,.26,0,.62,.31,.42,.085);
  k.box(midnight,0,.25,-.17,.43,.28,.15,.045);
  k.box(accent,0,.27,-.26,.29,.049,.045);
  for(const s of [-1,1]){
    k.box(steel,.18*s,.29,-.201,.062,.204,.054,.011,0,0,-.22*s);
    k.box(ink,s*.112,.82,-.066,.046,.075,.228,.011);
    k.box(0xf5c56c,s*.112,.856,-.086,.022,.013,.083);
    k.box(steel,s*.24,.073,-.138,.088,.18,.109,.019);
    k.tube(ink,s*.252,.653,.023,.078,.025,0,HALF);
    k.tube(gold,s*.27,.653,.023,.038,.018,0,HALF);
    k.box(0xed9c42,s*.411,.29,-.149,.076,.052,.021,.004);
  }
  k.box(steel,0,.22,.245,.49,.45,.19,.052);
  k.tube(ink,0,.459,0,.131,.2);
  k.box(ink,0,-.09,0,.52,.19,.33,.051);
  for(let i=-1;i<=1;i++){
    k.box(steel,i*.145,.024,-.192,.123,.16,.091,.02);
    k.box(gold,i*.145,.059,-.241,.059,.028,.01);
  }
  // Helmet shell, optics, earpieces and chin plate.
  k.box(0xc63f26,0,.677,0,.433,.378,.43,.122);
  k.box(ink,0,.68,-.14,.456,.155,.216,.056);
  k.box(steel,0,.542,-.152,.247,.124,.181,.041);
  k.box(midnight,0,.554,-.248,.137,.06,.023,.012);
  for(const s of [-1,1]){
    k.tube(midnight,.214*s,.653,.023,.115,.071,0,HALF);
    k.box(ink,.356*s,.277,.015,.201,.204,.273,.062);
    k.box(0xd84821,.376*s,.282,-.015,.199,.219,.255,.06);
    const elbow=[s*.347,.018,-.135],hand=[s*.083,.206,s===1?-.323:-.645];
    k.beam(ink,[s*.34,.265,0],elbow,.09);
    k.beam(midnight,elbow,hand,.091);
    const wrist=elbow.map((v,i)=>v+(hand[i]-v)*.73);
    k.beam(0x9e3527,elbow,wrist,.103);
    k.beam(edge,wrist,wrist.map((v,i)=>v+(hand[i]-v)*.29),.109);
    k.box(ink,...hand,.18,.145,.19,.047);
  }
  k.box(midnight,.045,.27,-.47,.129,.131,.658,.028);
  k.box(steel,.045,.34,-.37,.11,.075,.225,.012);
  k.tube(ink,.045,.26,-.91,.049,.3,HALF);
  k.tube(steel,.045,.26,-1.025,.063,.112,HALF);
  k.tube(ink,.045,.26,-1.086,.036,.016,HALF);
  k.tube(ink,.045,.26,-.873,.071,.056,HALF);
  k.box(steel,.045,.303,-.655,.142,.087,.31,.018);
  k.box(midnight,.045,.137,-.445,.081,.21,.107,.012,-.22);
  for(let i=0;i<5;i++)k.box(ink,.045,.316,-.577-i*.042,.146,.024,.025);
  k.box(ink,.045,.39,-.427,.071,.094,.106,.01);
  k.build(top,enamel);
  k.box(0x84eaff,.045,.392,-.484,.046,.039,.01);
  k.box(0xffc252,0,.68,-.252,.337,.051,.013,.005);k.build(top,bright,false);
  for(const s of [-1,1]){
    const leg=group(body,s*.153,.893,0);
    k.box(midnight,0,-.176,0,.226,.384,.267,.072);
    k.box(steel,s*.045,-.189,0,.229,.217,.296,.052);
    k.tube(ink,0,-.411,0,.105,.213,0,HALF);
    k.box(0xb73926,0,-.404,-.085,.19,.18,.186,.046);
    k.box(midnight,0,-.622,.025,.196,.336,.209,.042);
    k.box(steel,0,-.608,-.047,.165,.251,.144,.045);
    k.box(ink,0,-.8,-.065,.233,.176,.381,.056);
    k.build(leg);legs.push(leg);
  }
  const flash=new T.Mesh(new T.OctahedronGeometry(.137),new T.MeshBasicMaterial({color:0xffc55b}));
  flash.position.set(.045,.26,-1.13);top.add(flash);
  return {body,legs,top,flash};
}
export function weapon(long){
  const root=new T.Group(),k=new Kit(),paint=long?0x6a918c:foam;
  // Layered machined receiver and upper rail.
  k.box(ink,0,0,0,.132,.161,.435,.018);
  k.box(paint,0,.026,-.028,.142,.097,.398,.015);
  k.box(midnight,0,.088,-.105,.091,.032,.6,.007);
  k.box(ink,0,-.054,-.346,.103,.137,.354,.018);
  k.box(paint,0,.003,-.367,.121,.103,.326,.018);
  k.box(ink,0,-.133,-.132,.087,.219,.128,.014,-.18);
  for(let i=0;i<22;i++)k.box(steel,0,.109,.14-i*.025,.102,.014,.015,.002);
  for(const s of [-1,1]){
    for(let i=0;i<6;i++){
      k.box(ink,.061*s,.022,-.247-i*.044,.009,.028,.025,.003,-.29);
      k.box(midnight,.068*s,-.036,.118-i*.024,.012,.032,.013,.002);
    }
    for(const z of [-.185,.111]){
      k.tube(steel,.072*s,.022,z,.012,.009,0,HALF,.012,8);
      k.tube(ink,.078*s,.022,z,.005,.003,0,HALF,.005,6);
    }
    k.box(accent,.072*s,.026,-.12,.008,.093,.038,.002,-.26);
    k.box(midnight,.072*s,.024,-.017,.012,.037,.102,.005);
    k.box(edge,.079*s,.024,-.027,.004,.007,.056);
    k.box(ink,.072*s,.02,-.486,.023,.106,.026,.003);
  }
  k.tube(ink,0,.004,-.574,.036,.23,HALF);
  k.tube(steel,0,.004,-.545,.052,.039,HALF);
  k.tube(midnight,0,.004,-.677,.049,long?.31:.12,HALF);
  for(let i=0;i<4;i++)k.tube(i===1?accent:ink,0,.004,-.641-i*.02,.051,.011,HALF);
  k.box(midnight,0,.083,-.446,.079,.065,.164,.008);
  k.box(ink,0,.127,-.048,.085,.037,.154,.006);
  if(long){
    k.tube(ink,0,.188,-.043,.063,.32,HALF);
    for(const z of [-.186,.096])k.tube(steel,0,.188,z,.076,.069,HALF);
    k.tube(glass,0,.188,.132,.064,.009,HALF);
    k.tube(midnight,0,.25,0,.039,.05);
    k.tube(accent,0,.188,.072,.078,.01,HALF);
  }else{
    for(const s of [-1,1])k.box(ink,s*.053,.187,-.062,.016,.108,.081,.007,0,0,s*.085);
    k.box(ink,0,.243,-.062,.109,.016,.081,.007);
    k.box(steel,0,.245,-.061,.078,.022,.04,.004);
    k.box(ink,0,.149,-.493,.024,.068,.023);
    k.box(accent,0,.185,-.493,.009,.022,.011);
  }
  // Gauntlet, thumb, knuckle armour and jacket cuff.
  k.beam(0x2c454b,[-.285,-.276,.104],[-.125,-.132,-.265],.082);
  k.beam(ink,[-.18,-.169,-.137],[-.104,-.11,-.307],.086);
  k.box(midnight,-.084,-.094,-.316,.117,.146,.189,.038,.12,0,-.4);
  k.box(ink,-.09,-.024,-.303,.064,.071,.141,.03,.32);
  for(let i=0;i<4;i++)k.box(steel,-.115,-.081,-.27-i*.039,.042,.075,.031,.009);
  k.box(ink,0,-.157,.077,.129,.167,.142,.044,-.28);
  k.box(midnight,.045,-.232,.164,.176,.182,.305,.053);
  k.build(root,enamel,false);
  k.box(0x9bffcd,-.079,.032,.048,.008,.008,.033);
  k.build(root,bright,false);
  const flash=new T.Mesh(new T.OctahedronGeometry(.12),new T.MeshBasicMaterial({color:0xffda69}));
  flash.position.set(0,.004,long?-.88:-.795);flash.visible=false;root.add(flash);
  return {root,flash};
}
