// Two real WebGL clients and authoritative snapshots. Only uses isolated QA.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const host=new URL(process.env.DCHAT_TEST_ORIGIN);
assert.equal(host.hostname,'127.0.0.1');
async function until(predicate,what){
  const deadline=Date.now()+8500;
  while(!predicate()){
    if(Date.now()>deadline)throw Error(what);
    await new Promise(r=>setTimeout(r,50));
  }
}
(async()=>{
  const browser=await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL||undefined,
    args:['--enable-unsafe-swiftshader','--disable-background-timer-throttling']});
  const errors=[];
  try{
    async function open(){
      const p=await browser.newPage({baseURL:host.origin,viewport:{width:800,height:560}});
      p.setDefaultTimeout(12000);
      p.on('pageerror',e=>errors.push(e.message));
      p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,100))});
      const frames=[];
      p.on('websocket',ws=>{
        assert.ok(ws.url().endsWith('/arena/ws'));
        ws.on('framereceived',e=>frames.push(JSON.parse(e.payload)));
      });
      await p.goto('/arena');
      await p.waitForSelector('#start:enabled');
      await p.click('#quality');
      return {p,frames};
    }
    const a=await open(),b=await open();
    await a.p.bringToFront();
    await a.p.locator('#sens').press('ArrowRight');
    assert.equal(await a.p.innerText('#value'),'1.05×');
    await a.p.click('#create');
    await a.p.waitForSelector('#hud');
    const code=new URL(a.p.url()).hash.slice(1);
    assert.match(code,/^[0-9A-Z]{6}$/);
    await b.p.bringToFront();
    await b.p.fill('#code',code);
    await b.p.click('#join');await b.p.waitForSelector('#hud');
    const first=b.frames[0],id=first.id;
    assert.notEqual(id,a.frames[0].id);
    await until(()=>a.frames.some(f=>f.players[id][7]),'second player not visible');
    // Inspection temporarily clears the crosshair. Aiming takes priority.
    await b.p.keyboard.down('KeyF');
    // The reticle is drawn by pseudo-elements on a zero-size anchor.
    await b.p.waitForSelector('#aim[hidden]',{state:'attached'});
    await b.p.mouse.down({button:'right'});
    await b.p.waitForSelector('#aim:not([hidden])',{state:'attached'});
    await b.p.keyboard.up('KeyF');
    await b.p.mouse.up({button:'right'});
    await b.p.keyboard.down('KeyA');
    await until(()=>a.frames.some(f=>Math.abs(f.players[id][0]-first.players[id][0])>.4),'movement missing');
    await b.p.keyboard.up('KeyA');
    await b.p.keyboard.press('Space');
    await until(()=>a.frames.some(f=>f.players[id][2]>.1),'jump missing');
    await b.p.mouse.click(398,278);
    await until(()=>a.frames.some(f=>f.players[id][8]>0),'shot missing');
    await b.p.keyboard.press('r');
    await until(()=>a.frames.some(f=>f.players[id][12]>0),'reload missing');
    await b.p.keyboard.press('2');
    await until(()=>a.frames.some(f=>f.players[id][14]===1),'swap missing');
    await b.p.keyboard.down('Tab');await b.p.waitForSelector('#scores .me');await b.p.keyboard.up('Tab');
    await b.p.keyboard.press('p');await b.p.click('#leave');
    await until(()=>!a.frames.at(-1).players[id][7],'slot not released');
    assert.ok(a.frames.some(f=>f.players.slice(2).some((o,i)=>Math.abs(o[0]-first.players[i+2][0])>.1)));
    await b.p.setViewportSize({width:375,height:740});
    assert.ok(await b.p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await b.p.click('#quick');await b.p.waitForSelector('#hud');
    assert.equal(new URL(b.p.url()).hash,'#PORT07');
    assert.equal(b.frames.at(-1).players.filter(o=>o[7]).length,1);
    assert.deepEqual(errors,[]);
    console.log('2 WebGL clients: join, movement, jump, shot, reload, weapons, bot fill, scoreboard, quick match and room isolation passed');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
