// A previous-format save starts on the last beacon of the old forest.
// The rest of the journey uses only the shipped game's journal, controls and atlas.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const url=process.env.HORIZON_URL||require('node:url').pathToFileURL(path.resolve(__dirname,'../../web/tides/index.html')).href+'#horizon';
const key='dchat.horizon.v1',output=process.env.TIDES_SHOTS;
(async()=>{
 const b=await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL||'msedge',args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
 const p=await b.newPage({viewport:{width:1920,height:1080}}),errors=[];
 const press=k=>p.keyboard.press(k),wait=t=>p.waitForTimeout(t);
 const read=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
 const click=label=>p.locator('#options button').filter({hasText:label}).first().click();
 const snap=async name=>{if(output)await p.screenshot({path:path.join(output,'North-'+name+'.jpg'),quality:92})};
 p.setDefaultTimeout(7400);
 p.on('pageerror',e=>errors.push(e.message));
 p.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text().slice(0,300))});
 async function reach(name){
  await p.waitForFunction(name=>{
   const action=document.querySelector('#action');
   return !action.hidden&&action.innerText.includes(name)
  },name,{timeout:24000});
  await wait(380);assert.equal(await p.innerText('#area'),'雾杉北境');
  console.log('reached',name);await snap(name);await press('f');await wait(200)
 }
 async function journal(name){
  await press('j');await click(name)
 }
 async function beacon(name,id){
  await journal('跟随林道 · '+name);await reach(name);
  assert.equal((await read()).done[id],true)
 }
 async function commission(name,view,id){
  await journal(name);await reach(name);await click('接受委托');
  await reach(view);await journal(name);await reach(name);await click('交给委托人');
  await click('收好回礼');assert.equal((await read()).done[id],true)
 }
 try{
  await p.goto(url);await p.waitForSelector('#rose');await wait(740);
  await p.evaluate(k=>{
   const data=JSON.parse(localStorage.getItem(k));
   Object.assign(data,{x:0,z:-112.6,time:12,quality:3,step:4,party:5});
   Object.assign(data.done,{letter:true,lamp:true,draft:true,leaf:true,b11:true,x28:true});
   sessionStorage.setItem('northStart',JSON.stringify(data))
  },key);
  await p.addInitScript(k=>{
   const start=sessionStorage.getItem('northStart');
   if(start){sessionStorage.removeItem('northStart');localStorage.setItem(k,start)}
  },key);
  await p.reload();await p.waitForSelector('#rose');await wait(650);
  assert.equal(await p.innerText('#area'),'月眠森林');
  await beacon('松针驿','b22');
  await commission('数枝人','千年灯杉','q22');
  await beacon('栖星湖','b23');
  const sample=await p.evaluate(()=>new Promise(resolve=>{
   const dt=[],gl=document.getElementById('sea').getContext('webgl2');let last;
   function tick(t){
    if(last)dt.push(t-last);last=t;
    if(dt.length<300){requestAnimationFrame(tick);return}
    dt.sort((a,b)=>a-b);
    resolve({fps:300000/dt.reduce((a,b)=>a+b),p95:dt[285],over50:dt.filter(x=>x>50).length,
     size:[gl.drawingBufferWidth,gl.drawingBufferHeight],error:gl.getError(),lost:gl.isContextLost()})
   }
   requestAnimationFrame(tick)
  }));
  console.log('lake',sample);assert.equal(sample.error,0);assert.equal(sample.lost,false);
  await beacon('风梳岭','b24');
  await commission('守雪人','听雪长明','q23');
  await beacon('听雪台','b25');
  await p.reload();await p.waitForSelector('#rose');await wait(810);
  const saved=await read();assert.ok(saved.z< -199&&saved.done.b11&&saved.done.x28&&saved.done.q22&&saved.done.q23&&saved.done.b25);
  await p.setViewportSize({width:375,height:740});
  await press('m');await click(/^雾杉北境$/);
  const visible=await p.locator('#atlas').evaluate(el=>{
   const a=el.getBoundingClientRect(),b=el.closest('article').getBoundingClientRect();
   return a.top>=b.top&&a.bottom<=b.bottom
  });
  assert.ok(visible,'selected area should be in view');await snap('atlas');
  await click('传送 · 沉月庭');await wait(870);assert.equal(await p.innerText('#area'),'月眠森林');
  await press('m');await click('传送 · 栖星湖');await wait(870);assert.equal(await p.innerText('#area'),'雾杉北境');
  await snap('return');assert.deepEqual(errors,[]);console.log('PASS north road, commissions, reload and beacon travel')
 }catch(e){
  const state=await read();console.error(errors,{x:state?.x,z:state?.z,route:state?.route},await p.innerText('body'));
  await snap('error');throw e
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
