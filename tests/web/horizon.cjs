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
  await p.waitForFunction(name=>!document.getElementById('action').hidden&&document.getElementById('action').textContent.includes(name),name,{timeout:28000});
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
  await reach('阿棠');await key('f');await wait(520);await shot('intro');await option('调查旧灯塔');
  await reach('灯塔航簿',false);await key('f');await option('听下去');await option('收录记忆');
  await reach('日晷');await key('e');await option('继续探索');
  await reach('逆风');await key('r');await key('e');await option('继续探索');
  await wait(950);await shot('air');
  await reach('废村');await key('f');await option('相对合拢');await option('跳过演出');
  await reach('眠枝');await key('r');await key('e');await option('继续探索');
  assert.equal((await read()).party,5);
  console.log(await p.evaluate(()=>{
   const f=samples.slice(20).sort((a,b)=>a-b),gl=document.querySelector('#sea').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');
   return {gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),frames:f.length,fps:1000*f.length/f.reduce((a,b)=>a+b),p95:f[Math.floor(f.length*.95)],over50:f.filter(n=>n>50).length,states:[...states]}
  }));
  await p.reload();await p.waitForSelector('#rose');assert.equal((await read()).step,4);
  await reach('月影石刻');await key('f');
  if(await p.locator('#title').innerText()==='林下的空白'){await option('等候月出');await wait(370);await key('f')}
  await option('树影落在碑背');await option('跳过演出');
  await reach('织光');for(const k of ['r','e','r','e','r','e'])await key(k);
  await p.waitForSelector('#boss');await shot('battle');
  await p.mouse.move(920,500);await p.mouse.down();
  for(let j=0;j<54&&!(await read()).done.heart;j++){
   await key(String(1+j%5));await key('e');await wait(160);await key('q');await wait(220)
  }
  await p.mouse.up();await p.evaluate(()=>document.exitPointerLock());await wait(170);
  if(await p.locator('#outcome').isVisible())await option('继续旅程');assert.ok((await read()).done.heart);
  await reach('归航星盘');await key('f');await option('海面');await shot('ending');await option('追踪彼岸的回信');
  await reach('彼岸的回信',false);await key('f');await option('跳过演出');
  await reach('钟楼地窖');await key('f');await wait(340);
  await p.keyboard.down('w');await wait(785);await p.keyboard.up('w');await shot('vault');await key('f');
  await option('翻到最后');await option('公开失落');await shot('finale');await option('回到风笺港');
  assert.equal((await read()).legacy,1);
  await key('m');await option('传送 · 风笺港');await wait(500);
  assert.equal((await read()).step,6);assert.equal(await p.innerText('#area'),'微光岛');
  assert.deepEqual(errors,[]);console.log('PASS Horizon')
 }catch(e){await shot('error');console.log('error',errors,await p.innerText('body'),await read());throw e}
 finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
