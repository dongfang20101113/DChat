const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const url=process.env.HORIZON_URL||require('node:url').pathToFileURL(path.resolve(__dirname,'../../web/tides/index.html')).href+'#horizon';
const key='dchat.horizon.v1',out=process.env.TIDES_SHOTS;
(async()=>{
 const b=await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL||'msedge',args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
 const errors=[];
 try{
 const p=await b.newPage({viewport:{width:1920,height:1080}});p.setDefaultTimeout(4800);
 p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});p.on('console',m=>{if(['error','warning'].includes(m.type())){errors.push(m.text().slice(-200));console.log(m.text().slice(0,580))}});
 const press=k=>p.keyboard.press(k),wait=t=>p.waitForTimeout(t);
 const click=t=>p.locator('#options button').filter({hasText:t}).first().click();
 const shot=async n=>{if(out)await p.screenshot({path:path.join(out,'Prism-'+n+'.jpg'),quality:91})};
 const read=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
 await p.goto(url);await p.waitForSelector('#rose');await wait(780);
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

 const mode=async expected=>{
  await press('Escape');
  const line=p.locator('#options button').filter({hasText:'局部光追'});
  assert.match(await line.innerText(),expected);
  await line.click();await click('继续旅程');await wait(375);
 };
 async function benchmark(name){
  await wait(860);
  const result=await p.evaluate(()=>new Promise(resolve=>{
   const t=[],gl=document.querySelector('#sea').getContext('webgl2');
   let prior;
   function frame(now){
    if(prior)t.push(now-prior);
    prior=now;
    if(t.length<300){requestAnimationFrame(frame);return}
    t.sort((a,b)=>a-b);
    const ext=gl.getExtension('WEBGL_debug_renderer_info');
    resolve({gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),size:[gl.drawingBufferWidth,gl.drawingBufferHeight],avgFPS:300000/t.reduce((a,b)=>a+b,0),p95:t[285],over50:t.filter(n=>n>50).length,lost:gl.isContextLost()})
   }
   requestAnimationFrame(frame)
  }));
  console.log(name,result);assert.equal(result.lost,false);await shot(name)
 }
 // Reproduce the browser delivering pointerlockchange before Escape.
 await p.mouse.click(811,450);await p.waitForFunction(()=>!!document.pointerLockElement);
 await p.evaluate(()=>new Promise(resolve=>{
  document.addEventListener('pointerlockchange',()=>{
   window.dispatchEvent(new KeyboardEvent('keydown',{code:'Escape'}));resolve()
  },{once:true});
  document.exitPointerLock()
 }));
 assert.ok(await p.locator('#outcome').isVisible());
 await at(-1,18,14,0,{quality:2,rays:false});
 await benchmark('coast-off');
 await mode(/· 关$/);assert.equal((await read()).rays,true);
 await at(-1,18,14,0,{quality:2,rays:true});
 await benchmark('coast-on');
 await mode(/· 开$/);assert.equal((await read()).rays,null);
 await press('Escape');await click(/^低$/);await click('继续旅程');await wait(400);
 await mode(/自动（关）/);assert.equal((await read()).rays,true);
 await p.reload();await p.waitForSelector('#rose');await wait(700);
 assert.equal((await read()).rays,true);
 await mode(/· 开$/);assert.equal((await read()).rays,false);
 await mode(/· 关$/);assert.equal((await read()).rays,null);
 await at(0,5,90,0,{quality:3,rays:true,unit:1});await wait(2400);await shot('rain');
 await at(-5,-95,9,1.32,{quality:2,rays:true});await benchmark('grove');
 await at(0,130,203,Math.PI,{quality:2,rays:true,party:5});await shot('plateau');
 for(let i=1;i<=5;i++){await press(String(i));await wait(225);assert.equal(await p.innerText('.selected kbd'),String(i))}
 assert.deepEqual(errors,[]);console.log('PASS reflections, profile changes, reload and party')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
