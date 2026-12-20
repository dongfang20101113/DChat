// Location fixtures exercise loading the previous save format and its recovery copy.
// The main story test in horizon.cjs always starts with a clean browser.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const url=process.env.HORIZON_URL||require('node:url').pathToFileURL(path.resolve(__dirname,'../../web/tides/index.html')).href+'#horizon';
const key='dchat.horizon.v1',out=process.env.TIDES_SHOTS;
(async()=>{
 const b=await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL||'msedge',args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
 const errors=[];
 try{
 const p=await b.newPage({viewport:{width:1152,height:648}});p.setDefaultTimeout(4800);
 p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text().slice(-200))});
 const press=k=>p.keyboard.press(k),wait=t=>p.waitForTimeout(t),hold=async(k,t)=>{await p.keyboard.down(k);await wait(t);await p.keyboard.up(k)};
 const click=t=>p.locator('#options button').filter({hasText:t}).first().click();
 const shot=async n=>{if(out)await p.screenshot({path:path.join(out,'Echo-'+n+'.jpg'),quality:91})};
 const read=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
 await p.goto(url);await p.waitForSelector('#rose');await wait(780);await shot('port');
 const baseline=await read();delete baseline.controls;
 async function at(x,z,time,yaw=0,extra={}){
  await p.evaluate(({key,fixture})=>{sessionStorage.setItem('echoFixture',JSON.stringify(fixture))},{key,fixture:{...baseline,x,z,time,yaw,...extra}});
  await p.reload();await p.waitForSelector('#rose');await wait(940);
  const s=await read();assert.ok(Math.abs(s.x-x)<.5&&Math.abs(s.z-z)<.5);
 }
 await p.addInitScript(k=>{
  const f=sessionStorage.getItem('echoFixture');
  if(f){sessionStorage.removeItem('echoFixture');localStorage.setItem(k,'broken');localStorage.setItem(k+'.backup',f)}
 },key);
 await p.mouse.click(500,370);
 await p.waitForFunction(()=>!!document.pointerLockElement);
 await p.mouse.move(634,358,{steps:4});await press('Space');await wait(280);assert.match(await p.innerText('#dust'),/跳跃/);
 await press('Space');await wait(120);assert.match(await p.innerText('#dust'),/滑翔/);
 await press('m');await p.waitForFunction(()=>!document.pointerLockElement);await press('Escape');await p.waitForFunction(()=>!!document.pointerLockElement);
 await press('Escape');await click('操作与视角');await p.click('[data-bind=jump]');await press('k');await press('Escape');await wait(130);
 assert.equal((await read()).controls.keys.jump,'KeyK');
 await p.reload();await p.waitForSelector('#rose');await press('k');await wait(200);assert.match(await p.innerText('#dust'),/跳跃/);
 await at(-19,-9,12,-2.11);await press('f');await wait(190);await p.waitForSelector('#snapshot');await p.mouse.wheel(0,600);await wait(530);await shot('summit');
 await at(14,-50,9);await p.keyboard.down('d');await p.waitForFunction(()=>document.getElementById('dust').innerText.includes('攀爬'));await shot('climb');await p.keyboard.up('d');
 await at(-24,-13,78);await hold('w',820);await wait(150);await press('f');await wait(140);assert.ok((await read()).done.c0);await shot('cave');
 await at(1,8,10,Math.PI);await hold('w',1520);await hold('a',630);await shot('shore');
 await at(8,-94,22);await shot('bridge');await hold('d',1350);
 await at(11,-85,10,Math.PI);await shot('spring');
 await at(5.35,1,10);await press('f');await click('进入店里');await wait(400);await shot('shop');await hold('w',740);await press('f');await click('抄下');await hold('s',1100);await press('f');await wait(350);assert.ok((await read()).seen.invoice);
 await p.setViewportSize({width:1920,height:1080});await at(0,-98,47);await shot('grove');
 await p.evaluate(()=>{window.framesLog=[];let last=0;function frame(t){if(last&&t>last)framesLog.push(t-last);last=t;requestAnimationFrame(frame)}requestAnimationFrame(frame)});
 await hold('w',1800);await hold('a',1150);await hold('s',1250);await wait(3050);
 console.log('forest',await p.evaluate(()=>{const a=framesLog.slice(5).sort((a,b)=>a-b);return {width:innerWidth,height:innerHeight,count:a.length,fps:1000*a.length/a.reduce((a,b)=>a+b),p95:a[Math.floor(a.length*.95)]}}));
 await shot('night');await p.setViewportSize({width:375,height:760});await wait(300);await shot('mobile');
 assert.deepEqual(errors,[]);console.log('PASS Echo controls, graphics, interiors and recovery')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
