// Real loopback chat and bot services. Route only the UI API to the separate test bot.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {randomBytes} = require('node:crypto');
const base = new URL(process.env.DCHAT_TEST_ORIGIN);
const bot = new URL(process.env.DCHAT_TEST_BOT);
for (const url of [base,bot]) {
  assert.equal(url.hostname,'127.0.0.1');
  assert.equal(url.protocol,'http:');
  assert.ok(url.port);
}
const user = process.env.DCHAT_TEST_OP;
assert.ok(user);
const password = 'Aa2'+randomBytes(8).toString('hex');
async function run() {
  const browser = await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL || undefined});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/bot/api/**', async route => {
      const url = new URL(route.request().url());
      const response = await route.fetch({url:bot.origin + url.pathname + url.search,
        headers:{...route.request().headers(),origin:bot.origin,host:bot.host}});
      await route.fulfill({response});
    });
    await page.goto(base.origin + '/chat');
    await page.fill('#user', user);
    await page.fill('#pass', password);
    await page.check('#reg');
    await page.click('#loginForm button[type=submit]');
    await page.waitForSelector('.room.on');
    await page.fill('#input','保留草稿');
    await page.click('#btnPanel');
    await page.click('nav [data-tab=bot]');
    await page.waitForSelector('#rcBotPass');
    assert.equal(await page.inputValue('#rcBotNick'),user);
    await page.fill('#rcBotPass',password);
    await page.click('#rcBotAuth button');
    await page.waitForFunction(() => !document.querySelector('#rcBotMount').hidden ||
      !document.querySelector('#rcBotAuth button').disabled);
    assert.equal(await page.isVisible('#rcBotMount'),true,await page.textContent('#rcBotStatus'));
    assert.equal(await page.inputValue('#rcBotPass'),'');
    await page.waitForSelector('#rcBotMount #toApiKey');
    for (const width of [320,375,768,1366]) {
      await page.setViewportSize({width,height:800});
      assert.ok(await page.evaluate(() => {
        const center = document.getElementById('roomCenter');
        return center.scrollWidth <= center.clientWidth+1;
      }), String(width));
    }
    await page.click('#rcBotMount #toApiKey');
    await page.waitForSelector('#rcBotMount #singleRoomKey');
    await page.click('#rcBotMount #backAll');
    await page.waitForSelector('#rcBotMount #toApiKey');
    await page.click('#rcBotMount #logout');
    await page.waitForSelector('#rcBotPass');
    await page.click('#rclose');
    await page.waitForSelector('#input');
    assert.equal(await page.textContent('#input'),'保留草稿');
    assert.deepEqual(errors,[]);
    console.log('Embedded bot session, room settings, key navigation, layout and draft OK');
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
