const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL || undefined});
 try{
 const p=await b.newPage({viewport:{width:1000,height:580}});
 p.setDefaultTimeout(4000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(require('node:url').pathToFileURL(require('node:path').resolve(__dirname,'../../miniapps/PulseRange.html')).href);

 await p.locator('#sens').press('ArrowRight');
 assert.equal(await p.innerText('#gain'),'1.05×');
 await p.click('#go');await p.mouse.click(500,290);
 assert.match(await p.innerText('#score'),/100 PT/);

 await p.keyboard.press('p');await p.click('#go');await p.click('#pause');await p.click('#reset');
 await p.keyboard.press('Space');assert.match(await p.innerText('#score'),/100 PT/);
 await p.reload();await p.getByText('跟踪',{exact:true}).click();await p.click('#go');
 await p.mouse.move(500,290);await p.mouse.down();await p.waitForTimeout(350);await p.mouse.up();await p.click('#pause');
 assert.match(await p.innerText('#result'),/\/[2-9]/);
 await p.reload();await p.setViewportSize({width:320,height:540});await p.click('nav button:last-child');await p.click('#go');
 await p.mouse.click(160,270);assert.match(await p.innerText('#score'),/100 PT/);
 await p.waitForSelector('#go',{timeout:8500});assert.equal(await p.innerText('#heading'),'护盾耗尽');
 assert.deepEqual(errors,[]); console.log('Game controls, scoring, tracking, drones, pause, restart, end and small viewport OK')
 }finally{await b.close()}
})();
