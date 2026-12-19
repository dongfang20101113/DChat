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
 try{
  await p.goto(url);await p.waitForSelector('.member.selected');
  await visit('camp');await option('星雨');
  for(const i of [0,1,2,3,4,5,6,7]){
   if(i){
    if(i===6&&!(await p.innerText('#dust')).includes('夜')){
     await visit('camp');await option('入夜')
    }
    await key('v');await click('[data-event="'+i+'"]');await option('接受')
   }
   await wait(80);
   const ev=(await state()).event;assert.equal(ev.id,i);await shot('evt'+i);
   switch(i){
    case 0: await visit('star');await p.reload();await p.waitForSelector('.member.selected');assert.equal((await state()).event.index,1);await visit('fall');break;
    case 1: await visit('npc');await option('收下');await visit('b');await option('交付');break;
    case 2: await visit('herb');await visit('bud');break;
    case 3:case 7:
     await visit(i===3?'raid':'rift');await p.mouse.move(980,530);await p.mouse.down();
     for(let n=0;n<58&&(await state()).fight;n++){
      await key(String(n%3+1));await key('e');await wait(180);await key('q');await wait(200)
     }
     await p.mouse.up();assert.equal((await state()).fight,null);
     if(i===7)await visit('rift');
     break;
    case 4: await visit('rune');await visit('dig');break;
    case 5: for(const k of ['1','2','3']){await key(k);await visit('rune')}break;
    case 6: await visit('south');await visit('north');break
   }
   assert.equal((await state()).events[i],1);console.log('event ok',i,(await state()).dust)
  }
  await p.reload();await p.waitForSelector('.member.selected');assert.ok((await state()).events.every(x=>x===1));
  assert.deepEqual(errors,[]);console.log('PASS eight events and event reload')
 }catch(e){
  console.log('failure',await p.innerText('body'),await state(),errors);await shot('failureEvent');throw e
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
