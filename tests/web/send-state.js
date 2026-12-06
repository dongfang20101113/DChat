const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const timers = new Map();
let nextTimer = 0;
const changes = [];
const context = {window:{}, Date, setTimeout:(callback) => {
  const id = ++nextTimer; timers.set(id, callback); return id;
}, clearTimeout:(id) => timers.delete(id)};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../web/chat/send-state.js'), 'utf8'), context);
const outbox = context.window.DChatSendState.create((...args) => changes.push(args),
  context.setTimeout, context.clearTimeout);
const first = outbox.begin('hall', 'markdown', '# 标题');
assert.ok(first.id);
assert.equal(outbox.begin('hall', 'markdown', '# 标题'), null, 'repeat click must not queue twice');
assert.equal(outbox.ack('old-id'), null, 'stale confirmation must not clear a draft');
assert.equal(outbox.current().raw, '# 标题');
assert.equal(outbox.ack(first.id).raw, '# 标题');
assert.equal(outbox.current(), null);
assert.equal(timers.size, 0);
assert.equal(changes.at(-1)[0], 'sent');

const second = outbox.begin('room-1', 'plain', 'hello');
assert.equal(outbox.fail(second.id, 'rejected').raw, 'hello');
assert.equal(changes.at(-1)[0], 'failed');
const third = outbox.begin('room-1', 'plain', 'retry');
timers.values().next().value();
assert.equal(outbox.current(), null, 'timeout must release pending state');
assert.equal(changes.at(-1)[1].id, third.id);
assert.equal(changes.at(-1)[0], 'failed');
const fourth = outbox.begin('room-2', 'plain', 'offline');
outbox.disconnect();
assert.equal(outbox.current(), null);
assert.equal(outbox.ack(fourth.id), null);
console.log('Web send state: OK');
