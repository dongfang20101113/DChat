import * as T from './engine.js';

// All pilots and both view models share these deterministic surface maps.
const cache=new Map();
function swatch(key,w,h,paint){
  if(!cache.has(key)){
    const canvas=document.createElement('canvas');
    canvas.width=w;canvas.height=h;paint(canvas.getContext('2d'),w,h);
    const t=new T.CanvasTexture(canvas);
    t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;
    t.wrapS=t.wrapT=T.RepeatWrapping;
    cache.set(key,t);
  }
  return cache.get(key);
}
function grain(cloth){
  return swatch(cloth?'cloth':'finish',512,512,(c,w,h)=>{
    let seed=305;
    function random(){seed=(seed*48271)%2147483647;return seed/2147483647}
    const pixels=c.createImageData(w,h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=4*(y*w+x);
      const weave=cloth?22*Math.sin((x+y)*Math.PI/4)+12*Math.sin((x-y)*Math.PI/4):0;
      const v=214+random()*40+weave+5*Math.sin(.018*x+.034*y);
      pixels.data.set([v,v,v,255],i);
    }
    c.putImageData(pixels,0,0);
    if(!cloth)for(let i=0;i<850;i++){
      c.strokeStyle=i%3?'#423b3627':'#ffffffbb';c.lineWidth=random()*1.7;
      const x=random()*w,y=random()*h;
      c.beginPath();c.moveTo(x,y);c.lineTo(x+random()*20-10,y+random()*3);c.stroke();
    }
  });
}
const finishes=new Map();
export function finish(mesh,kind,scale){
  if(!finishes.has(kind)){
    const fabric=kind==='cloth',matte=kind==='ceramic';
    const map=grain(fabric);
    finishes.set(kind,new T.MeshStandardMaterial({
      vertexColors:true,map,roughnessMap:map,
      roughness:fabric?.96:matte?.68:.49,metalness:fabric?.02:matte?.21:.53,
      bumpMap:map,bumpScale:fabric?.0014:.00048,
    }));
  }
  const g=mesh.geometry,pos=g.attributes.position,n=g.attributes.normal;
  const uv=new Float32Array(pos.count*2);
  // Project per triangle. A single projection per face avoids stretched seams
  // through the bevels of rounded boxes.
  for(let i=0;i<pos.count;i+=3){
    const x=Math.abs(n.getX(i)+n.getX(i+1)+n.getX(i+2));
    const y=Math.abs(n.getY(i)+n.getY(i+1)+n.getY(i+2));
    const z=Math.abs(n.getZ(i)+n.getZ(i+1)+n.getZ(i+2));
    for(let k=i;k<i+3;k++){
      uv[2*k]=(x>y&&x>z?pos.getZ(k):pos.getX(k))*scale;
      uv[2*k+1]=(y>x&&y>z?pos.getZ(k):pos.getY(k))*scale;
    }
  }
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  mesh.material=finishes.get(kind);
  return mesh;
}
// Painted markings on model surfaces. These do not replace the underlying geometry.
export function stencil(parent,text,x,y,z,w,h,angle,color='#f2e8c5'){
  const map=swatch(text+color,512,128,c=>{
    c.fillStyle=color;c.font='900 100px Arial';c.textBaseline='middle';
    c.textAlign='center';c.fillText(text,256,69,500);
  });
  const decal=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({
    map,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1
  }));
  decal.position.set(x,y,z);decal.rotation.y=angle;parent.add(decal);
  return decal;
}
export function lens(parent,long){
  const map=swatch(long?'prism':'glass',256,256,c=>{
    const g=c.createLinearGradient(34,0,169,256);
    if(long){
      g.addColorStop(0,'#38687b');g.addColorStop(.32,'#89c9db');g.addColorStop(.47,'#1e444b');
      g.addColorStop(.52,'#101b26');g.addColorStop(.9,'#184355');g.addColorStop(1,'#37b0a9');
    }else{
      g.addColorStop(0,'#8bdfffaf');g.addColorStop(.4,'#6adeef18');
      g.addColorStop(.72,'#dda56518');g.addColorStop(1,'#ffb65f69');
    }
    c.fillStyle=g;c.fillRect(0,0,256,256);
    c.fillStyle='#ffffff24';c.beginPath();c.moveTo(0,0);c.lineTo(150,0);c.lineTo(22,256);c.lineTo(0,256);c.fill();
  });
  const geometry=long?new T.CylinderGeometry(.058,.058,.001,40):new T.PlaneGeometry(.094,.088);
  if(long){
    // Disk caps are mapped in the local XZ plane.
    geometry.rotateX(Math.PI/2);
  }
  const m=new T.Mesh(geometry,new T.MeshBasicMaterial({map,transparent:!long,depthWrite:long}));
  m.position.set(0,long?.188:.19,long?.137:-.069);parent.add(m);
}
export function flash(radius){
  const map=swatch('flare',128,128,c=>{
    const g=c.createRadialGradient(64,64,0,64,64,64);
    g.addColorStop(0,'#fffff7');g.addColorStop(.14,'#ffedaa');g.addColorStop(.45,'#ff8d3180');g.addColorStop(1,'#ff600000');
    c.fillStyle=g;c.fillRect(0,0,128,128);
    c.translate(64,64);
    for(let i=0;i<9;i++){
      c.rotate(2.399);c.fillStyle='#ffdd7d9a';
      c.beginPath();c.moveTo(-6,0);c.lineTo(0,32+31*Math.sin(i*5)**2);c.lineTo(5,0);c.fill();
    }
  });
  const s=new T.Sprite(new T.SpriteMaterial({map,blending:T.AdditiveBlending,transparent:true,depthWrite:false}));
  s.scale.setScalar(radius);s.visible=false;return s;
}
export function contact(parent,x,z,w,d,opacity=.52){
  const map=swatch('contact',128,128,c=>{
    const g=c.createRadialGradient(64,64,5,64,64,64);
    g.addColorStop(0,'#0b0b10');g.addColorStop(.45,'#101016a0');g.addColorStop(1,'#100b0500');
    c.fillStyle=g;c.fillRect(0,0,128,128);
  });
  const m=new T.Mesh(new T.PlaneGeometry(w,d),new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,opacity}));
  m.position.set(x,.012,z);m.rotation.x=-Math.PI/2;parent.add(m);return m;
}
