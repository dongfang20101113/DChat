// Disposable loopback webd only. DCHAT_TEST_OP and DCHAT_TEST_OP_PASS belong
// to an isolated test operator listed in the test server's dchat-admins.txt.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const base = new URL(process.env.DCHAT_TEST_ORIGIN);
const op = process.env.DCHAT_TEST_OP;
assert.ok(op && process.env.DCHAT_TEST_OP_PASS);
assert.equal(base.hostname,'127.0.0.1');
assert.equal(base.protocol,'http:');
assert.ok(base.port);
async function run() {
  const browser = await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL || undefined});
  try {
    const page = await browser.newPage({viewport:{width:320,height:800}});
    const errors = [], commands = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('websocket', ws => ws.on('framesent', f => {
      if (f.payload.startsWith('INPUT\t/ban ')) commands.push(f.payload);
    }));
    page.setDefaultTimeout(8000);
    await page.goto(base.origin + '/room/hall/center?tab=cmd');
    await page.fill('#user', op);
    await page.fill('#pass', process.env.DCHAT_TEST_OP_PASS);
    await page.setChecked('#reg', process.env.DCHAT_REGISTER_OP === '1');
    await page.click('#loginForm button[type=submit]');
    await page.waitForSelector('#cmdNick');
    const target = 'temp' + Date.now().toString().slice(-6);
    assert.equal(await page.inputValue('#banLength'),'1h');
    await page.fill('#cmdNick',target);
    await page.selectOption('#banLength','custom');
    for (const invalid of ['0s','1h 30m','99z','99999999w','']) {
      await page.fill('#banCustom',invalid);
      await page.click('#cmdBan');
      await page.waitForSelector('#banResult.error');
    }
    assert.deepEqual(commands,[]);
    await page.fill('#banCustom','2s');
    page.once('dialog', dialog => dialog.accept());
    await page.click('#cmdBan');
    await page.waitForFunction(n => {
      const result = document.querySelector('#banResult').textContent;
      return result.includes(n) && result.includes('封禁') && result.includes('2 秒');
    },target);
    assert.deepEqual(commands,['INPUT\t/ban ' + target + ' 2s']);
    await page.waitForTimeout(2400);
    await page.click('#cmdBans');
    await page.waitForFunction(() => document.querySelector('#banResult').textContent.includes('黑名单'));
    assert.ok(!(await page.innerText('#banResult')).includes(target));
    await page.selectOption('#banLength','permanent');
    page.once('dialog', dialog => dialog.dismiss());
    await page.click('#cmdBan');
    assert.equal(commands.length,1);
    assert.deepEqual(errors,[]);
    console.log('Ban validation, server confirmation, expiry and cancellation OK');
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
