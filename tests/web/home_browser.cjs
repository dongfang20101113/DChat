// Optional Playwright integration check. Use only with a disposable loopback
// webd + server pair, with registration enabled and no connected upstream bot.
// DCHAT_TEST_ORIGIN=http://127.0.0.1:18582 node tests/web/home_browser.cjs
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {randomBytes} = require('node:crypto');
const base = new URL(process.env.DCHAT_TEST_ORIGIN);
assert.equal(base.protocol, 'http:');
assert.equal(base.hostname, '127.0.0.1');
assert.ok(base.port);

async function run() {
  const browser = await chromium.launch({channel:process.env.DCHAT_TEST_CHANNEL || undefined});
  try {
    const page = await browser.newPage({reducedMotion:'reduce'});
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {if (m.type() === 'error') errors.push(m.text());});
    await page.goto(base.origin);
    // Compare the canvas itself so a CSS transform on a still image cannot pass.
    const sky = () => page.evaluate(() => {
      const sample = document.createElement('canvas');
      sample.width = 160; sample.height = 100;
      sample.getContext('2d').drawImage(document.getElementById('sky'),0,0,160,100);
      return sample.toDataURL();
    });
    const checkMotion = async moving => {
      await page.waitForTimeout(250);
      const before = await sky();
      await page.waitForTimeout(450);
      assert.equal(before !== await sky(),moving,'unexpected wave motion');
    };
    await checkMotion(false);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await checkMotion(true);
    await page.evaluate(() => window.scrollTo({top:document.body.scrollHeight,behavior:'instant'}));
    await checkMotion(false);
    await page.evaluate(() => window.scrollTo({top:0,behavior:'instant'}));
    await checkMotion(true);
    await page.emulateMedia({reducedMotion:'reduce'});
    await checkMotion(false);
    for (const width of [320,375,768,1440]) {
      await page.setViewportSize({width,height:800});
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      for (const mode of ['dark','light']) {
        assert.equal(await page.getAttribute('html','data-theme'),mode);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.click('#theme');
      }
      if (width === 320) {
        await page.click('#menu');
        assert.ok(await page.isVisible('#nav a'));
        await page.keyboard.press('Escape');
        assert.equal(await page.evaluate(() => document.activeElement.id),'menu');
      }
    }
    await page.click('#privacy');
    await page.waitForSelector('#policy[open]');
    await page.keyboard.press('Escape');
    await page.fill('#sample','**Preview** <img src=x> [test](javascript:void)');
    await page.click('#useSample');
    assert.equal(await page.textContent('#quickPreview strong'),'Preview');
    assert.equal(await page.locator('#quickPreview img, #quickPreview a').count(),0);
    await page.fill('#idea','');
    await page.click('[data-prompt="0"]');
    assert.ok(await page.inputValue('#idea'));

    const user = 'home' + randomBytes(4).toString('hex');
    const password = randomBytes(12).toString('hex');
    const login = async register => {
      await page.waitForSelector('#loginForm');
      await page.fill('#user',user);
      await page.fill('#pass',password);
      await page.setChecked('#reg',register);
      await page.click('#loginForm button[type=submit]');
      await page.waitForFunction(() => !!window.__MINE__);
      assert.equal(await page.evaluate(() => history.state?.homeDraft),undefined);
    };
    const msg = '**' + user + '**';
    await page.fill('#idea',msg);
    assert.equal(await page.getAttribute('#loginLink','href'),'/chat');
    for (const selector of ['.actions .btn', '#nav a.mobile[href="/download"]', '.end .btn']) {
      const mobile = selector.startsWith('#nav');
      await page.setViewportSize({width:mobile ? 375 : 1440,height:800});
      if (mobile) await page.click('#menu');
      const [download] = await Promise.all([page.waitForEvent('popup'),page.click(selector)]);
      await download.waitForURL(base.origin + '/download');
      await download.close();
      assert.equal(await page.inputValue('#idea'),msg);
    }
    await page.click('#loginLink');
    await login(true);
    assert.equal(page.url(),base.origin + '/chat');
    assert.equal(await page.inputValue('#markdownSource'),'@小d\n' + msg);
    assert.equal(await page.locator('#log strong').filter({hasText:user}).count(),0);
    await page.goBack();
    await page.waitForSelector('#idea');
    await page.waitForLoadState('load');
    await page.goForward();
    await page.waitForFunction(() => document.readyState === 'complete' && document.querySelector('#loginForm'));
    assert.equal(await page.evaluate(() => history.state?.homeDraft),undefined);

    for (const action of ['keep','append']) {
      await page.goto(base.origin);
      await page.selectOption('#target','plain');
      await page.fill('#idea','second');
      await page.setInputFiles('#picker',{name:'sample.txt',mimeType:'text/plain',buffer:Buffer.from('sample')});
      await page.click('.submit');
      await login(false);
      await page.click('#draftConflict [value=' + action + ']');
      await page.waitForSelector('#draftConflict',{state:'hidden'});
      if (action === 'keep') {
        assert.equal(await page.inputValue('#markdownSource'),'@小d\n' + msg);
        assert.equal(await page.locator('#input .chip').count(),0);
      } else {
        await page.waitForSelector('#input .chip[data-name="sample.txt"]');
        assert.ok((await page.textContent('#input')).includes(msg + '\n\nsecond'));
        assert.ok(await page.evaluate(() => !document.querySelector('#input .chip').dataset.id));
      }
    }
    assert.deepEqual(errors,[]);
    console.log('Home layout, themes, navigation, Markdown, login, draft conflict and file staging: OK');
  } finally {await browser.close();}
}
run().catch(e => {console.error(e);process.exitCode = 1;});
