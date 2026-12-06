const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const context = {window: {}};
const script = fs.readFileSync(path.join(__dirname, '../../web/chat/media-status.js'), 'utf8');
vm.runInNewContext(script, context);
const status = context.window.DChatMediaStatus;

const expired = '\x1b[31m附件下载失败：F12 文件不存在或已经过期\x1b[0m';
assert.equal(status.failedId(expired), 'F12');
assert.equal(status.failedId('下载超时：F2'), 'F2');
assert.equal(status.clean(expired), '附件下载失败：F12 文件不存在或已经过期');
assert.equal(status.fetchingId('正在从服务器取 F12 …'), 'F12');
assert.equal(status.failedId('登录失败：密码错误'), '');
assert.equal(status.fetchingId('正在接收附件… 50%'), '');
console.log('media status parsing: OK');
