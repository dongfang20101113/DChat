const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const url=process.env.HORIZON_URL||require('node:url').pathToFileURL(path.resolve(__dirname,'../../web/tides/index.html')).href+'#horizon';
const key='dchat.horizon.v1',out=process.env.TIDES_SHOTS;
(async()=>{
 const b=await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL||'msedge',args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
 const errors=[];
 try{
 const p=await b.newPage({viewport:{width:1000,height:660}});p.setDefaultTimeout(4800);
 p.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});p.on('console',m=>{if(['error','warning'].includes(m.type())){errors.push(m.text().slice(-200));console.log(m.text().slice(0,580))}});
 const press=k=>p.keyboard.press(k),wait=t=>p.waitForTimeout(t);

 const shot=async n=>{if(out)await p.screenshot({path:path.join(out,'Sculpt-'+n+'.jpg'),quality:91})};
 const read=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
 await p.goto(url);await p.waitForSelector('#rose');await wait(780);
 // A recovered save provides access to all outfits without changing a live save.
 const baseline=await read();delete baseline.controls;
 async function at(x,z,time,yaw=0,extra={}){
  await p.evaluate(fixture=>{sessionStorage.setItem('echoFixture',JSON.stringify(fixture))},{...baseline,x,z,time,yaw,...extra});
  await p.reload();await p.waitForSelector('#rose');await wait(940);
  const s=await read();assert.ok(Math.abs(s.x-x)<.5&&Math.abs(s.z-z)<.5);
 }
 await p.addInitScript(k=>{
  const f=sessionStorage.getItem('echoFixture');
  if(f){sessionStorage.removeItem('echoFixture');localStorage.setItem(k,'broken');localStorage.setItem(k+'.backup',f)}
 },key);
 await at(0,6,19,0,{zoom:3,unit:0,party:5});
 const portraits=await p.locator('#squad img').evaluateAll(images=>images.map(img=>{
  if(!img.complete||img.naturalWidth!==112)throw Error('Portrait not ready');
  return img.src
 }));
 assert.equal(portraits.length,5);
 assert.equal(new Set(portraits).size,5);
 const lens=p.locator('#portraitLens'),mood=p.locator('#portraitMood');
 async function exportPhoto(name){
  const ready=p.waitForEvent('download');await p.click('#snapshot');
  const file=await ready;
  assert.equal(await file.failure(),null);
  const chunks=[];
  for await(const chunk of await file.createReadStream())chunks.push(chunk);
  const png=Buffer.concat(chunks).toString('base64');
  const result=await p.evaluate(async data=>{
   const img=new Image();img.src='data:image/png;base64,'+data;
   await img.decode();
   // The lens centres the head. Count the dark, warm mouth interior
   // in the rendered crop to catch a missing morph or a blank canvas.
   const crop=document.createElement('canvas');crop.width=80;crop.height=70;
   const ctx=crop.getContext('2d');ctx.drawImage(img,460,378,80,70,0,0,80,70);
   const rgba=ctx.getImageData(0,0,80,70).data;
   let ink=0;
   for(let i=0;i<rgba.length;i+=4){
    if(rgba[i]>rgba[i+1]+22&&rgba[i+1]<112&&rgba[i+2]<150&&rgba[i+3]===255)ink++
   }
   return {size:[img.naturalWidth,img.naturalHeight],ink}
  },png);
  assert.deepEqual(result.size,[1000,660],name);
  return result.ink
 }
 const distance=(await read()).zoom;
 for(const [i,name] of ['绯梨','汐音','青芒','琥桃','霁舟'].entries()){
  await press(String(i+1));await wait(340);
  assert.ok((await p.innerText('#squad .selected')).includes(name));
  await shot('member'+i);
  await press('p');assert.equal(await mood.isVisible(),false);
  await lens.click();await wait(830);
  assert.equal(await mood.innerText(),'神态 · 自然');
  await shot('portrait'+i);
  const resting=await exportPhoto(name);
  await mood.click();await wait(465);
  assert.equal(await mood.innerText(),'神态 · 欢笑');
  await shot('laugh'+i);
  const smiling=await exportPhoto(name);
  assert.ok(smiling>resting+120,name+' mouth pixels '+resting+' -> '+smiling);
  if(!i)for(const next of ['专注','远望','自然']){
   await mood.click();await wait(500);
   assert.equal(await mood.innerText(),'神态 · '+next);
   await shot('expression-'+next)
  }
  await p.click('#returnPhoto');await wait(320);
  assert.equal(await lens.count(),0);assert.equal(await mood.count(),0)
 }
 await press('1');await p.keyboard.down('s');
 try{
  await wait(410);await shot('stride');
  await press('Space');await wait(220);assert.match(await p.innerText('#dust'),/跳跃/);
  await shot('jump')
 }finally{await p.keyboard.up('s')}
 await wait(1350);
 await press('p');await p.waitForSelector('#snapshot');
 await lens.click();await wait(760);
 assert.equal(await lens.getAttribute('aria-pressed'),'true');
 await shot('portrait');
 await p.mouse.move(454,272);await p.mouse.wheel(0,240);await wait(450);
 await lens.click();
 assert.equal(await lens.getAttribute('aria-pressed'),'false');
 assert.equal(await mood.isVisible(),false);
 await lens.click();await wait(760);
 const download=p.waitForEvent('download');await p.click('#snapshot');
 const photo=await download;assert.equal(await photo.failure(),null);
 assert.match(photo.suggestedFilename(),/\.png$/i);
 await press('Escape');await p.waitForSelector('#snapshot',{state:'detached'});
 assert.equal(await lens.count(),0);
 await wait(950);assert.equal((await read()).zoom,distance);
 await p.setViewportSize({width:375,height:760});await press('p');
 assert.equal(await lens.getAttribute('aria-pressed'),'false');
 await lens.click();await wait(740);await shot('portrait-mobile');
 const a=await lens.boundingBox(),bSave=await p.locator('#snapshot').boundingBox();
 assert.ok(a.y+a.height<bSave.y);
 const m=await mood.boundingBox();
 assert.ok(a.x+a.width<m.x&&m.x+m.width<=375&&m.y+m.height<bSave.y);
 await mood.click();await wait(400);await shot('laugh-mobile');
 await p.click('#returnPhoto');assert.equal(await lens.count(),0);assert.equal(await mood.count(),0);
 assert.deepEqual(errors,[]);console.log('PASS portraits, expression renders, team switching, jump, close-ups and photo export')}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1})
