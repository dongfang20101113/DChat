// Run the real single-file game with a test-only entry point in an isolated page.
// No instrumentation, test saves or model data are shipped in the game.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');

function inspectScene(){
 const check=(ok,label)=>{if(!ok)throw Error(label)};
 const stats={boots:0,grip:0,caves:0,camera:0,north:0,outer:0};
 function place(x,z){
  pos.set(x,floorAt(x,z),z);
  velocity.set(0,0,0);walk.set(0,0,0);game.sprint=game.cast=game.run=0;
  flight=vertical=landing=0;mode='驻足';open.gait=0;
  stream();scan();resolve(pos,bodyRadius);
  pos.y=floorAt(pos.x,pos.z);focusPoint.copy(pos)
 }
 // Inspect the transformed visible mesh, independently of the solver's probes.
 const v=vec();
 function clearance(part,measure){
  let low=Infinity;
  part.traverse(o=>{
   if(o.material!==silk)return;
   const a=o.geometry.attributes.position;
   for(let i=0;i<a.count;i++){
    v.fromBufferAttribute(a,i).applyMatrix4(o.matrixWorld);
    low=Math.min(low,measure(v))
   }
  });
  check(Number.isFinite(low),'missing or invalid vertices');
  return low
 }
 const h=heroes[0];
 for(const [x,z,a] of [[0,239,0],[0,6,0],[0,6,pi],[0,182,pi],[5,-94,pi/2],[-3,157,1.6],[3,169,-.82]]){
  h.root.position.set(x,floorAt(x,z),z);h.root.rotation.y=a;
  for(let j=0;j<27;j++){
   h.torso.rotation.set(0,0,0);
   adventurePose(h,11.3,j*turn/24,j<24?1:0,false,j===26?.28:0,0,floorAt);
   h.root.updateMatrixWorld(true);
   const low=Math.min(...h.ankles.map(ankle=>clearance(ankle,p=>p.y-floorAt(p.x,p.z))));
   check(low>=-.001&&low<.025,'boot '+[x,z,a,j,low]);stats.boots++
  }
 }
 place(-4.36,3.6);
 for(const hero of heroes){
  current=hero;
  for(const [speed,attack,phase] of [[0,0,0],[1,0,pi/2],[1,0,1.5*pi],[0,.18,0],[0,.28,0]]){
   for(let i=0;i<36;i++){
    hero.root.rotation.y=i*turn/36;
    game.t=11;game.run=speed;game.cast=attack;open.gait=phase;
    animate(1/60);hero.root.updateMatrixWorld(true);
    const low=clearance(hero.elbows[1],p=>p.x+4.78);
    check(low>=-.001,'wall contact '+[hero.id,i,speed,attack,phase,low]);stats.grip++
   }
  }
 }
 current=h;
 function dash(x,z,dx,dz){
  place(x,z);walk.set(dx,0,dz);dashDir.copy(walk);game.sprint=.19;
  for(let i=0;i<60;i++){move(1/60);game.sprint=Math.max(0,game.sprint-1/60)}
 }
 dash(0,181,1,0);check(pos.x>.98&&pos.x<1.05,'south bridge rail');
 dash(8,-94,0,-1);check(pos.z>=-94.72&&pos.z<-94.65,'forest bridge rail');
 dash(-4,11,1,0);check(pos.x>=-3.14&&pos.x<-3.08,'pier');
 dash(5.6,178.5,0,1);check(pos.z<180.49&&pos.z>180.34,'wheel support');
 dash(-3,3,-1,0);check(pos.x>=-4.361&&pos.x<-4.2,'house wall');
 dash(0,178,0,1);check(pos.z>184,'bridge path');
 place(0,-19);flight=1;vertical=7.45;
 let highest=0;
 for(let i=0;i<60;i++){move(1/60);highest=Math.max(highest,pos.y-floorAt(0,-19))}
 check(highest>1&&highest<=1.32&&!flight,'jump under arch');
 place(-4,0);
 const npc=actors.get('q0').position;
 pos.copy(npc);resolve(pos,bodyRadius);scan();
 check(dist(pos,npc)>.75&&active?.id==='q0','resident interaction');
 for(const [i,[x,z]] of caves.entries()){
  place(x,z+3);walk.set(0,0,-1);
  for(let n=0;n<85;n++){move(1/60);scan()}
  check(active?.id==='c'+i&&dist(pos,actors.get('c'+i).position)>.8,'cave '+i);
  stats.caves++
 }
 // The north pass must stay above the previous shoreline.
 for(let z=-114;z>=-211;z--){
  const x=road(z);
  place(x,z);
  check(pos.y>.44&&Math.hypot(pos.x-x,pos.z-z)<.5,'north road '+z)
 }
 // Check the new headlands outside the old shoreline as well as the forest.
 const outerSite=p=>p.kind==='chest'&&Number(p.id.slice(1))>=65||
  p.kind==='view'&&Number(p.id.slice(1))>=20;
 // Flood the ground mesh from one starting point on each side of the ferry.
 // Ignore props here. Interaction and solid-body checks run separately below.
 const connected=new Set(),queue=[];
 function join(x,z,y){
  if(Math.abs(x)>westEast||z<northLimit||z>southLimit)return;
  const key=x*pathStride+z;
  if(connected.has(key))return;
  const h=floorAt(x,z);
  if(h<=.02||Math.abs(y-h)>1.1)return;
  connected.add(key);queue.push([x,z,h])
 }
 for(const z of [6,62])join(0,z,floorAt(0,z));
 for(let i=0;i<queue.length;i++){
  const [x,z,h]=queue[i];
  join(x+1,z,h);join(x-1,z,h);join(x,z+1,h);join(x,z-1,h)
 }
 for(const p of points.filter(p=>p.zone===8||outerSite(p))){
  check(connected.has(Math.round(p.x)*pathStride+Math.round(p.z)),'isolated site '+p.id);
  place(p.x,p.z);
  check(pos.y>.25&&dist(pos,p)<1.7,'site '+p.id);
  check(!obstacles.some(o=>pos.y<o.top&&!(pos.y+bodyHeight<=o.bottom)&&
   gapSq(p.x,p.z,o)<(bodyRadius+o.r)**2),'site in scenery '+p.id);
  if(p.kind==='beacon'){
   place(p.x,p.z+1.2);
   check(pos.y>.45&&dist(pos,p)<1.7,'north landing '+p.id)
  }
  if(p.zone===8)stats.north++;
  else stats.outer++
 }
 check(stats.north>=26&&stats.outer>=14,'missing forest or headland sites');
 // The low camera on the west bank should see the player's boots.
 place(-.66,-161);s.zoom=open.zoom=open.distance=4.89;
 game.viewTilt=tilt=.12;yaw=game.viewYaw=-1.43;
 cameraStep(1/60);
 const ray=vec().subVectors(camera.position,pos);
 for(let i=1;i<40;i++){
  const k=i/40;
  check(pos.y+ray.y*k+.12*(1-k)>=floorAt(pos.x+ray.x*k,pos.z+ray.z*k),'lake sightline')
 }
 // A trail marker in front of the avatar fades, then reappears beside it.
 place(1.61,-199);s.zoom=open.zoom=open.distance=7;
 game.viewTilt=tilt=0;yaw=game.viewYaw=0;
 open.guide.visible=true;
 open.guide.position.copy(pos).add(vec(0,1.55,3));
 cameraStep(1/60);check(open.guide.material.opacity<.01,'marker obscures hero');
 open.guide.position.x+=2;
 cameraStep(1/60);check(open.guide.material.opacity>.99,'marker remains faded');
 open.guide.visible=false;s.zoom=open.zoom=7.8;
 const headland=byId.get('v21');
 place(headland.x,headland.z);persist();
 const restored=loadWorld();
 check(restored.x< -47&&dist(restored,pos)<.01,'headland save outside old map');
 // Foliage colours and elevation should blend across the old region cuts.
 for(const [,,z] of bands){
  if(z===33)continue; // ocean crossing
  for(let x=-60;x<=60;x+=4){
   const tint=offset=>mixed(new T.Color(),botanics,latitude(x,z+offset));
   const a=tint(.01),b=tint(-.01);
   check(Math.hypot(a.r-b.r,a.g-b.g,a.b-b.b)<.01,'abrupt biome at '+[x,z]);
   check(Math.abs(height(x,z+.01)-height(x,z-.01))<.2,'terrain seam at '+[x,z])
  }
 }
 for(const [x,z] of [[-4.36,3.6],[-4.36,3],[0,-19],[7,.37],[1.036,181],[-3.104,11],[-4.12,15.86],
   [8,-94.708],[-24,-16.16],[5.6,180.44],[-15,12.1],[0,6],[-1.036,187],[-9,102.49],[-24,69],
   [-3,-130],[-17,-161],[7,-145],[-5,-186],[0,-191],[0,-205],[-10,-34],[-4,-107]]){
  place(x,z);
  for(const t of [-.22,.35,.97])for(let i=0;i<48;i++){
   game.viewTilt=tilt=t;yaw=game.viewYaw=i*turn/48;cameraStep(1/60);
   const p=camera.position,label='camera '+[x,z,t,i];
   check(p.y>floorAt(p.x,p.z)+.16,label+' terrain');
   check(Math.hypot(dist(p,pos),Math.max(0,p.y-pos.y-2.2))>.45,label+' head');
   for(const o of obstacles){
    if(p.y>o.top+.12||p.y<o.bottom-.12)continue;
    const dx=Math.max(0,Math.abs(p.x-o.x)-(o.hx||0)),dz=Math.max(0,Math.abs(p.z-o.z)-(o.hz||0));
    check(dx*dx+dz*dz>=(o.r+.12)**2,label+' obstacle')
   }
   stats.camera++
  }
 }
 return stats
}

(async()=>{
 const browser=await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL||'msedge',args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
 try{
  const page=await browser.newPage({viewport:{width:1000,height:660}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))});
  const file=path.resolve(__dirname,'../../web/tides/index.html');
  const html=fs.readFileSync(file,'utf8'),anchor=' return {frameShot,stopShot,indoor,roomStep,init,';
  assert.ok(html.includes(anchor));
  const body=html.replace(anchor,()=>' window.inspectScene='+inspectScene.toString()+';\n'+anchor);
  await page.route('**/index.html*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body}));
  await page.goto(pathToFileURL(file).href+'#horizon');
  await page.waitForSelector('#rose');
  const stats=await page.evaluate(()=>window.inspectScene());
  assert.deepEqual(errors,[]);
  console.log('PASS Glimmer clipping',stats)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
