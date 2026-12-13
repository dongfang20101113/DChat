// Run against a disposable webd + server pair with registration enabled.
// DCHAT_TEST_ORIGIN=http://127.0.0.1:18582 node tests/web/room_center.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const base = new URL(process.env.DCHAT_TEST_ORIGIN);
assert.equal(base.protocol, 'http:');
assert.equal(base.hostname, '127.0.0.1');
assert.ok(base.port);

async function run() {
  const browser = await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL || undefined});
  const id = 'rc' + randomBytes(4).toString('hex');
  const pass = randomBytes(12).toString('hex') + 'Aa1';
  const errors = [];
  try {
    const page = await browser.newPage({baseURL:base.origin});
    page.setDefaultTimeout(9000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    let sockets = 0;
    page.on('websocket', () => sockets++);
    const tab = name => page.click('nav [data-tab="' + name + '"]');
    const login = async register => {
      await page.fill('#user',id);
      await page.fill('#pass',pass);
      await page.setChecked('#reg',register);
      await page.click('#loginForm button[type=submit]');
      await page.waitForSelector('#login',{state:'hidden'});
    };

    await page.goto('/chat');
    await login(true);
    await page.waitForSelector('.room.on');
    await page.fill('#input','返回后保留的草稿');
    await page.click('#btnPanel');
    await page.waitForSelector('#rcExplore');
    assert.equal(await page.isVisible('#rcRisk'),false);
    assert.equal(await page.isVisible('#input'),false);
    await tab('account');
    await page.goBack();
    await page.waitForSelector('#input');
    assert.equal(await page.innerText('#input'),'返回后保留的草稿');
    await page.goForward();
    await page.waitForSelector('#cpNew');
    await page.keyboard.press('Escape');
    await page.click('#profileTrigger');
    await page.click('#profileAccount');
    await page.waitForSelector('#cpNew');
    await tab('create');
    await page.fill('#newName','测试群组');
    await page.fill('#newId',id);
    await page.click('#createGo');
    await page.click('.room[data-room-id="' + id + '"]');
    await page.click('#btnPanel');
    await page.waitForSelector('#annText');
    assert.equal(await page.textContent('#rcRole'),'群主');
    assert.equal(await page.getAttribute('#rcSettings','href'),'/room/' + id + '/settings');
    await page.fill('#annText','欢迎参加讨论');
    await page.click('#annGo');
    await page.waitForFunction(() => document.querySelector('#rcAnn').textContent === '欢迎参加讨论');
    await page.click('#auditGo');
    await page.waitForSelector('#pendingList .tip:not(:text("拉取中"))');
    await page.fill('#nickText','测试昵称');
    await page.click('#nickGo');
    await page.waitForFunction(() => document.querySelector('#rcStatus').textContent.includes('测试昵称'));
    await tab('members');
    await page.waitForSelector('#memberList .prow:has-text("测试昵称")');
    assert.equal(await page.locator('#memberList .prow').count(),1);
    assert.equal(await page.isVisible('#memberList button'),false);
    assert.equal(sockets,1);

    for (const width of [320,375,768,1366]) {
      await page.setViewportSize({width,height:800});
      await page.emulateMedia({reducedMotion:width === 375 ? 'reduce' : 'no-preference'});
      for (const theme of ['dark','light']) {
        await page.evaluate(mode => document.documentElement.dataset.theme = mode,theme);
        for (const name of ['manage','members','online','find','create','account','cmd']) {
          await tab(name);
          await page.waitForSelector('#ptab-' + name);
          const ok = await page.evaluate(() => {
            const nav = [...document.querySelectorAll('#roomCenter nav a')];
            return nav.every(link => link.scrollWidth <= link.clientWidth + 1) &&
              ['#roomCenter','.rc-body','#rcContent'].every(selector => {
                const el = document.querySelector(selector);
                return el.scrollWidth <= el.clientWidth + 1;
              });
          });
          assert.ok(ok, theme + ' ' + width + ' ' + name);
        }
      }
    }
    await tab('manage');
    page.once('dialog', dialog => dialog.dismiss());
    await page.click('#deleteGo');
    await page.click('#rclose');
    await page.waitForSelector('#input');
    assert.equal(new URL(page.url()).pathname,'/room/' + id);
    await page.goto('/room/' + id + '/center?tab=members');
    await login(false);
    await page.waitForSelector('#memberList .prow');
    assert.equal(await page.textContent('#rcMembersTitle'),'测试群组');
    await page.click('#rclose');
    await page.waitForSelector('#input');
    assert.equal(new URL(page.url()).pathname,'/room/' + id);
    // Real membership changes should not leave a stale management page behind.
    await page.click('#btnPanel');
    const guest = await browser.newPage({baseURL:base.origin});
    guest.setDefaultTimeout(9000);
    guest.on('pageerror', e => errors.push(e.message));
    await guest.goto('/chat');
    await guest.fill('#user','m' + id);
    await guest.fill('#pass',pass);
    await guest.check('#reg');
    await guest.click('#loginForm button[type=submit]');
    await guest.waitForSelector('.room.on');
    await guest.fill('#input','/join ' + id);
    await guest.press('#input','Enter');
    await guest.waitForSelector('#log :text("入群申请已提交")');
    await page.click('#auditGo');
    await page.click('#pendingList button:text("同意")');
    const selector = '.room[data-room-id="' + id + '"]';
    await guest.click(selector);
    await guest.click('#btnPanel');
    await guest.waitForSelector('#nickText');
    for (const button of ['#annGo','#auditGo','#deleteGo','#rcSettings']) {
      assert.equal(await guest.isVisible(button),false,button);
    }
    for (const [client,button] of [[guest,'#leaveGo'],[page,'#deleteGo']]) {
      client.once('dialog', dialog => dialog.accept());
      await client.click(button);
      await client.waitForURL('**/room/hall');
      await client.waitForSelector('#input');
      assert.equal(await client.locator(selector).count(),0);
    }
    assert.deepEqual(errors,[]);
    console.log('Room center: routes, history, drafts, management, members, mobile and themes OK');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
