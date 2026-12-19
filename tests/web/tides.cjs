// Real-input smoke test. Inspect the public HUD and persisted save without editing either.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const url=process.env.TIDES_URL||require('node:url').pathToFileURL(path.resolve(__dirname,'../../web/tides/index.html')).href;
const folder=process.env.TIDES_SHOTS;
(async()=>{
 const browser=await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL||'msedge',args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
 const p=await browser.newPage({viewport:{width:1920,height:1080}}),errors=[];
 p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
 p.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text().slice(0,200))});
 p.on('request',r=>{if(r.url()!==url&&!r.url().startsWith('data:'))errors.push(r.url().slice(0,120))});
 const shot=async n=>{if(folder)await p.screenshot({path:path.join(folder,'Tides-'+n+'.jpg'),quality:90})};
 const wait=ms=>p.waitForTimeout(ms),key=k=>p.keyboard.press(k),click=k=>p.click(k,{timeout:3500});
 const option=label=>p.locator('#options button').filter({hasText:label}).first().click({timeout:3800});
 const state=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('dchat.tides.v1')));
 async function visit(id){
  await key('m');const b=p.locator('[data-point="'+id+'"]');
  const who=await b.getAttribute('title',{timeout:3000});
  await b.click({timeout:3000});
  await p.waitForFunction(name=>!document.querySelector('#action').hidden&&document.querySelector('#action').innerText.includes(name),who,{timeout:9000});
  await key('f');await wait(65)
 }
 async function combat(){
  await option('迎战');await wait(180);
  if(await p.locator('#boss').isVisible())await shot('boss'+(await state()).zone);
  await p.mouse.move(960,560);await p.mouse.down();
  for(let n=0;n<70;n++){
   if(!(await state()).fight)break;
   await key(String(n%3+1));await key('e');await wait(170);if(n%3!==0)await key('q');await wait(210)
  }
  await p.mouse.up();assert.equal((await state()).fight,null)
 }
 try{
  await p.goto(url);await p.waitForSelector('.member.selected',{timeout:4000});
  await p.evaluate(()=>{
   window.series=[];window.labelsSeen=new Set();
   let last=0;
   function measure(t){
    if(last&&t>last)series.push(t-last);last=t;
    document.querySelectorAll('.reaction:not([hidden])').forEach(el=>labelsSeen.add(el.textContent));requestAnimationFrame(measure)
   }requestAnimationFrame(measure)
  });
  for(let i=0;i<3;i++){
   if(i){await key('m');await click('[data-zone="'+i+'"]');await wait(390)}
   console.log('zone',i);assert.equal((await state()).zone,i);await shot('zone'+i);
   for(const id of ['a','b']){
    await visit(id);await option('接受');
    await visit(id==='a'?'itemA':'itemB');await option('带回');
    await visit(id);await option('交付');
    assert.equal((await state()).side[i*2+Number(id==='b')],3);console.log('side',i,id)
   }
   await visit('box');assert.equal((await state()).chest[i],true);
   await visit('npc');await shot('story'+i);await option('出发');
   await visit('memory');await combat();assert.equal((await state()).step,i*4+2);
   await visit('arena');await combat();assert.equal((await state()).step,i*4+3);
   await visit('npc');
   if(i<2){
    await option('点亮');await visit('camp');await option('祈愿');assert.equal((await state()).party,4+i);await key(String(i+4))
   }else{
    await option('还给');await shot('end1');assert.equal((await state()).ending,1);
    await option('重访');await option('刻入');await shot('end2');assert.equal((await state()).ending,2);
    await option('留在')
   }
  }
  const stats=await p.evaluate(()=>{
   const f=series.slice(40).sort((a,b)=>a-b),gl=document.querySelector('canvas').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');
   return {renderer:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),labels:[...labelsSeen],frames:f.length,fps:1000*f.length/f.reduce((a,b)=>a+b),p95:f[Math.floor(.95*f.length)],over50:f.filter(x=>x>50).length}
  });
  console.log(stats);
  assert.ok(stats.labels.includes('蒸发 ×2')&&stats.labels.includes('扩散'));
  await click('#prefs');await option('音效');await option('保存');
  await p.reload();await p.waitForSelector('.member.selected',{timeout:4500});
  const a=await state();assert.equal(a.step,12);assert.equal(a.party,5);assert.equal(a.sound,false);
  assert.ok(a.side.every(x=>x===3));assert.equal(a.zone,2);
  for(let j=1;j<=5;j++){await key(String(j));await wait(60);assert.equal(await p.innerText('.selected kbd'),String(j))}
  await key('m');await click('[data-zone="0"]');await wait(350);
  assert.equal((await state()).zone,0);
  assert.deepEqual(errors,[]);console.log('PASS campaign, branches, saves, travel and console')
 }catch(e){
  console.log('failure',await p.innerText('body'),await state(),errors);await shot('failure');throw e
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
