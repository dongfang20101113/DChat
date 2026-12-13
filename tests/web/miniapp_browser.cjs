// Playwright against a disposable loopback chat server and webd with registration enabled.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {randomBytes} = require('node:crypto');
const base = new URL(process.env.DCHAT_TEST_ORIGIN);
assert.equal(base.protocol,'http:');
assert.equal(base.hostname,'127.0.0.1');
assert.ok(base.port);

async function run() {
  const browser = await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL || undefined});
  const errors = [], downloads = [], requests = [];
  async function connect() {
    const page = await browser.newPage({baseURL:base.origin});
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('download',d=>downloads.push(d));
    page.on('request',req=> {
      const url = new URL(req.url());
      if (url.pathname.startsWith('/file/') || url.pathname === '/miniapp/runner') requests.push(url.pathname);
    });
    await page.goto('/chat');
    await page.fill('#user','mini' + randomBytes(4).toString('hex'));
    await page.fill('#pass','Test1'+randomBytes(10).toString('hex'));
    await page.check('#reg');
    await page.click('#loginForm button[type=submit]');
    await page.waitForSelector('.room.on');
    return page;
  }
  const content = `<!doctype html><html lang="zh"><meta charset="utf-8">
<style>body{margin:0;background:#f1f5ff;font:18px system-ui;text-align:center;color:#1d2350;padding:30px}button{padding:12px 30px;border:0;border-radius:12px;color:white;background:#6256dc;font-size:18px}</style>
<h2>一起计数</h2><p id="value">0</p><button id="counter">加一</button>
<script>
document.querySelector('#counter').onclick=()=>document.querySelector('#value').textContent++;
</script></html>`;
  try {
    const a = await connect(), b = await connect();
    const upload = async (name,text) => {
      await a.setInputFiles('#file',{name,mimeType:'text/html',buffer:Buffer.from(text)});
      await a.click('#send');
      await a.waitForFunction(()=>!document.querySelector('#input .chip'));
    };
    const guest = await browser.newPage({viewport:{width:375,height:780}});
    guest.setDefaultTimeout(8000);
    guest.on('pageerror',e=>errors.push(e.message));
    let guestSockets = 0;
    guest.on('websocket',()=>guestSockets++);
    async function checkGuest(url) {
      assert.equal((await guest.goto(url)).status(),200);
      const view = guest.frameLocator('iframe').frameLocator('iframe');
      await view.locator('#counter').click();
      assert.equal(await view.locator('#value').textContent(),'1');
      assert.equal(await guest.locator('#loginForm,#chatFooter,#counter').count(),0);
      assert.equal(await view.locator('body').evaluate(()=>self.origin),'null');
      assert.equal(guestSockets,0);
      assert.equal(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    }
    await upload('中文 page.HTML',content);
    await b.waitForSelector('.msg .mini-run');
    await b.waitForTimeout(350);
    assert.equal(await b.locator('.mini-card').count(),1);
    assert.equal(await a.locator('.mini-card').count(),1);
    assert.equal(await b.locator('.mini-card iframe').count(),0);
    assert.equal(await b.locator('#log').innerText().then(text=>text.includes('/get ')),false);
    assert.equal(requests.filter(path=>path==='/miniapp/runner').length,0);
    const shared = await b.getAttribute('.app-link a','href');
    assert.equal(shared,await a.getAttribute('.app-link a','href'));
    assert.match(shared,/\/room\/hall\/[a-f0-9]{48}$/);
    await checkGuest(shared);
    assert.equal((await guest.goto(shared.replace('/hall/','/another/'))).status(),404);
    assert.equal(await b.locator('.app-link button').count(),1);
    await b.click('.mini-run');
    const app = b.frameLocator('.mini-card iframe').frameLocator('iframe');
    await app.locator('#counter').click();
    assert.equal(await app.locator('#value').textContent(),'1');
    assert.equal(await b.locator('#counter').count(),0);
    assert.equal(downloads.length,0);
    const checks = await app.locator('body').evaluate(async () => {
      function blocked(read) { try {read(); return false;} catch {return true;} }
      let network = false;
      try { await fetch('/miniapp/check'); } catch { network = true; }
      return [self.origin,blocked(()=>top.document),blocked(()=>document.cookie),
        blocked(()=>localStorage.length),network];
    });
    assert.deepEqual(checks,['null',true,true,true,true]);
    for (const width of [320,375,768,1366]) {
      await b.setViewportSize({width,height:800});
      assert.ok(await b.evaluate(()=> {
        const log = document.querySelector('#log');
        return log.scrollWidth <= log.clientWidth+1;
      }),String(width));
    }
    if (process.env.DCHAT_MINI_SCREENSHOT) await b.screenshot({path:process.env.DCHAT_MINI_SCREENSHOT});
    await b.click('.mini-expand');
    await b.click('.mini-run');
    assert.equal(await b.locator('.mini-card iframe').count(),0);
    await b.click('.mini-run');
    assert.equal(await app.locator('#value').textContent(),'0');
    await b.click('#btnPanel');
    assert.equal(await b.locator('.mini-card iframe').count(),0);
    await b.click('nav [data-tab=account]');
    await b.click('#myAppLinks');
    await b.waitForSelector('#myAppList:text("暂无公开链接")');
    await b.click('#rclose');
    await b.waitForSelector('#input');
    await Promise.all([b.waitForEvent('download'),b.click('.mini-bar a')]);
    assert.equal(downloads.length,1);
    assert.equal(downloads[0].suggestedFilename(),'中文 page.HTML');

    await a.click('#btnPanel');
    await a.click('nav [data-tab=account]');
    await a.click('#myAppLinks');
    await a.waitForSelector('#myAppList a');
    assert.equal(await a.getAttribute('#myAppList a','href'),shared);
    a.once('dialog',d=>d.accept());
    await a.click('#myAppList button:text("撤销")');
    await a.waitForSelector('#myAppList .app-link:text("已撤销")');
    await a.click('#rclose');
    await a.waitForSelector('#log .app-link:text("已撤销")');
    assert.equal((await guest.goto(shared)).status(),404);
    await a.click('#mdPick');
    await a.fill('#markdownSource','```html\n'+content+'\n```');
    await a.click('#send');
    await b.waitForSelector('.md-code + .mini-card');
    const markdownLink = await b.locator('.app-link a').last().getAttribute('href');
    assert.notEqual(markdownLink,shared);
    await checkGuest(markdownLink);
    assert.equal(await b.locator('.mini-card iframe').count(),0);
    await b.click('.md-code + .mini-card .mini-run');
    await app.locator('#counter').click();
    await b.click('.mini-active .mini-run');
    await a.waitForFunction(()=>!document.getElementById('markdownSource').value);
    await a.fill('#markdownSource',content);
    await a.click('#send');
    await b.locator('.app-link a').nth(2).waitFor();
    await b.waitForSelector('.mini-card details');
    assert.notEqual(await b.locator('.app-link a').last().getAttribute('href'),markdownLink);
    assert.equal(await b.locator('#counter').count(),0);
    await a.waitForFunction(()=>!document.getElementById('markdownSource').value);
    await a.click('#mdExit');

    const id='test'+randomBytes(3).toString('hex');
    await a.fill('#input','/create '+id+' 小程序联调');
    await a.press('#input','Enter');
    await a.click('.room[data-room-id="'+id+'"]');
    await a.waitForSelector('.room.on[data-room-id="'+id+'"]');
    // Send immediately, before the periodic room roster necessarily arrives.
    await upload('group.htm',content);
    const roomLink = await a.locator('.app-link a').last().getAttribute('href');
    assert.ok(roomLink.includes('/room/'+id+'/'));
    await checkGuest(roomLink);
    await guest.reload();
    await guest.frameLocator('iframe').frameLocator('iframe').locator('#counter').waitFor();
    await a.locator('.mini-card .mini-run').last().click();
    await a.frameLocator('.mini-card iframe').frameLocator('iframe').locator('#counter').click();
    await a.setInputFiles('#file',{name:'private.html',mimeType:'text/html',buffer:Buffer.from(content)});
    await a.waitForSelector('#appShareNotice');
    await a.uncheck('#sharePublic');
    await a.click('#send');
    await a.waitForFunction(()=>!document.querySelector('#input .chip'));
    assert.equal(await a.locator('.app-link').count(),1);
    await a.click('.room[data-room-id="hall"]');
    await a.waitForSelector('.mini-card iframe',{state:'detached'});
    assert.deepEqual(errors,[]);
    console.log('HTML app: opt-in, two clients, sandbox, reset, download, group, Markdown and layout OK');
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
