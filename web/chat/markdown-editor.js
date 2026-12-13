// Chat composer Markdown mode. The normal contenteditable composer remains available for attachments.
(() => {
  const editor = document.getElementById('markdownEditor');
  const source = document.getElementById('markdownSource');
  const preview = document.getElementById('markdownPreview');
  const trigger = document.getElementById('mdPick');
  const exit = document.getElementById('mdExit');
  let active = false;
  let previewFrame = 0;
  let scrollSyncFrame = 0;
  let syncingScroll = false;
  let savedSelection = {start:0, end:0, top:0};
  editor.dataset.view = 'split';
  editor.querySelector('[data-md-view="split"]').classList.add('active');

  function syncScroll(from, to) {
    if (syncingScroll || editor.dataset.view !== 'split') return;
    const sourceRange = Math.max(0, from.scrollHeight - from.clientHeight);
    const targetRange = Math.max(0, to.scrollHeight - to.clientHeight);
    const top = sourceRange ? Math.round(from.scrollTop / sourceRange * targetRange) : 0;
    if (Math.abs(to.scrollTop - top) < 2) return;
    syncingScroll = true;
    to.scrollTop = top;
    cancelAnimationFrame(scrollSyncFrame);
    scrollSyncFrame = requestAnimationFrame(() => { syncingScroll = false; });
  }
  function refresh() {
    window.DChatAppLinks?.refresh();
    cancelAnimationFrame(previewFrame);
    previewFrame = requestAnimationFrame(() => {
      preview.textContent = '';
      appendMarkdownText(preview, source.value);
      syncScroll(source, preview);
    });
  }
  function toggle() {
    if (!active) {
      const text = composerText();
      if (/\[\[file:staged:/.test(text)) {
        add('err', '请先发送或移除待上传附件，再切换 Markdown 模式');
        return;
      }
      source.value = text;
      clearComposer();
      const start = Math.min(savedSelection.start, source.value.length);
      source.setSelectionRange(start, Math.min(savedSelection.end, source.value.length));
      source.scrollTop = savedSelection.top;
    } else {
      savedSelection = {start:source.selectionStart, end:source.selectionEnd, top:source.scrollTop};
      inputEl.textContent = source.value;
      source.value = '';
    }
    active = !active;
    editor.hidden = !active;
    inputEl.hidden = active;
    trigger.classList.toggle('active', active);
    trigger.setAttribute('aria-pressed', String(active));
    trigger.textContent = active ? '普通输入' : 'MD';
    trigger.setAttribute('aria-label', active ? '返回普通输入框' : '切换 Markdown 编辑模式');
    if (active) { refresh(); source.focus(); }
    else inputEl.focus();
    window.DChatDrafts?.save();
  }
  trigger.addEventListener('click', toggle);
  exit.addEventListener('click', () => { if (active) toggle(); });
  source.addEventListener('input', () => { refresh(); window.DChatDrafts?.schedule(); });
  source.addEventListener('compositionend', () => { refresh(); window.DChatDrafts?.save(); });
  source.addEventListener('select', () => window.DChatDrafts?.schedule());
  source.addEventListener('scroll', () => {
    syncScroll(source, preview);
    window.DChatDrafts?.schedule();
  }, {passive:true});
  preview.addEventListener('scroll', () => syncScroll(preview, source), {passive:true});
  source.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
      event.preventDefault(); submit();
    }
  });
  editor.querySelectorAll('[data-md-view]').forEach((button) => button.addEventListener('click', () => {
    editor.dataset.view = button.dataset.mdView;
    editor.querySelectorAll('[data-md-view]').forEach((item) => item.classList.toggle('active', item === button));
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      editor.querySelector('.markdown-workspace').animate?.(
        [{opacity:.7}, {opacity:1}], {duration:180, easing:'ease-out'});
    syncScroll(source, preview);
    window.DChatDrafts?.save();
    if (button.dataset.mdView !== 'preview') source.focus();
  }));
  editor.querySelectorAll('[data-md-wrap],[data-md-prefix],[data-md-code],[data-md-link]').forEach((button) => button.addEventListener('click', () => {
    const start = source.selectionStart, end = source.selectionEnd;
    const selected = source.value.slice(start, end);
    let replacement, begin, finish;
    if (button.dataset.mdWrap) {
      const marker = button.dataset.mdWrap;
      replacement = marker + (selected || '文字') + marker;
      begin = marker.length; finish = marker.length;
    } else if (button.hasAttribute('data-md-code')) {
      replacement = '```\n' + (selected || '代码') + '\n```';
      begin = 4; finish = 4;
    } else if (button.hasAttribute('data-md-link')) {
      replacement = '[' + (selected || '链接文字') + '](https://example.com)';
      begin = 1; finish = replacement.length - 1 - (selected || '链接文字').length;
    } else {
      replacement = button.dataset.mdPrefix + (selected || '文字');
      begin = button.dataset.mdPrefix.length; finish = 0;
    }
    source.setRangeText(replacement, start, end, 'end');
    source.setSelectionRange(start + begin, start + replacement.length - finish);
    refresh(); source.focus(); window.DChatDrafts?.save();
  }));
  window.DChatMarkdown = {
    active: () => active,
    value: () => source.value,
    snapshot: () => ({plain:composerText(), markdown:source.value, active, view:editor.dataset.view,
      selectionStart:source.selectionStart, selectionEnd:source.selectionEnd, scrollTop:source.scrollTop}),
    restore: (draft) => {
      inputEl.textContent = draft?.plain || '';
      source.value = draft?.markdown || '';
      active = !!draft?.active;
      editor.dataset.view = ['edit', 'preview', 'split'].includes(draft?.view) ? draft.view : 'split';
      editor.querySelectorAll('[data-md-view]').forEach((button) =>
        button.classList.toggle('active', button.dataset.mdView === editor.dataset.view));
      editor.hidden = !active; inputEl.hidden = active;
      trigger.classList.toggle('active', active);
      trigger.setAttribute('aria-pressed', String(active));
      trigger.textContent = active ? '普通输入' : 'MD';
      trigger.setAttribute('aria-label', active ? '返回普通输入框' : '切换 Markdown 编辑模式');
      savedSelection = {
        start:Math.min(draft?.selectionStart || 0, source.value.length),
        end:Math.min(draft?.selectionEnd || 0, source.value.length),
        top:draft?.scrollTop || 0
      };
      source.setSelectionRange(savedSelection.start, savedSelection.end);
      source.scrollTop = savedSelection.top;
      refresh();
    },
    clear: () => { source.value = ''; refresh(); source.focus(); window.DChatDrafts?.save(); }
  };
})();
