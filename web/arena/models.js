import * as T from './engine.js';
import {finish,stencil,lens,contact,flash as flare} from './surfaces.js';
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
  constructor(distant=false){this.distant=distant}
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
    if(this.distant){
      if(Math.max(w,h,d)<.116)return;
      if(Math.min(w,h,d)<.16)r=0;
    }
    this.add(r?new T.RoundedBoxGeometry(w,h,d,1,r):new T.BoxGeometry(w,h,d),color,x,y,z,rx,ry,rz);
  }
  tube(col,x,y,z,r,h,rx=0,rz=0,top=r,n=12){
    if(this.distant){
      if(Math.max(r*2,h)<.12)return;
      n=7;
    }
    if(Math.max(r,top)<.08&&n===12&&h>1)n=8;
    this.add(new T.CylinderGeometry(top,r,h,n),col,x,y,z,rx,0,rz);
  }
  // Closed chamfered sections along local Z, for tapered shells.
  shell(col,x,y,sections){
    const rings=sections.map(([z,w,h,r,dy=0])=>{
      const a=w/2,b=h/2;
      return [[-a+r,-b],[a-r,-b],[a,-b+r],[a,b-r],[a-r,b],[-a+r,b],[-a,b-r],[-a,-b+r]]
        .map(([u,v])=>[u,v+dy,z]);
    });
    const triangles=[];
    for(let i=1;i<rings.length;i++){
      const a=rings[i-1],b=rings[i];
      for(let j=0;j<8;j++){
        const next=(j+1)%8;
        triangles.push(...a[j],...a[next],...b[next],...a[j],...b[next],...b[j]);
      }
    }
    const front=rings[0],back=rings.at(-1);
    for(let i=1;i<7;i++)triangles.push(...front[0],...front[i+1],...front[i],...back[0],...back[i],...back[i+1]);
    const shape=new T.BufferGeometry();
    shape.setAttribute('position',new T.Float32BufferAttribute(triangles,3));shape.computeVertexNormals();
    this.add(shape,col,x,y,0);
  }
  bolt(x,y,z,r,s=1){
    if(this.distant)return;
    this.tube(ink,x,y,z,r*1.28,r*.48,0,HALF,r*1.28,12);
    this.tube(edge,x+s*r*.23,y,z,r,r*.37,0,HALF,r,12);
    this.tube(ink,x+s*r*.44,y,z,r*.56,r*.1,0,HALF,r*.56,6);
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
function projectUV(mesh){
  const geo=mesh.geometry,pos=geo.getAttribute('position'),normal=geo.getAttribute('normal');
  const uv=new Float32Array(pos.count*2);
  for(let i=0;i<pos.count;i++){
    uv[2*i]=(Math.abs(normal.getX(i))>.6?pos.getZ(i):pos.getX(i))*.52;
    uv[2*i+1]=(Math.abs(normal.getY(i))>.6?pos.getZ(i):pos.getY(i))*.52;
  }
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
}
function weather(mesh){
  projectUV(mesh);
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
function groundMap(tiles,blocks){
  return texture(2048,(c,size)=>{
    const tile=size/6;
    for(let i=0;i<6;i++)for(let j=0;j<6;j++)
      c.drawImage(tiles.image,i*tile,j*tile,tile+1,tile+1);
    c.translate(size*.5,size*.5);c.scale(64,64);
    for(let n=0;n<760;n++){
      c.fillStyle=n%3?'#735c3b0b':'#c8b99916';
      c.beginPath();c.ellipse(rand()*32-16,rand()*32-16,rand()*.44,rand()*.14,rand()*6,0,2*PI);c.fill();
    }
    for(const sign of [1,-1]){
      c.save();c.scale(sign,sign);
      c.font='900 1.05px Arial';c.fillStyle='#f4eac4c7';c.fillText('07',-5.8,11.2);
      c.fillRect(-6,11.42,1.6,.045);
      for(let i=0;i<5;i++)c.fillRect(-6.5+i*.52,9.97,.29,.13);
      for(let i=0;i<120;i++){
        c.fillStyle='#3b301605';
        c.beginPath();c.arc(2.7,-3,10+rand()*.27+(i%2)*1.4,.03+rand()*.2,1.36+rand()*.2);
        c.strokeStyle='#433e3105';c.lineWidth=.025;c.stroke();
      }
      for(const [x,z] of [[2,4.8],[10.2,-7.4],[-6.8,11.6]]){
        c.fillStyle='#635f54';c.fillRect(x,z,1.24,.44);
        c.fillStyle='#989584';c.fillRect(x+.024,z+.024,1.192,.392);
        c.fillStyle='#3c3d36';
        for(let i=0;i<13;i++)c.fillRect(x+.055+i*.09,z+.055,.047,.33);
      }
      c.restore();
    }
    // Static ambient occlusion is baked once, including on low graphics settings.
    for(const [blur,alpha] of [[38,.32],[11,.58]]){
      c.shadowColor='rgba(36,27,22,'+alpha+')';c.shadowBlur=blur;
      c.fillStyle='#453c30';
      for(const [x,z,w,d] of blocks)c.fillRect(x-w/2+.028,z-d/2+.028,w-.056,d-.056);
      for(const sign of [-1,1]){
        c.fillRect(sign*16-.045,-16,.09,32);
        c.fillRect(-16,sign*16-.045,32,.09);
      }
    }
  });
}
function surface(scene,blocks){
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
  const map=groundMap(tiles,blocks);
  const floor=new T.Mesh(new T.PlaneGeometry(32,32),new T.MeshStandardMaterial({map,roughness:.9}));
  floor.rotation.x=-HALF;floor.receiveShadow=true;scene.add(floor);
  const sky=new T.Mesh(new T.SphereGeometry(110,40,20),new T.MeshBasicMaterial({side:T.DoubleSide,fog:false,
    map:texture(512,(c,s)=>{
      const g=c.createLinearGradient(0,0,0,s);g.addColorStop(.12,'#2476b0');g.addColorStop(.39,'#73bce1');
      g.addColorStop(.505,'#fff4d3');g.addColorStop(1,'#d6f1ff');c.fillStyle=g;c.fillRect(0,0,s,s);
      for(let j=0;j<20;j++){
        const x=rand()*s,y=s*(.26+rand()*.22);
        for(let i=0;i<28;i++){
          c.fillStyle='#fffdf00c';c.beginPath();
          c.ellipse(x+rand()*34,y+rand()*7,rand()*14,rand()*5,0,0,tau);c.fill();
        }
      }
    })}));
  scene.add(sky);
  const water=new T.Mesh(new T.PlaneGeometry(150,150),new T.MeshBasicMaterial({color:0x47abc1}));
  water.rotation.x=-HALF;water.position.y=-1.7;scene.add(water);
}
const signs=new Map();
function badge(scene,str,x,y,z,yaw,size=1.2,color='#ffefc8'){
  const key=str+color;
  if(!signs.has(key))signs.set(key,texture(256,(c,s)=>{
    c.fillStyle=color;c.font='900 171px Arial';c.textAlign='center';c.textBaseline='middle';c.fillText(str,128,136,240);
    c.fillRect(15,224,225,7);
  }));
  const panel=signs.get(key);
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
      const rail=x+s*w/2;
      k.tube(edge,rail,h/2,z+j*d*.15,.027,h-.34);
      for(const v of [.14,.42,.84]){
        k.box(midnight,rail,v*h,z+j*d*.15,.102,.104,.18);
        k.box(edge,rail+s*.047,v*h,z+j*d*.15,.021,.055,.134);
        k.box(ink,rail,v*h,z+j*d*.41,.055,.101,.22);
      }
      k.box(midnight,rail+s*.064,h*.41,z+j*d*.22,.055,.047,d*.16);
      k.box(gold,rail+s*.065,h*.75,z+j*d*.27,.024,.23,.34);
      for(let a=-2;a<=2;a++)k.box(ink,rail+s*.079,h*.75,z+j*d*.27+a*.062,.007,.205,.023,0,-.38);
      for(const m of [-1,1]){
        k.box(steel,rail+s*.032,h*.27,z+j*d*.27+m*.12,.066,.19,.048);
        k.box(edge,rail+s*.069,h*.27,z+j*d*.27+m*.12,.025,.076,.057);
      }
      k.box(gold,x+s*(w/2-.18),h-.22,z+j*d*.5,.2,.13,.03);
    }
  }
}
function timber(mesh){
  projectUV(mesh);
  mesh.material=solid.clone();
  const planks=texture(512,(c,s)=>{
    c.fillStyle='#fcf3e2';c.fillRect(0,0,s,s);
    for(let i=0;i<3500;i++){
      const x=rand()*s,y=rand()*s;
      c.strokeStyle=i%2?'#64442a16':'#c3936e33';c.lineWidth=rand()*2;
      c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+34,y+rand()*6-3,x+rand()*176,y);c.stroke();
    }
    for(let i=0;i<27;i++){
      const x=rand()*s,y=rand()*s;
      c.strokeStyle='#4e2a1b39';
      for(const r of [3,7,11,18]){
        c.beginPath();c.ellipse(x,y,r,r*.29,0,0,tau);c.stroke();
      }
    }
  });
  planks.wrapS=planks.wrapT=T.RepeatWrapping;
  mesh.material.map=planks;mesh.material.bumpMap=planks;mesh.material.bumpScale=.004;
}
function crate(k,wood,x,z,w,d,h){
  k.box(0x936047,x,h/2,z,w-.1,h,d-.1);
  for(const s of [-1,1]){
    for(let i=0;i<6;i++){
      wood.box(i%2?0xbe875e:0xc69367,x,(i+.5)*h/6,z+s*(d/2-.05),w-.16,h/6-.02,.07);
      wood.box(0xb37852,x+s*(w/2-.05),(i+.5)*h/6,z,.07,h/6-.02,d-.16);
    }
    for(const j of [-1,1]){
      k.box(midnight,x+s*(w/2-.065),h/2,z+j*(d/2-.065),.13,h,.13);
      k.box(0x604839,x+j*w*.32,h/2,z+s*(d/2-.03),.085,h,.06);
      k.box(steel,x+s*(w/2-.012),h/2,z+j*d*.36,.046,h,.064);
      for(const v of [.186,h-.186]){
        k.box(steel,x+j*(w/2-.15),v,z+s*d/2,.29,.133,.048);
        k.tube(edge,x+j*(w/2-.115),v,z+s*(d/2+.025),.033,.027,HALF,0,.033,6);
        k.box(ink,x+s*w/2,v,z+j*(d/2-.16),.049,.133,.31);
      }
    }
    wood.box(0xdfb98b,x,h/2,z+s*d/2,Math.hypot(h-.26,w-.26),.16,.06,0,0,0,s*Math.atan2(h-.26,w-.26));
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
    for(let v=.3;v<h-.12;v+=1.16)k.tube(midnight,x+w*.43,v,f,.085,.069);
    for(const j of [-1,1]){
      k.box(midnight,x+j*1.3,1.31,f,.112,2.62,.165);
      k.box(steel,x+j*1.33,1.31,f+s*.084,.047,2.62,.029);
      k.box(ink,x+j*1.3,.38,f+s*.1,.159,.76,.122);
      for(let a=0;a<3;a++)k.box(gold,x+j*1.3,.14+a*.2,f+s*.171,.151,.087,.025,0,0,0,j*.35);
      k.box(0xfff3bc,x+j*.59,2.625,f+s*.219,.92,.07,.013);
      for(let a=0;a<7;a++)k.box(steel,x+j*.59+(a-3)*.111,2.625,f+s*.228,.014,.09,.018);
      k.box(midnight,x+j*1.63,1.22,f,.31,.46,.15);
      k.box(steel,x+j*1.63,1.22,f+s*.085,.286,.43,.041);
      k.box(gold,x+j*1.63,1.29,f+s*.107,.2,.14,.013);
      for(let v=0;v<4;v++)k.box(ink,x+j*1.63,1.1+v*.027,f+s*.112,.16,.014,.015);
      k.tube(midnight,x+j*1.63,.52,f,.024,1.03);
    }
    const side=x+s*(w/2+.02);
    k.box(midnight,side+s*.071,1.21,z,.103,.25,1.07);
    stencil(scene,small?'BAY  02':'BAY  01',side+s*.126,1.21,z,.91,.215,s*HALF);
    k.box(0xaa977b,side+s*.062,.405,z+1.05,.044,.053,.78);
    k.tube(steel,side+s*.052,h*.44,z-d*.42,.049,h*.88);
    for(let i=1;i<=4;i++)k.tube(ink,side+s*.052,h*i*.19,z-d*.42,.066,.064);
    if(!small){
      for(const j of [-1,0,1]){
        k.box(ink,side,3.99,z+j*1.61,.12,1.63,1.26);
        k.box(glass,side+s*.03,4,z+j*1.61,.13,1.47,1.1);
        k.box(foam,side,3.14,z+j*1.61,.47,.14,1.45);
        k.box(steel,side+s*.1,4,z+j*1.61,.06,.05,1.14);
        k.box(steel,side+s*.1,4,z+j*1.61,.06,1.45,.055);
        k.box(0x41606a,side+s*.104,4.36,z+j*1.61,.019,.611,1.06);
        k.box(foam,side+s*.11,4.84,z+j*1.61,.46,.081,1.34);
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
    for(let j=0;j<16;j++){
      const a=j*2.41,dx=Math.cos(a),dz=Math.sin(a),rise=rand()*2;
      // Ridged, drooping palm fronds with a tapered silhouette.
      const vertices=[];
      const leaf=(t,side)=>{
        const w=.32*Math.sin(t*PI)**.72*side;
        return [x+dx*t*3.7+dz*w,h+rise*t-1.87*t*t-Math.abs(w)*.55,z+dz*t*3.7-dx*w];
      };
      for(let n=0;n<9;n++)for(const side of [-1,1]){
        const a=n/9,b=(n+1)/9;
        const p=leaf(a,0),q=leaf(a,side),u=leaf(b,side),v=leaf(b,0);
        vertices.push(...p,...q,...u,...u,...v,...p,...u,...q,...p,...p,...v,...u);
      }
      const blade=new T.BufferGeometry();
      blade.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
      blade.computeVertexNormals();k.add(blade,j%3?0x346943:0x74904b,0,0,0);
    }
  }
}
// Static labels sharing a texture are drawn together. Moving equipment
// retains its own local transform and is not part of these batches.
function batchLabels(scene){
  const labels=new Map();
  for(const mesh of scene.children){
    if(!mesh.isMesh||!mesh.material.transparent||!mesh.material.map)continue;
    const key=mesh.material.map;
    if(!labels.has(key))labels.set(key,[]);
    labels.get(key).push(mesh);
  }
  for(const set of labels.values()){
    if(set.length<2)continue;
    const parts=set.map(mesh=>{
      mesh.updateMatrix();mesh.geometry.applyMatrix4(mesh.matrix);
      scene.remove(mesh);
      return mesh.geometry;
    });
    scene.add(new T.Mesh(T.mergeGeometries(parts),set[0].material));
  }
}
export function yard(scene,blocks){
  surface(scene,blocks);scene.fog=new T.Fog(0xece7d1,21,83);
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
  const wood=new Kit();
  for(const [x,z,w,d,h,type] of blocks){
    if(type<2)depot(scene,k,x,z,w,d,h,type);
    else if(type===2){
      crate(k,wood,x,z,w,d,h);
      for(const s of [-1,1]){
        k.box(ink,x-s*w*.222,h*.73,z+s*(d/2+.01),.54,.232,.038);
        stencil(scene,'BW  /  07',x-s*w*.222,h*.73,z+s*(d/2+.031),.48,.17,s>0?0:PI);
      }
    }
    else freight(k,x,z,w,d,h,type===3?0xc85232:teal);
  }
  timber(wood.build(scene));
  weather(k.build(scene));
  batchLabels(scene);
  scene.add(new T.HemisphereLight(0xe5f6ff,0xe1c4a3,1.87));
  const sun=new T.DirectionalLight(0xffecd0,2.7);
  sun.position.set(-14,22,11);sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-24,right:24,top:24,bottom:-24,near:1,far:65});
  sun.shadow.mapSize.set(1536,1536);sun.shadow.normalBias=.023;sun.shadow.bias=-.00035;
  scene.add(sun);return sun;
}

