const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const url=process.env.HORIZON_URL||require('node:url').pathToFileURL(path.resolve(__dirname,'../../web/tides/index.html')).href+'#horizon';
(async()=>{
 const b=await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL||'msedge',args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
 const p=await b.newPage({viewport:{width:1920,height:1080}}),errors=[];
 const key=k=>p.keyboard.press(k),wait=t=>p.waitForTimeout(t),read=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('dchat.horizon.v1')));
 const shot=async n=>{if(process.env.TIDES_SHOTS)await p.screenshot({path:path.join(process.env.TIDES_SHOTS,'Southbound-'+n+'.jpg'),quality:91})};
 const option=label=>p.locator('#options button').filter({hasText:label}).first().click();
 p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text().slice(0,180))});
 p.setDefaultTimeout(6700);
 async function reach(name,auto=true){
  if(auto){await key('j');await option('跟随光灵')}
  await p.waitForFunction(name=>!document.getElementById('action').hidden&&document.getElementById('action').textContent.includes(name),name,{timeout:47000});
  await wait(325);console.log('reached',name,await p.innerText('#area'));await shot(name)
 }
 const speak=async(name,pick='收录见闻')=>{
  await reach(name);await key('f');await option('听下去');await option(pick)
 };
 async function activate(name,seq){
  await reach(name);
  let power=(await read()).power;
  for(const v of seq){
   while(power!==+v){await key('r');power=(power+1)%3}
   await key('e');await wait(105)
  }
 }
 const reload=async()=>{await p.reload();await p.waitForSelector('#rose');await wait(550)};
 const stage=async state=>{
  await p.evaluate(state=>sessionStorage.setItem('fixture',JSON.stringify(state)),state);
  await reload()
 };
 try{
  await p.addInitScript(()=>{
   window.framesDelta=[];
   let last;
   function tick(t){
    if(document.getElementById('ui')?.hidden===false&&document.querySelector('#rose')&&t>1700){
     if(last)framesDelta.push(t-last);
     last=t
    }else last=0;
    requestAnimationFrame(tick)
   }
   requestAnimationFrame(tick);
   const fixture=sessionStorage.getItem('fixture');
   if(fixture){localStorage.setItem('dchat.horizon.v1',fixture);sessionStorage.removeItem('fixture')}
  });
  await p.goto(url);await p.waitForSelector('#rose');await wait(650);
  const old=await read();
  // Version 1 on the day after the old credits: no new keys, no southern beacons.
  const done=Object.fromEntries(('b0 letter log lamp draft mold leaf pool heart end mail vault ferry b12 '+
    'dock salt ledger smith chime rubbing lens warden scribe threshold').split(' ').map(id=>[id,true]));
  const legacy={...old,x:-4,z:7,time:9,done,step:6,choice:1,bell:1,answer:2,legacy:2,party:5,rank:5,zoom:8};
  await stage(legacy);
  await key('j');assert.match(await p.innerText('#title'),/第八章/);
  await option('回响手记');await option('彼岸篇');assert.match(await p.innerText('#title'),/十二双鞋/);
  await option('回顾彼岸结局');assert.match(await p.innerText('#title'),/敲门三次/);
  await option('继续漫游');
  await speak('空邮袋');await option('去极星台');
  await reach('荻生',false);await key('f');await option('听下去');await option('收录见闻');
  await activate('抄纸帘','120');await option('收录见闻');
  await speak('双面邮戳','正刻的邮戳');
  assert.ok(!(await read()).done.stamp);
  await option('反刻的邮戳');await option('收好邮戳');
  await key('j');assert.match(await p.innerText('#title'),/第九章/);
  await option('跟随光灵');
  await p.waitForFunction(()=>document.querySelector('#action')?.textContent.includes('檐叔')&&!document.querySelector('#action').hidden,null,{timeout:15000});
  await wait(300);await key('f');await option('听下去');await option('收录见闻');
  await reload();assert.equal(await p.innerText('#area'),'灯穗泽');
  assert.ok((await read()).done.b19);
  await activate('桥墩','201');await option('收录见闻');
  await speak('窑师');
  const fork=await read();
  assert.ok(fork.done.b17&&fork.done.b18&&fork.done.b19&&fork.done.b20);
  for(const [j,keep,deliver,title] of [[1,'软蜡','点亮渡灯','今夜有船'],[2,'布囊','放飞纸鸢','满天回信']]){
   if(j===2)await stage({...fork,bell:2,answer:1});
   await speak('封泥',keep);await reload();
   assert.equal(await p.innerText('#area'),'青瓷岬');
   assert.equal((await read()).keepsake,j);
   await key('j');assert.match(await p.innerText('#title'),/第十章/);await key('Escape');
   await activate('引潮瓷盘','012');await option('收录见闻');
   await activate('岁轮','2100');await p.waitForSelector('#boss');await shot('boss');
   assert.match(await p.innerText('#goal'),/潮环/);
   if(j===1){await wait(2170);await key('Space');await wait(210);await shot('wave')}
   assert.match(await p.innerText('#bossName'),/岁轮/);
   await p.mouse.move(920,500);await p.mouse.down();
   for(let i=0;i<92&&!(await read()).done.tidewheel;i++){
    await key(String(1+i%5));await key('e');await wait(160);await key('q');await wait(220)
   }
   await p.mouse.up();await p.evaluate(()=>document.exitPointerLock());await wait(200);
   assert.ok((await read()).done.tidewheel);await option('追上送信人');
   await reach('迟禾');await key('f');await option('听下去');
   assert.match(await p.innerText('body'),j===1?/软蜡/:/碎泥/);await option('收录见闻');
   await speak('第一封回信',deliver);await wait(240);
   assert.ok((await p.innerText('#title')).includes(title));await shot('ending'+j);
   await option('继续漫游');await reload();
   const state=await read();assert.ok(state.done.outbox&&state.z>250&&state.done.b21);
   assert.equal(state.dispatch,j);assert.equal(state.answer,3-j);
   await key('j');await option('南境篇');await option('回顾南境结局');
   assert.ok((await p.innerText('#title')).includes(title));
   await option('回雁足渡');await wait(750);await shot('river'+j);
   assert.equal(await p.innerText('#area'),'灯穗泽')
  }
  await wait(5000);
  console.log('River crossing',await p.evaluate(()=>{
   const sorted=framesDelta.slice().sort((a,b)=>a-b);
   const gl=document.querySelector('#sea').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');
   return {gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),frames:sorted.length,
    fps:1000*sorted.length/sorted.reduce((a,b)=>a+b,0),p95:sorted[Math.floor(.95*sorted.length)],over50:sorted.filter(t=>t>50).length}
  }));
  await key('m');await option('南境');await shot('atlas');
  assert.match(await p.innerText('#options'),/青瓷岬/);
  await option('传送 · 听潮窑');await wait(500);
  for(const [i,n,site] of [[20,'窑医','匣钵洞'],[21,'缝帆师','南岬白帆'],[19,'摆渡学徒','渡口烟霞'],[18,'晒纸人','桑皮窟']]){
   await key('j');await option(n);await reach(n,false);await key('f');await option('接受委托');
   await reach(site,false);await key('f');await wait(260);
   await key('j');await option(n);await reach(n,false);await key('f');await option('交给委托人');await option('收好回礼');
   assert.ok((await read()).done['q'+i])
  }
  // A completed save at the new coast must survive a reload on a narrow screen.
  await p.setViewportSize({width:375,height:812});await key('m');await option('传送 · 白帆台');
  await reload();assert.ok((await read()).z>250);
  await key('j');await option('南境篇');await option('第八章');await option('返回手记');
  await option('回顾南境结局');assert.match(await p.innerText('#title'),/满天回信/);
  await shot('narrow');await option('继续漫游');
  assert.deepEqual(errors,[]);console.log('PASS Southbound')
 }catch(e){await shot('error');console.log('error',errors,(await p.innerText('body')).slice(-660),await read());throw e}
 finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
