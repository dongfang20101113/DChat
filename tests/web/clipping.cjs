// Run the real single-file game with a test-only entry point in an isolated page.
// No instrumentation, test saves or model data are shipped in the game.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');

function inspectScene(){
 const check=(ok,label)=>{if(!ok)throw Error(label)};
 const stats={boots:0,grip:0,caves:0,camera:0};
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
 for(const [x,z] of [[-4.36,3.6],[-4.36,3],[0,-19],[7,.37],[1.036,181],[-3.104,11],[-4.12,15.86],
   [8,-94.708],[-24,-16.16],[5.6,180.44],[-15,12.1],[0,6],[-1.036,187],[-9,102.49],[-24,69]]){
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
