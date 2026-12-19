const assert=require('node:assert/strict'),{chromium}=require('playwright');
const {pathToFileURL}=require('node:url'),path=require('node:path');
const url=process.env.ISLAND_URL||pathToFileURL(path.resolve(__dirname,'../../web/glimmer/index.html')).href;
const output=process.env.ISLAND_SHOTS;
(async()=>{
 const browser=await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL||'msedge',
   args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
 try{
 const p=await browser.newPage({viewport:{width:1920,height:1080}});
 const errors=[];
 p.on('request',req=>{if(req.url()!==url&&!req.url().startsWith('data:'))errors.push('Unexpected request '+req.url().slice(0,120))});
 p.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text().slice(0,160))});
 p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
 await p.goto(url);
 await p.waitForSelector('.member.selected');
 const shot=async n=>{if(output)await p.screenshot({path:path.join(output,'Island-'+n+'.jpg'),quality:91})};
 const wait=ms=>p.waitForTimeout(ms),key=k=>p.keyboard.press(k);
 const hud=()=>p.evaluate(()=>document.body.innerText.split('\n').slice(0,6).join('/'));
 const gpu=await p.evaluate(()=>{
   const c=document.querySelector('canvas'),gl=c.getContext('webgl2')||c.getContext('webgl');
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   const samples=[];window.sampleTimes=samples;
   function sample(t){if(samples.length<6000){samples.push(t);requestAnimationFrame(sample)}}
   requestAnimationFrame(sample);
   return [ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown',c.width,c.height]
 });
 console.log(gpu);
 await p.evaluate(()=>{
   window.reactions=new Set();
   const watch=()=>document.querySelectorAll('.reaction:not([hidden])').forEach(el=>window.reactions.add(el.textContent));
   new MutationObserver(watch).observe(document.querySelector('#labels'),{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
 });
 const cooldown=async id=>{
   const label=p.locator('#'+id+' b');
   await label.waitFor({state:'visible'});
   const value=Number(await label.innerText());
   assert.ok(value>0&&value<=({skill:4.2,burst:12,dash:1.45})[id]);
   assert.match(await label.evaluate(el=>el.style.getPropertyValue('--remaining')),/deg$/);
   return value
 };
 await shot('intro');
 // Pan right, restore the original camera and walk towards the first group.
 await p.mouse.move(900,530);await p.mouse.down({button:'right'});
 await p.mouse.move(1050,530,{steps:6});await wait(160);await shot('orbit');
 await p.mouse.move(900,530,{steps:6});await p.mouse.up({button:'right'});
 await p.keyboard.down('w');await wait(480);await p.keyboard.up('w');
 await wait(1140);await key('e');await wait(80);await cooldown('skill');
 await key('2');assert.equal(await p.innerText('#skill b'),'');await key('e');
 await wait(160);await shot('vapor');console.log('combat 1',await hud());
 await p.mouse.down();await wait(1050);await p.mouse.up();
 await key('1');await p.mouse.click(900,530);await wait(500);await key('3');await key('e');
 await wait(250);await shot('wind');
 async function fight(done,limit){
   const begin=Date.now();let i=0;
   await p.mouse.down();
   try{
    while(!await done()){
      if(Date.now()-begin>limit)throw Error('Combat timeout '+await hud());
      await key(String([1,2,3][i%3]));await key('e');await wait(240);
      if(i%2===0)await key('q');
      await wait(410);i++;
    }
   }finally{await p.mouse.up()}
 }
 await fight(async()=>await p.locator('#action').isVisible()||await p.locator('#round').innerText()==='第 3 / 3 波',30000);
 console.log('rest',await hud());
 // Follow the on-screen marker only; no edits to game state or random numbers.
 const found=()=>p.locator('#progress .found').count();
 assert.ok(await found()<3);
 await key('Space');await wait(280);
 await cooldown('dash');
 await shot('dodge');
 for(let i=0;i<175;i++){
  const n=await found();
  if(n===3&&(await p.innerText('#action')).includes('营地祈愿'))break;
  const guide=await p.evaluate(()=>{
    const g=document.querySelector('#guide');
    return [g.hidden,g.querySelector('span').style.transform,g.querySelector('b').textContent]
  });
  if(i%10===0)console.log('navigation',n,guide);
  if(guide[0]){await wait(100);continue}
  const a=Number(guide[1].slice(7,-4));
  const dirs=[];
  if(Math.abs(Math.sin(a))>.39)dirs.push(Math.sin(a)>0?'s':'w');
  if(Math.abs(Math.cos(a))>.39)dirs.push(Math.cos(a)>0?'d':'a');
  for(const k of dirs)await p.keyboard.down(k);
  await wait(156);
  for(const k of dirs)await p.keyboard.up(k);
 }
 assert.equal(await found(),3);
 assert.equal(await p.innerText('#dash b'),'');
 await shot('camp');assert.match(await p.innerText('#action'),/祈愿/);
 await key('f');await wait(300);
 assert.match(await p.innerText('#dust'),/已祈愿/);
 console.log('reward',await p.innerText('#toast'));
 await shot('wish');
 if(await p.locator('.member:visible').count()===4){
  await key('4');assert.match(await p.innerText('.member.selected'),/琥桃/)
 }
 await p.waitForSelector('#boss',{timeout:6500});
 await p.keyboard.down('w');await wait(1260);await p.keyboard.up('w');await shot('boss');
 await fight(()=>p.locator('#outcome').isVisible(),38000);
 const result=await p.innerText('#stats');
 console.log('end',result,errors);
 assert.equal(await p.innerText('#end'),'微光重燃');assert.match(result,/10 \/ 10/);
 await shot('end');
 const frames=await p.evaluate(()=>{
   const t=window.sampleTimes.slice(30),dt=t.slice(1).map((x,i)=>x-t[i]).sort((a,b)=>a-b);
   return {frames:t.length,fps:((t.length-1)*1000/(t.at(-1)-t[0])).toFixed(2),
     p95:dt[Math.floor(dt.length*.95)],over50:dt.filter(v=>v>50).length,max:dt.at(-1)}
 });
 console.log('frame times',frames);
 const reactions=await p.evaluate(()=>[...window.reactions]);
 console.log('reaction labels',reactions);
 assert.ok(reactions.includes('扩散')&&reactions.includes('蒸发 ×2'));
 await p.click('#again');assert.equal(await found(),0);
 assert.equal(await p.locator('.member:visible').count(),3);
 await key('2');assert.match(await p.innerText('.member.selected'),/汐音/);
 await key('q');await wait(120);const before=await cooldown('burst');
 await key('1');assert.equal(await p.innerText('#burst b'),'');
 await key('2');await wait(230);assert.ok(await cooldown('burst')<before);
 assert.deepEqual(errors,[]);console.log('PASS: replay and console clean');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
