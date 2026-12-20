const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const url=process.env.HORIZON_URL||require('node:url').pathToFileURL(path.resolve(__dirname,'../../web/tides/index.html')).href+'#horizon';
(async()=>{
 const b=await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL||'msedge',args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
 const p=await b.newPage({viewport:{width:1920,height:1080}}),errors=[];
 const key=k=>p.keyboard.press(k),wait=t=>p.waitForTimeout(t),read=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('dchat.horizon.v1')));
 const shot=async n=>{if(process.env.TIDES_SHOTS)await p.screenshot({path:path.join(process.env.TIDES_SHOTS,'Shore-'+n+'.jpg'),quality:91})};
 const option=label=>p.locator('#options button').filter({hasText:label}).first().click();
 p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text().slice(0,180))});
 p.setDefaultTimeout(4000);
 async function reach(name,auto=true){
  if(auto){await key('j');await option('跟随光灵')}
  await p.waitForFunction(name=>!document.getElementById('action').hidden&&document.getElementById('action').textContent.includes(name),name,{timeout:28000});
  await wait(270);console.log('reached',name,await p.innerText('#area'));await shot(name)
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
   window.framesSouth=[];
   let last;
   function tick(t){
    if(document.getElementById('ui')?.hidden===false&&document.querySelector('#rose')&&t>1700){
     if(last)framesSouth.push(t-last);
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
  await key('q');await wait(180);
  assert.doesNotMatch(await p.innerText('#goal'),/风笺港的家书/);
  await key('j');await option('去南侧渡口');await reach('渡船',false);await key('f');await option('扬帆');
  await wait(500);assert.equal(await p.innerText('#area'),'晞盐海湾');
  await key('m');await option('彼岸大陆');await shot('map');await option('传送 · 风笺港');
  await wait(300);assert.equal((await read()).step,0);
  // A previously completed v1 save has neither southern chapter state nor a ferry flag.
  const done=Object.fromEntries('b0 letter log lamp draft mold leaf pool heart end mail vault'.split(' ').map(id=>[id,true]));
  await stage({...old,done,step:6,choice:1,legacy:1,party:5,rank:3});
  await reach('渡船');await key('f');await option('扬帆');await wait(450);
  await speak('沅七');
  await activate('盐壳','01');await option('收录见闻');
  await speak('过秤簿');await speak('祝枝','带铜铃');
  await reload();assert.equal((await read()).bell,1);assert.equal(await p.innerText('#area'),'赭铃台地');
  await activate('分风架','210');await option('收录见闻');
  await speak('逆向路碑','拓下');await speak('谷雨');
  await activate('镜轴','102');await p.waitForSelector('#boss');await shot('boss');
  await p.mouse.move(920,500);await p.mouse.down();
  for(let j=0;j<70&&!(await read()).done.warden;j++){
   await key(String(1+j%5));await key('e');await wait(160);await key('q');await wait(220)
  }
  await p.mouse.up();await p.evaluate(()=>document.exitPointerLock());await wait(200);
  assert.ok((await read()).done.warden);await option('去见抄信人');
  console.log('Plateau',await p.evaluate(()=>{
   const sorted=framesSouth.slice().sort((a,b)=>a-b);
   const gl=document.querySelector('#sea').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');
   return {gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),frames:sorted.length,
    fps:1000*sorted.length/sorted.reduce((a,b)=>a+b,0),p95:sorted[Math.floor(.95*sorted.length)],over50:sorted.filter(t=>t>50).length}
  }));
  const fork=await read();
  for(const [i,label,title] of [[1,'留在塔上','纸上的满月'],[2,'一起乘船','敲门三次']]){
   if(i===2)await stage({...fork,legacy:2,choice:2,bell:2});
   await speak('晚汐',label);await speak('家书');await wait(300);
   assert.ok((await p.innerText('#title')).includes(title));await shot('ending'+i);await option('继续漫游');
   await reload();const state=await read();assert.ok(state.done.threshold);assert.equal(state.answer,i);
   assert.equal(await p.innerText('#area'),'微光岛');
   await key('j');await option('回顾彼岸结局');await option('继续漫游')
  }
  for(const [i,n,site] of [[15,'盐工','盐晶窟'],[16,'铜铃匠','千层晚照'],[17,'织星人','倒悬月湖']]){
   await key('j');await option(n);await reach(n,false);await key('f');await option('接受委托');
   await reach(site,false);await key('f');await wait(260);
   await key('j');await option(n);await reach(n,false);await key('f');await option('交给委托人');await option('收好回礼');
   assert.ok((await read()).done['q'+i])
  }
  assert.deepEqual(errors,[]);console.log('PASS Far Shore')
 }catch(e){await shot('error');console.log('error',errors,await p.innerText('body'),await read());throw e}
 finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
