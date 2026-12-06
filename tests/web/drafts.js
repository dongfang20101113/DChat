const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const values = new Map();
const sessionStorage = {
  getItem:(key) => values.get(key) || null,
  setItem:(key, value) => values.set(key, value),
  removeItem:(key) => values.delete(key)
};
const context = {window:{}, sessionStorage, encodeURIComponent};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../web/chat/drafts.js'), 'utf8'), context);
const store = context.window.DChatDraftStore;
store.write('甲', 'room-a', {plain:'普通草稿', markdown:'', active:false, view:'edit'});
store.write('甲', 'room-b', {plain:'', markdown:'# Markdown 草稿', active:true, view:'split',
  selectionStart:3, selectionEnd:7, scrollTop:42});
store.write('乙', 'room-a', {plain:'另一账号', markdown:'', active:false});
assert.equal(store.read('甲', 'room-a').plain, '普通草稿');
assert.equal(store.read('甲', 'room-b').markdown, '# Markdown 草稿');
assert.equal(store.read('甲', 'room-b').selectionStart, 3);
assert.equal(store.read('甲', 'room-b').selectionEnd, 7);
assert.equal(store.read('甲', 'room-b').scrollTop, 42);
assert.equal(store.read('乙', 'room-a').plain, '另一账号');
store.clear('甲', 'room-a');
assert.equal(store.read('甲', 'room-a'), null);
assert.equal(store.read('甲', 'room-b').active, true);
console.log('room drafts: OK');