// Each rig animates independently. Near and far meshes are shared by every pilot.
let full,distant;
function rig(distant){
  const model=makeSentinel(distant);
  model.top.name='torso';model.legs[0].name='left';model.legs[1].name='right';
  model.flash.name='flash';model.shade.name='contact';
  return model;
}
export function sentinel(){
  full??=rig(false);distant??=rig(true);
  const near=copyRig(full),far=copyRig(distant);
  near.body.add(far.top,...far.legs);
  far.top.visible=far.legs[0].visible=far.legs[1].visible=false;
  const pilot={...near};
  let simplified=false;
  pilot.detail=low=>{
    if(low===simplified)return;
    simplified=low;
    const next=low?far:near;
    for(const part of [pilot.top,...pilot.legs])part.visible=false;
    for(const part of [next.top,...next.legs])part.visible=true;
    pilot.top=next.top;pilot.legs=next.legs;pilot.flash=next.flash;
  };
  return pilot;
}
function copyRig(template){
  const body=template.body.clone();
  const part=node=>body.getObjectByName(node.name);
  return {body,top:part(template.top),legs:template.legs.map(part),flash:part(template.flash),shade:part(template.shade)};
}
function makeSentinel(low){
  const body=new T.Group(),top=group(body,0,1.03,0),legs=[],k=new Kit(low);
  k.box(ink,0,.16,0,.49,.48,.33,.09);
  k.shell(0xa83a24,0,.268,[[-.218,.4,.251,.051],[-.135,.647,.313,.065],[.145,.603,.316,.073],[.222,.47,.278,.052]]);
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
  // Two tapered shells wrap the visor rather than a single rounded block.
  k.shell(0x1c2831,0,.671,[[-.23,.262,.24,.057],[-.1,.427,.332,.088],[.114,.429,.36,.085],[.213,.318,.304,.068]]);
  k.shell(0xb13e23,0,.777,[[-.252,.315,.061,.022,-.007],[-.156,.447,.127,.046],
    [-.041,.474,.194,.064,.025],[.15,.442,.215,.059,.003],[.232,.34,.156,.044,-.024]]);
  k.shell(0x343f47,0,.805,[[-.198,.126,.066,.021],[-.07,.142,.112,.032,.024],[.14,.141,.125,.034],[.218,.104,.066,.027,-.015]]);
  for(let i=0;i<5;i++)k.box(ink,0,.89,.1-i*.047,.083,.014,.022,.004);
  k.box(0xa4abad,0,.82,-.205,.092,.043,.031,.006);
  k.box(ink,0,.82,-.223,.07,.025,.009,.003);
  k.box(ink,0,.68,-.14,.456,.155,.216,.056);
  k.shell(steel,0,.54,[[-.282,.115,.094,.021],[-.226,.228,.157,.03],[-.084,.327,.145,.045]]);
  k.box(ink,0,.553,-.28,.12,.081,.031,.012);
  for(let i=0;i<4;i++)k.box(steel,0,.526+i*.018,-.298,.091,.007,.012);
  for(const s of [-1,1]){
    k.box(0x8a321f,s*.157,.57,-.17,.069,.123,.109,.016,-.11,-s*.32,-s*.41);
    k.tube(midnight,s*.098,.548,-.262,.041,.063,HALF,0,.052);
    k.tube(0x9da6a4,s*.098,.548,-.296,.038,.014,HALF);
    k.tube(ink,s*.098,.548,-.305,.029,.011,HALF);
    k.box(ink,s*.212,.676,-.102,.036,.076,.242,.015);
    k.bolt(s*.234,.669,-.094,.019,s);
    for(let j=0;j<3;j++)k.box(0x151e23,s*.199,.811,.088-j*.047,.058,.028,.022,.003,0,0,-.6*s);
    k.box(steel,s*.228,.656,.06,.067,.154,.116,.016);
    k.box(0x252b2f,s*.314,.273,-.146,.085,.233,.084,.02,0,0,-s*.3);
    k.box(0x616764,s*.307,.307,-.194,.091,.045,.029,.008,0,0,-s*.3);
    for(let i=0;i<3;i++){
      k.box(midnight,s*.394,.272-.036*i,-.152,.117,.027,.028,.005,0,0,-.1*s);
      k.box(0x6c3828,s*.14,.063-i*.035,-.233,.077,.018,.029,.002);
    }
    k.box(0x4d5451,s*.44,.277,.002,.084,.222,.248,.029,0,0,.24*s);
    k.bolt(s*.481,.297,.02,.025,s);
    k.box(gold,s*.47,.232,.012,.021,.021,.19,.004);
    k.tube(0x353f45,s*.29,-.032,.067,.077,.216);
    k.tube(0x6f7979,s*.29,.047,.067,.079,.022);
  }
  k.beam(ink,[.201,.65,.092],[.27,.976,.183],.009);
  k.tube(ink,.27,.987,.183,.018,.06);
  k.box(ink,0,.177,-.222,.347,.076,.046,.012);
  for(let j=-3;j<=3;j++)k.box(0x596263,j*.045,.177,-.247,.027,.047,.019,.004);
  k.box(0x232c34,0,-.102,-.16,.201,.084,.074,.014);
  k.box(0x919995,0,-.102,-.204,.089,.049,.027,.005);
  k.box(midnight,0,.554,-.248,.137,.06,.023,.012);
  for(const s of [-1,1]){
    k.tube(midnight,.214*s,.653,.023,.115,.071,0,HALF);
    k.box(ink,.356*s,.277,.015,.201,.204,.273,.062);
    k.box(0xd84821,.376*s,.282,-.015,.199,.219,.255,.06);
    const elbow=[s*.347,.018,-.135],hand=[s*.083,.206,s===1?-.323:-.645];
    k.beam(ink,[s*.34,.265,0],elbow,.09);
    k.beam(midnight,elbow,hand,.091);
    const wrist=elbow.map((v,i)=>v+(hand[i]-v)*.73);
    k.beam(0x983622,elbow,wrist,.103);
    k.tube(ink,elbow[0],elbow[1],elbow[2],.105,.231,0,HALF);
    k.bolt(s*.465,.018,-.135,.043,s);
    for(let j=1;j<=3;j++){
      const p=elbow.map((v,i)=>v+(hand[i]-v)*j*.15);
      k.beam(midnight,p,p.map((v,i)=>v+(hand[i]-v)*.053),.107);
    }
    k.beam(edge,wrist,wrist.map((v,i)=>v+(hand[i]-v)*.29),.109);
    k.box(ink,...hand,.18,.145,.19,.047);
    for(let j=-1;j<=1;j++){
      k.box(steel,hand[0]+s*.081,hand[1],hand[2]+.051*j,.048,.113,.039,.013);
    }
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
  const armour=k.build(top,enamel);
  if(!low){
    finish(armour,'ceramic',1.61);
    stencil(top,'07',-.483,.317,.022,.14,.069,-HALF);
    stencil(top,'Q-7',0,.346,-.247,.138,.041,PI);
  }
  k.box(0xfdf7ce,0,.816,-.229,.043,.008,.006);
  k.box(0x84eaff,.045,.392,-.484,.046,.039,.01);
  k.box(0xf08528,0,.679,-.252,.361,.055,.014,.006);
  k.box(0xffdb7a,0,.69,-.26,.33,.021,.003);
  for(const s of [-1,1])k.box(0xffefcc,s*.11,.68,-.264,.052,.032,.009);
  k.build(top,bright,false);
  for(const s of [-1,1]){
    const leg=group(body,s*.153,.893,0);
    k.box(midnight,0,-.176,0,.226,.384,.267,.072);
    k.box(steel,s*.045,-.189,0,.229,.217,.296,.052);
    k.tube(ink,0,-.411,0,.105,.213,0,HALF);
    k.box(0xb73926,0,-.404,-.085,.19,.18,.186,.046);
    k.box(midnight,0,-.622,.025,.196,.336,.209,.042);
    k.box(steel,0,-.608,-.047,.165,.251,.144,.045);
    k.box(ink,0,-.8,-.065,.233,.176,.381,.056);
    k.box(ink,0,-.873,-.064,.247,.041,.395,.013);
    k.box(0x445058,0,-.789,-.196,.217,.127,.133,.026);
    for(const y of [-.56,-.666])k.box(ink,0,y,.012,.209,.048,.232,.006);
    k.box(steel,0,-.401,-.175,.136,.128,.037,.018);
    k.bolt(.113*s,-.411,0,.045,s);
    for(let j=0;j<3;j++)k.box(0x192534,0,-.18+j*.041,-.152,.165,.021,.046);
    k.box(ink,s*.109,-.21,.015,.086,.204,.15,.019);
    k.box(gold,s*.151,-.156,.015,.015,.023,.11);
    const plating=k.build(leg);
    if(!low)finish(plating,'ceramic',1.6);
    legs.push(leg);
  }
  const flash=flare(.42);
  flash.position.set(.045,.26,-1.13);top.add(flash);
  const shade=contact(body,0,0,1.5,1.04,.64);
  return {body,legs,top,flash,shade};
}
export function weapon(long){
  const root=new T.Group(),k=new Kit(),paint=long?0x6a918c:foam;
  // Layered machined receiver and upper rail.
  k.shell(ink,0,0,[[-.234,.108,.138,.018],[-.193,.138,.164,.019],[.147,.138,.164,.019],[.225,.122,.148,.016,-.006]]);
  k.shell(midnight,0,.026,[[-.236,.116,.092,.014],[-.18,.149,.121,.019],[.13,.149,.121,.019],[.193,.106,.108,.016]]);
  k.shell(paint,0,.026,[[-.212,.143,.099,.017],[-.174,.157,.106,.02],[.118,.157,.106,.02],[.152,.144,.091,.018]]);
  k.box(steel,0,.085,.161,.113,.032,.068,.006);
  k.box(ink,0,.092,.166,.086,.033,.036,.004);
  k.box(midnight,0,.088,-.105,.091,.032,.6,.007);
  // Shallow protective lip and paired guide strips.
  for(const s of [-1,1]){
    k.box(0x38424b,.047*s,.093,-.135,.008,.007,.543,.0014);
    k.box(0x4f5e62,.066*s,-.064,.124,.007,.007,.081);
    for(let i=0;i<3;i++)k.box(ink,.071*s,-.033,.103+i*.022,.012,.024,.012,.002,.33);
  }
  k.box(ink,0,-.054,-.346,.103,.137,.354,.018);
  k.box(paint,0,.003,-.367,.121,.103,.326,.018);
  k.box(midnight,0,-.077,-.128,.126,.066,.154,.01,-.12);
  const magazine=group(root);
  const mag=new Kit();
  mag.shell(ink,0,-.186,[[-.234,.082,.196,.012,-.022],[-.202,.094,.225,.012],[-.089,.094,.225,.012],[-.072,.072,.207,.012]]);
  for(const s of [-1,1])for(let j=0;j<4;j++)
    mag.box(steel,s*.047,-.199,-.105-j*.031,.008,.15,.014,.003);
  mag.box(long?gold:accent,0,-.269,-.15,.099,.014,.159,.004);
  mag.box(midnight,0,-.296,-.15,.11,.042,.17,.006);
  finish(mag.build(magazine,enamel,false),'ceramic',4);
  for(let i=0;i<22;i++){
    const z=.14-i*.025;
    k.box(ink,0,.106,z,.095,.014,.016,.002);
    k.box(0x48535a,0,.113,z,.102,.009,.015,.002);
    k.box(0x869296,0,.1175,z+.006,.094,.001,.0015);
  }
  for(const s of [-1,1]){
    for(let i=0;i<6;i++){
      k.box(ink,.061*s,.022,-.247-i*.044,.009,.028,.025,.003,-.29);
      k.box(midnight,.068*s,-.036,.118-i*.024,.012,.032,.013,.002);
    }
    for(const z of [-.178,.097])k.bolt(.079*s,.023,z,.009,s);
    k.box(ink,s*.078,.027,-.112,.006,.093,.044,.002,-.26);
    k.box(accent,s*.082,.027,-.11,.005,.093,.027,.001,-.26);
    k.box(midnight,s*.08,.031,-.005,.014,.047,.126,.005);
    k.box(ink,s*.088,.032,-.022,.004,.031,.081,.003);
    for(let j=0;j<3;j++)k.box(j===2?accent:edge,s*.09,.032,.044-j*.011,.004,.023,.005,.001,-.27);
    k.box(0x0d1319,s*.07,-.034,-.13,.012,.019,.113,.004);
    k.box(edge,s*.077,-.034,-.161,.005,.006,.019);
    k.box(0x46525b,s*.069,-.054,.046,.014,.037,.051,.004);
    k.bolt(s*.076,-.055,.048,.009,s);
    k.box(steel,s*.076,-.041,-.001,.027,.018,.056,.004,-.36);
    for(const j of [-1,1]){
      k.bolt(s*.063,.043,-.36+j*.11,.005,s);
      k.box(0x7c898b,s*.06,-.004,-.356+j*.083,.006,.006,.102);
    }
    k.box(ink,.072*s,.02,-.486,.023,.106,.026,.003);
  }
  k.tube(ink,0,.004,-.574,.036,.23,HALF);
  k.tube(steel,0,.004,-.545,.052,.039,HALF);
  k.tube(midnight,0,.004,-.677,.049,long?.31:.12,HALF);
  for(let i=0;i<4;i++)k.tube(i===1?accent:ink,0,.004,-.641-i*.02,.051,.011,HALF);
  k.box(midnight,0,.083,-.446,.079,.065,.164,.008);
  k.box(midnight,0,-.013,.252,.098,.121,.128,.016);
  k.box(ink,0,.033,.254,.121,.064,.138,.01);
  k.box(steel,0,.028,.24,.124,.011,.081,.002);
  k.box(ink,0,.127,-.048,.085,.037,.154,.006);
  for(const s of [-1,1]){
    k.box(ink,.052*s,.129,-.059,.038,.042,.196,.006);
    for(const z of [-.13,.012])k.bolt(s*.073,.127,z,.01,s);
  }
  if(long){
    k.tube(ink,0,.188,-.043,.063,.32,HALF);
    for(const z of [-.186,.096])k.tube(steel,0,.188,z,.076,.069,HALF);
    k.tube(ink,0,.188,.132,.068,.008,HALF,0,.066,36);
    k.add(new T.TorusGeometry(.067,.006,8,40),0x363f44,0,.188,.136);
    k.tube(midnight,0,.188,-.022,.038,.18,0,HALF);
    for(const s of [-1,1]){
      k.tube(ink,s*.09,.188,-.022,.041,.022,0,HALF);
      k.tube(steel,s*.103,.188,-.022,.032,.007,0,HALF);
      k.bolt(s*.108,.188,-.022,.016,s);
    }
    for(let i=0;i<32;i++){
      const a=tau*i/32;
      k.box(midnight,.076*Math.cos(a),.188+.076*Math.sin(a),.1,.005,.007,.053,.001,0,0,a);
      k.box(i%4?steel:foam,.039*Math.cos(a),.265,.039*Math.sin(a),.005,.014,.003,0,0,-a);
    }
    k.tube(midnight,0,.25,0,.039,.05);
    k.tube(accent,0,.188,.072,.078,.01,HALF);
  }else{
    for(const s of [-1,1]){
      k.box(midnight,s*.055,.187,-.062,.019,.106,.084,.004,0,0,s*.085);
      k.box(ink,s*.056,.18,-.029,.023,.095,.021,.003,0,0,s*.085);
      k.box(0x536269,s*.06,.181,-.018,.004,.067,.002,0,0,0,s*.085);
      k.box(0x1e2a32,s*.042,.232,-.061,.023,.038,.088,.004,0,0,s*.81);
      k.box(0x3f505d,s*.06,.158,-.064,.024,.044,.064,.005);
      k.bolt(s*.074,.162,-.063,.014,s);
      k.box(ink,s*.072,.135,-.061,.017,.023,.052,.005);
      for(let i=0;i<6;i++)k.box(edge,s*.081,.136,-.08+.007*i,.002,.01,.002);
      for(const y of [.145,.213]){
        k.tube(steel,s*.056,y,-.017,.005,.004,HALF);
        k.tube(ink,s*.056,y,-.014,.0027,.003,HALF,0,.0027,6);
      }
    }
    k.box(ink,0,.243,-.062,.074,.019,.089,.004);
    k.box(0x3f4f55,0,.251,-.06,.069,.009,.064,.003);
    k.tube(ink,0,.256,-.059,.022,.011);
    k.box(edge,0,.262,-.059,.003,.002,.033,0,0,-.68);
    k.box(0x42535b,0,.138,-.012,.103,.018,.018,.003);
    for(let i=-3;i<=3;i++)k.box(i===0?accent:edge,.011*i,.139,-.002,.002,i%3?.004:.008,.002);
    k.box(ink,0,.149,-.493,.024,.068,.023);
    k.box(accent,0,.185,-.493,.009,.022,.011);
  }
  finish(k.build(root,enamel,false),'metal',3.1);
  lens(root,long);
  stencil(root,long?'D-12':'D-07',-.0906,.031,-.022,.071,.022,-HALF);
  stencil(root,'PORT   /   07',-.064,.012,-.363,.15,.034,-HALF,'#22323e');
  // Gauntlet, thumb, knuckle armour and jacket cuff.
  const glove=group(root);
  k.beam(0x455047,[-.28,-.393,.103],[-.126,-.093,-.255],.081);
  for(let i=0;i<4;i++){
    const p=[-.18-i*.014,-.178-i*.03,-.14+i*.036];
    k.beam(i%2?0x435043:0x4b5648,p,[p[0]-.012,p[1]-.023,p[2]+.027],.084+i*.002);
  }
  const cuff=[-.161,-.128,-.183];
  k.beam(ink,cuff,[-.12,-.085,-.275],.085);
  for(let j=0;j<6;j++){
    const u=j*.012;
    k.beam(j===4?0x8b846d:0x2a3535,[-.166+u*.41,-.131+u*.44,-.17-u],[-.163+u*.41,-.128+u*.44,-.177-u],.089);
  }
  k.box(0x414b42,-.086,-.061,-.322,.117,.141,.194,.045,.13,0,-.39);
  k.box(ink,-.072,-.101,-.316,.136,.085,.182,.034);
  for(let i=0;i<4;i++){
    const z=-.268-i*.039;
    k.box(0x29342f,-.115,-.047,z,.056,.088,.037,.015,.052,0,.22);
    k.box(0x566151,-.137,-.037,z,.022,.039,.031,.008);
    k.box(ink,-.048,-.112,z,.124,.057,.036,.016);
    k.box(0x34413b,.055,-.077,z,.05,.092,.036,.013);
  }
  k.box(ink,-.095,.01,-.292,.062,.067,.111,.026,.46);
  k.box(0x5c6756,-.085,.035,-.341,.055,.058,.093,.024,.08);
  for(let i=0;i<4;i++)k.box(0x7b8364,-.106,.044,-.366+i*.014,.011,.009,.006,.002);
  finish(k.build(glove,solid,false),'cloth',5.4);
  k.box(ink,0,-.127,.068,.086,.184,.102,.021,-.27);
  k.box(0x293832,.039,-.158,.093,.102,.14,.128,.036,-.34);
  k.box(0x27332f,-.018,-.114,-.022,.053,.044,.144,.016,.15);
  k.box(ink,-.012,-.107,.107,.081,.057,.143,.019,-.37);
  for(let j=0;j<3;j++){
    k.box(0x374239,-.024,-.136-j*.032,.053+j*.012,.101,.031,.072,.012);
    k.box(0x1d2624,-.066,-.136-j*.032,.053+j*.012,.024,.026,.048,.009);
  }
  k.beam(0x3c4b41,[.044,-.18,.118],[.101,-.424,.344],.077);
  k.beam(ink,[.045,-.189,.125],[.057,-.24,.18],.083);
  finish(k.build(root,solid,false),'cloth',5.4);
  k.box(0x9bffcd,-.092,.032,-.052,.003,.019,.004);
  k.build(root,bright,false);
  const flash=flare(.31);
  flash.position.set(0,.004,long?-.88:-.795);root.add(flash);
  return {root,flash,glove,magazine};
}
