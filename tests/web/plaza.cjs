// Run against an isolated, empty webd share store only.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const origin=new URL(process.env.DCHAT_TEST_ORIGIN);
assert.equal(origin.hostname,'127.0.0.1');
assert.equal(origin.protocol,'http:');
(async()=>{
  const browser=await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL||undefined});
  try {
    const errors=[];
    const open=async()=>{
      const page=await browser.newPage({baseURL:origin.origin});
      page.setDefaultTimeout(8000);
      page.on('pageerror',e=>errors.push(e.message));
      return page;
    };
    const a=await open(), guest=await open();
    const catalog=async()=> (await guest.request.get('/apps/catalog')).json();
    assert.deepEqual(await catalog(),[]);
    await a.goto('/chat');
    await a.fill('#user','app'+randomBytes(4).toString('hex'));
    await a.fill('#pass','Test1'+randomBytes(10).toString('hex'));
    await a.check('#reg');
    await a.click('#loginForm button[type=submit]');
    await a.waitForSelector('.room.on');
    const upload=async(file,listed)=>{
      const links=a.locator('#log .app-link a');
      const n=await links.count();
      await a.setInputFiles('#file',file);
      await a.waitForSelector('#appShareNotice');
      await a.setChecked('#shareListed',listed);
      await a.click('#send');
      await links.nth(n).waitFor();
      await a.waitForFunction(()=>!document.querySelector('#input .chip'));
      return links.nth(n).getAttribute('href');
    };
    const testDoc=name=>({name:'app.html',mimeType:'text/html',buffer:Buffer.from('<title>'+name+'</title><p>App</p>')});
    const secret=await upload(testDoc('Link only'),false);
    assert.equal((await guest.request.get(secret)).status(),200);
    assert.deepEqual(await catalog(),[]);
    const game=await upload(require('node:path').join(__dirname,'../../miniapps/PulseRange.html'),true);
    await guest.goto('/apps');
    await guest.waitForSelector('li');
    assert.equal(await guest.locator('li').count(),1);
    await guest.getByText(/Pulse Range/).click();
    await guest.waitForURL(game);
    const frame=guest.frameLocator('iframe').frameLocator('iframe');
    await frame.locator('#go').click();
    await frame.locator('canvas').click();
    assert.match(await frame.locator('#score').innerText(),/100 PT/);
    await frame.locator('#pause').click();
    await guest.waitForResponse(r=>r.url().endsWith('/apps/activity')&&r.request().headers()['x-app-event']==='engaged',{timeout:22000});
    const other=await upload(testDoc('<b>新作品</b>'),true);
    assert.equal((await catalog())[0].visitors,1);
    assert.equal((await catalog())[0].engaged,1);
    await guest.reload();
    await frame.locator('#go').waitFor();
    await guest.goto('/apps');
    await guest.waitForSelector('li');
    assert.equal((await catalog())[0].visitors,1);
    assert.equal(await guest.getAttribute('li a','href'),new URL(game).pathname);
    await guest.click('#recent');
    assert.equal(await guest.getAttribute('li a','href'),new URL(other).pathname);
    assert.equal(await guest.innerText('li h2'),'<b>新作品</b>');
    await guest.fill('input','pulse');
    assert.equal(await guest.locator('li').count(),1);
    await guest.fill('input','');
    await guest.selectOption('select','light');
    for(const width of [320,375,768,1366]){
      await guest.setViewportSize({width,height:740});
      assert.ok(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    a.once('dialog',d=>d.accept());
    await a.locator('#log .app-link button:text("撤销")').last().click();
    await a.waitForSelector('#log .app-link:text("已撤销")');
    assert.equal((await catalog()).length,1);
    assert.deepEqual(errors,[]);
    console.log('Plaza listing, opt-out, sandbox game, dedup, engagement, sort, search, layout and revoke OK');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
