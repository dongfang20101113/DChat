// Chat composer Markdown mode. The normal contenteditable composer remains available for attachments.
(() => {
  const editor = document.getElementById('markdownEditor');
  const source = document.getElementById('markdownSource');
  const preview = document.getElementById('markdownPreview');
  const trigger = document.getElementById('mdPick');
  const exit = document.getElementById('mdExit');
  let active = false;
  let previewFrame = 0;
  editor.dataset.view = 'split';
  editor.querySelector('[data-md-view="split"]').classList.add('active');

  function refresh() {
    cancelAnimationFrame(previewFrame);
    previewFrame = requestAnimationFrame(() => {
      preview.textContent = '';
      appendMarkdownText(preview, source.value);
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
    } else {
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
  source.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
      event.preventDefault(); submit();
    }
  });
  editor.querySelectorAll('[data-md-view]').forEach((button) => button.addEventListener('click', () => {
    editor.dataset.view = button.dataset.mdView;
    editor.querySelectorAll('[data-md-view]').forEach((item) => item.classList.toggle('active', item === button));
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
    snapshot: () => ({plain:composerText(), markdown:source.value, active, view:editor.dataset.view}),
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
      refresh();
    },
    clear: () => { source.value = ''; refresh(); source.focus(); window.DChatDrafts?.save(); }
  };
})();
