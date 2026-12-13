// Reproducible template checks for the CMake-embedded pages; no npm packages needed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const webd = read('webd/webd.cpp');
const bot = read('plugins/dsh-bot/ui_page.h');
const botImpl = read('plugins/dsh-bot/bot.cpp');
const botApi = read('plugins/dsh-bot/bot_api.cpp');

function template(source, name) {
  const marker = `const char* ${name} = R"HTML(`;
  const start = source.indexOf(marker);
  assert(start >= 0, `${name} is missing`);
  const end = source.indexOf(')HTML";', start + marker.length);
  assert(end > start, `${name} is incomplete`);
  return source.slice(start + marker.length, end);
}

const pages = [
  template(webd,'kIndexHtml').replace('__ROOM_CENTER__', read('web/chat/center.html')), template(webd,'kRoomSettingsHtml'),
  template(webd,'kDownloadHtml'), template(bot,'kLoginPage'), template(bot,'kUiPage'),
  template(bot,'kNoManagedRoomsPage'), read('web/home/index.html')
];
assert(pages[3].includes('data-dchat-theme-select'));
assert(pages[4].includes('data-dchat-theme-select'));
for (const [index, page] of pages.entries()) {
  for (const asset of ['/assets/theme.js','/assets/tokens.css','/assets/base.css',
                       '/assets/components.css']) {
    assert(page.includes(asset), `page ${index} lacks ${asset}`);
  }
  assert(!/<script(?:\s[^>]*)?>\s*[^<\s]/i.test(page), `inline script in page ${index}`);
  assert(!/<style\b/i.test(page), `inline style in page ${index}`);
  assert(!/\sstyle="/i.test(page), `style attribute in page ${index}`);
  for (const match of page.matchAll(/(?:src|href)="(\/assets\/[^\"]+)"/g)) {
    const relative = match[1].split('#', 1)[0].replace(/^\/assets\//,'');
    const file = path.join(root,'web',relative);
    assert(fs.existsSync(file) || fs.existsSync(path.join(root,'web/shared',relative)),
           `missing asset ${match[1]}`);
  }
}

const tokens = read('web/shared/tokens.css');
for (const token of ['--bg','--surface','--surface-secondary','--raised','--border',
                     '--text','--text-secondary','--muted','--accent','--success',
                     '--warning','--danger','--danger-text','--focus-ring','--control-height']) {
  assert(tokens.includes(token + ':'), `missing ${token}`);
}
assert(tokens.includes(':root[data-theme="light"]'));
const theme = read('web/shared/theme.js');
assert(theme.includes("mode = 'dark'"), 'new users must default to dark');
assert(theme.includes("mode === 'system'"));
assert(theme.includes("addEventListener('storage'"));
assert(!read('web/bot/login/page.js').includes("getItem('dchat_login')"));
assert(!webd.includes('document.cookie'));
assert(!webd.includes('[ws] 浏览器输入'), 'WebSocket commands may contain passwords and private messages');
assert(!botImpl.includes('"：" + match.text'), 'Bot must not log private message bodies');
assert(!botApi.includes('TrimText(outcome.text).substr'), 'Bot must not log tool output');
assert(!read('web/download/page.js').includes('innerHTML'));
const chat = read('web/chat/app.js');
const embedded = read('cmake/EmbedWebAssets.cmake');
assert(embedded.includes('chat/message-search.js'), 'message search script must be embedded in webd');
assert(chat.includes("'X-Dchat-Ticket'"), 'attachments must send tickets in a request header');
assert(!chat.includes("'?ticket='"), 'attachment tickets must not be placed in URLs');

function walk(directory) {
  for (const entry of fs.readdirSync(directory,{withFileTypes:true})) {
    const file = path.join(directory,entry.name);
    if (entry.isDirectory()) walk(file);
    else if (entry.name.endsWith('.js')) execFileSync(process.execPath,['--check',file]);
  }
}
walk(path.join(root,'web'));
console.log(`UI templates: ${pages.length}; shared assets and JavaScript: OK`);
