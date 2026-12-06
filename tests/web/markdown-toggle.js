const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function control(extra = {}) {
  const handlers = {};
  const classes = new Set();
  return {hidden:false, dataset:{}, classList:{
    add: (name) => classes.add(name),
    toggle: (name, on) => on ? classes.add(name) : classes.delete(name)
  }, addEventListener: (name, handler) => { handlers[name] = handler; },
  setAttribute() {}, focus() {}, click() { handlers.click(); },
  dispatch(name) { handlers[name]?.({}); }, ...extra};
}
const views = ['edit', 'preview', 'split'].map((view) => control({dataset:{mdView:view}}));
const editor = control({hidden:true, dataset:{view:'split'},
  querySelector: () => views[2],
  querySelectorAll: (selector) => selector === '[data-md-view]' ? views : []});
const source = control({value:'', selectionStart:0, selectionEnd:0,
  scrollTop:0, scrollHeight:300, clientHeight:100,
  setSelectionRange(start,end) { this.selectionStart=start; this.selectionEnd=end; }});
const preview = control({scrollTop:0,scrollHeight:500,clientHeight:100});
const input = control({textContent:'原来的内容'});
const trigger = control();
const exit = control();
const elements = {markdownEditor:editor, markdownSource:source, markdownPreview:preview,
  mdPick:trigger, mdExit:exit};
const context = {window:{}, document:{getElementById:(id) => elements[id]}, inputEl:input,
  composerText:() => input.textContent, clearComposer:() => { input.textContent = ''; },
  cancelAnimationFrame:() => {}, requestAnimationFrame:(callback) => { callback(); return 1; },
  appendMarkdownText:() => {},
  matchMedia:() => ({matches:true}), add:() => {}, submit:() => {}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../web/chat/markdown-editor.js'), 'utf8'), context);

trigger.click();
assert.equal(context.window.DChatMarkdown.active(), true);
assert.equal(source.value, '原来的内容');
assert.equal(input.hidden, true);
source.value = '# 编辑后的内容';
source.setSelectionRange(4, 7);
source.scrollTop = 75;
exit.click();
assert.equal(context.window.DChatMarkdown.active(), false);
assert.equal(editor.hidden, true);
assert.equal(input.hidden, false);
assert.equal(input.textContent, '# 编辑后的内容');
trigger.click();
assert.equal(source.value, '# 编辑后的内容');
assert.equal(source.selectionStart, 4);
assert.equal(source.selectionEnd, 7);
assert.equal(source.scrollTop, 75);
source.scrollTop = 100;
source.dispatch('scroll');
assert.equal(preview.scrollTop, 200);
preview.scrollTop = 400;
preview.dispatch('scroll');
assert.equal(source.scrollTop, 200);
context.window.DChatMarkdown.restore({plain:'房间草稿', markdown:'## 标题', active:true,
  view:'preview', selectionStart:3, selectionEnd:5, scrollTop:50});
assert.equal(context.window.DChatMarkdown.active(), true);
assert.equal(source.value, '## 标题');
assert.equal(input.textContent, '房间草稿');
assert.equal(editor.dataset.view, 'preview');
assert.equal(source.selectionStart, 3);
assert.equal(source.selectionEnd, 5);
assert.equal(source.scrollTop, 50);
console.log('Markdown composer toggle: OK');
