// Use only with a disposable registration-enabled server on loopback.
const {chromium} = require('playwright');
const {randomBytes} = require('node:crypto');
const assert = require('node:assert/strict');
const base = new URL(process.env.DCHAT_TEST_ORIGIN);
assert.equal(base.protocol,'http:');
assert.equal(base.hostname,'127.0.0.1');
assert.ok(base.port);

async function run() {
  const browser = await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL || undefined});
  const errors = [];
  const sent = [];
  async function connect() {
    const page = await browser.newPage({baseURL:base.origin,permissions:['clipboard-read','clipboard-write']});
    page.setDefaultTimeout(9000);
    page.on('pageerror',e => errors.push(e.message));
    page.on('console',m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('websocket',ws => ws.on('framesent',f => {
      if (/^(?:INPUT|SEND)\t/.test(f.payload)) sent.push(f.payload);
    }));
    await page.goto('/chat');
    await page.fill('#user','cc' + randomBytes(4).toString('hex'));
    await page.fill('#pass','Aa1' + randomBytes(10).toString('hex'));
    await page.check('#reg');
    await page.click('#loginForm button[type=submit]');
    await page.waitForSelector('.room.on');
    return page;
  }
  try {
    const page = await connect();
    const cmd = async value => {
      await page.fill('#input',value);
      await page.press('#input','Enter');
    };
    const open = async () => {
      await page.click('#btnPanel');
      await page.click('nav [data-tab="cmd"]');
    };
    const marker = '渐变' + randomBytes(3).toString('hex') + '👩‍💻';
    const raw = '<gradient:#ff0000:#0000ff>' + marker + '</gradient>';
    if (process.env.DCHAT_TEST_COLOR_DISABLED === '1') {
      await cmd('/chatcolor on');
      await cmd('/chatcolor gradient');
      await page.waitForSelector('#ccDisabled');
      assert.equal(await page.isDisabled('#ccEnable'),true);
      assert.equal(await page.isVisible('#ccInsert'),false);
      await page.click('#rclose');
      await cmd(raw);
      await page.getByText(raw,{exact:true}).last().waitFor();
      assert.deepEqual(errors,[]);
      console.log('Server-disabled color rule and literal tags: OK');
      return;
    }
    const peer = await connect();
    await cmd('/chatcolor gradient #ff0000 #0000ff ' + marker);
    await page.waitForSelector('#ccText');
    assert.equal(await page.innerText('#ccCode'),raw);
    assert.equal(await page.textContent('#ccPreview'),marker);
    await page.click('#ccReverse');
    assert.match(await page.innerText('#ccCode'),/^<gradient:#0000ff:#ff0000>/);
    await page.click('#ccReverse');
    await page.click('#ccAdd');
    assert.equal(await page.locator('#ccStops input[type=color]').count(),3);
    await page.click('[aria-label="移除颜色 2"]');
    await page.click('#ccCopy');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()),raw);
    await page.click('#ccInsert');
    await page.waitForSelector('#input');
    assert.equal(await page.textContent('#input'),raw);
    assert.deepEqual(sent,[]);
    await page.click('#send');
    const body = peer.locator('.msg .body').filter({hasText:marker}).last();
    await body.waitFor();
    assert.equal(await body.textContent(),marker);
    const spans = body.locator('span');
    assert.equal(await spans.first().evaluate(e=>e.style.color),'rgb(255, 0, 0)');
    assert.equal(await spans.last().evaluate(e=>e.style.color),'rgb(0, 0, 255)');
    assert.equal(await spans.last().textContent(),'👩‍💻');
    await page.waitForFunction(() => !document.querySelector('#input').textContent);
    await cmd('/charcolor choose');
    await page.click('#ccPalette [data-index="10"]');
    await page.fill('#ccText','green');
    await page.click('#ccInsert');
    await page.waitForSelector('#input');
    assert.equal(await page.textContent('#input'),'&agreen');
    await page.fill('#input','保留草稿');
    await open();
    await page.click('#ccGradient');
    await page.fill('#ccText','<img src=x onerror=alert(1)>');
    assert.equal(await page.isDisabled('#ccInsert'),true);
    assert.equal(await page.locator('#ccPreview img').count(),0);
    await page.fill('#ccText','多色');
    await page.locator('#ccStops input[aria-label$=RGB]').first().fill('invalid');
    assert.equal(await page.isDisabled('#ccCopy'),true);
    await page.locator('#ccStops input[aria-label$=RGB]').first().fill('ff0000');
    for (let i=0;i<6;i++) await page.click('#ccAdd');
    assert.equal(await page.isDisabled('#ccAdd'),true);
    for (const width of [320,375,768,1366]) {
      await page.setViewportSize({width,height:800});
      assert.ok(await page.evaluate(() => {
        const box = document.querySelector('#roomCenter');
        return box.scrollWidth <= box.clientWidth + 1;
      }));
    }
    await page.click('#ccInsert');
    await page.waitForSelector('#input');
    assert.match(await page.textContent('#input'),/^保留草稿<gradient:/);
    await page.fill('#input','');
    await page.click('#mdPick');
    await page.fill('#markdownSource','**开头** ');
    await open();
    await page.fill('#ccText','插入成功');
    await page.click('#ccInsert');
    await page.waitForSelector('#markdownPreview span');
    assert.match(await page.textContent('#markdownPreview'),/开头.*插入成功/);
    await page.fill('#markdownSource','&c前' + raw + '后');
    await page.waitForFunction(() => document.querySelector('#markdownPreview').textContent.endsWith('后'));
    assert.equal(await page.locator('#markdownPreview span').last().evaluate(e=>e.style.color),'rgb(255, 85, 85)');
    await page.fill('#markdownSource','`' + raw + '`');
    await page.waitForSelector('#markdownPreview code');
    assert.equal(await page.textContent('#markdownPreview code'),raw);
    assert.equal(sent.length,1);
    assert.deepEqual(errors,[]);
    console.log('ChatColor tools, local-only commands, clipboard, peer delivery, mobile layout and Markdown: OK');
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
