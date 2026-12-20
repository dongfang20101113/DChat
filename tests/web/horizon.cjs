const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const url=process.env.HORIZON_URL||require('node:url').pathToFileURL(path.resolve(__dirname,'../../web/tides/index.html')).href+'#horizon';
(async()=>{
 const b=await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL||'msedge',args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
 const p=await b.newPage({viewport:{width:1920,height:1080}}),errors=[];
 const key=k=>p.keyboard.press(k),wait=t=>p.waitForTimeout(t),read=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('dchat.horizon.v1')));
 const shot=async n=>{if(process.env.TIDES_SHOTS)await p.screenshot({path:path.join(process.env.TIDES_SHOTS,'Horizon-'+n+'.jpg'),quality:91})};
 const option=label=>p.locator('#options button').filter({hasText:label}).first().click();
 p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text().slice(0,180))});
 p.setDefaultTimeout(4000);
 async function reach(name,auto=true){
  if(auto){await key('j');await option('跟随光灵')}
  await p.waitForFunction(name=>!document.getElementById('action').hidden&&document.getElementById('action').textContent.includes(name),name,{timeout:16500});
  await wait(270);console.log('reached',name,await p.innerText('#area'));await shot(name)
 }
 try{
  await p.goto(url);await p.waitForSelector('#rose');await wait(860);
  await p.evaluate(()=>{
   window.samples=[];window.states=new Set();let last=0;
   function tick(t){
    if(!document.querySelector('#ui').hidden){
     if(last&&t>last)samples.push(t-last);
     states.add(document.querySelector('#dust').textContent.split('　')[0]);last=t
    }else last=0;
    requestAnimationFrame(tick)
   }requestAnimationFrame(tick)
  });
  await shot('port');await key('m');await option('全图');await shot('map');await key('Escape');
  await reach('阿棠');await key('f');await option('寻找日晷');
  await reach('日晷',false);await key('r');await option('继续探索');
  await reach('逆风');await key('c');await key('r');await option('继续探索');
  await wait(950);await shot('air');
  await reach('眠枝');await key('c');await key('r');await option('继续探索');
  assert.equal((await read()).party,5);
  console.log(await p.evaluate(()=>{
   const f=samples.slice(20).sort((a,b)=>a-b),gl=document.querySelector('#sea').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');
   return {gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),frames:f.length,fps:1000*f.length/f.reduce((a,b)=>a+b),p95:f[Math.floor(f.length*.95)],over50:f.filter(n=>n>50).length,states:[...states]}
  }));
  await p.reload();await p.waitForSelector('#rose');assert.equal((await read()).step,4);
  await reach('织光');for(const k of ['c','r','c','r','c','r'])await key(k);
  await p.waitForSelector('#boss');await shot('battle');
  await p.mouse.move(920,500);await p.mouse.down();
  for(let j=0;j<54&&!(await read()).done.heart;j++){
   await key(String(1+j%5));await key('e');await wait(160);await key('q');await wait(220)
  }
  await p.mouse.up();assert.ok((await read()).done.heart);
  await reach('归航星盘');await key('f');await option('海面');await shot('ending');await option('继续漫游');
  await key('m');await option('传送 · 风笺港');await wait(500);
  assert.equal((await read()).step,6);assert.equal(await p.innerText('#area'),'微光岛');
  assert.deepEqual(errors,[]);console.log('PASS Horizon')
 }catch(e){await shot('error');console.log('error',errors,await p.innerText('body'),await read());throw e}
 finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
