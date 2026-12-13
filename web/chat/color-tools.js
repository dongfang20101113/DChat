// Local /chatcolor commands and the room center share a single editor.
window.DChatColorTools = (() => {
  const {colors, digits, hex, blend, command} = window.DChatColor;
  const field = q('ccText');
  const preview = q('ccPreview');
  let gradient = true, muted = false, quick = -1;
  let stops = ['#9585ff','#39daca'];
  let solid = '#55aaff';
  let feedback;
  const selected = () => gradient ? stops : [solid];
  const encode = text => gradient ? '<gradient:' + stops.join(':') + '>' + text + '</gradient>' :
    (quick >= 0 ? '&' + digits[quick] : '&' + solid) + text.replaceAll('&','&&');

  function update() {
    const badHex = !!q('ccStops').querySelector('[aria-invalid="true"]');
    const error = badHex ? '请使用六位十六进制颜色，例如 #818cf8。' :
      gradient && field.value.includes('<') ? '渐变文字中不能包含 <，请将它放在渐变标签外。' :
      field.value.includes('[[file:') ? '请通过聊天输入框添加附件。' : '';
    q('ccError').hidden = !error;
    q('ccError').textContent = error;
    q('ccInsert').disabled = q('ccCopy').disabled = !!error || muted || !CHAT_COLOR;
    q('ccCode').textContent = error ? '' : encode(field.value || (gradient ? '渐变文字' : ''));
    q('ccStrip').style.background = gradient ? 'linear-gradient(90deg,' + stops.join(',') + ')' : solid;
    preview.replaceChildren();
    if (!error) appendStyledText(preview,encode(field.value || 'Beyond Conversation.'));
    q('ccCopy').textContent = '复制';
    for (const button of q('ccPalette').children) {
      button.setAttribute('aria-pressed',String(Number(button.dataset.index) === quick));
    }
  }

  function renderStops() {
    q('ccStops').replaceChildren();
    selected().forEach((value,index) => {
      const row = document.createElement('div');
      const picker = document.createElement('input');
      const code = document.createElement('input');
      const label = gradient ? '颜色 ' + (index+1) : '文字颜色';
      picker.type = 'color';
      picker.setAttribute('aria-label',label);
      code.setAttribute('aria-label',label + ' RGB');
      code.spellcheck = false;
      code.autocomplete = 'off';
      code.maxLength = 7;
      picker.value = code.value = value;
      function change(value) {
        const valid = hex.test(value);
        code.setAttribute('aria-invalid',String(!valid));
        if (valid) {
          if (gradient) stops[index] = value;
          else { quick = -1; solid = value; }
          picker.value = value;
        }
        update();
      }
      picker.addEventListener('input',() => { code.value = picker.value; change(picker.value); });
      code.addEventListener('input',() => {
        const value = code.value.toLowerCase();
        change(value.startsWith('#') ? value : '#' + value);
      });
      code.addEventListener('blur',() => {
        if (code.getAttribute('aria-invalid') !== 'true') code.value = picker.value;
      });
      row.append(picker,code);
      if (gradient && stops.length > 2) {
        const remove = document.createElement('button');
        remove.textContent = '×';
        remove.setAttribute('aria-label','移除' + label);
        remove.addEventListener('click',() => {
          stops.splice(index,1);
          refresh();
          q('ccAdd').focus();
        });
        row.appendChild(remove);
      }
      q('ccStops').appendChild(row);
    });
  }
  function refresh() {
    const enabled = CHAT_COLOR && !muted;
    q('ccEnable').disabled = !CHAT_COLOR;
    q('ccEnable').setAttribute('aria-checked',String(enabled));
    q('ccDisabled').hidden = enabled;
    q('ccDisabled').textContent = CHAT_COLOR ? '本页已关闭颜色显示，打开后可继续编辑。' : '服务器已关闭彩色聊天，消息会保留原始色码。';
    q('ccEditor').hidden = !enabled;
    q('ccSolid').setAttribute('aria-pressed',String(!gradient));
    q('ccGradient').setAttribute('aria-pressed',String(gradient));
    q('ccPalette').hidden = gradient;
    q('ccActions').hidden = !gradient;
    q('ccAdd').disabled = stops.length >= 8;
    renderStops();
    update();
  }

  function insert() {
    if (!CHAT_COLOR || muted || q('ccInsert').disabled) return;
    const markdown = window.DChatMarkdown.active();
    const editor = markdown ? q('markdownSource') : inputEl;
    const placeholder = gradient && !field.value;
    const code = q('ccCode').textContent;
    const offset = placeholder ? code.indexOf('>') + 1 : code.length;
    const length = placeholder ? '渐变文字'.length : 0;
    let node;
    if (markdown) {
      const at = editor.selectionEnd;
      editor.setRangeText(code,at,at,'end');
      editor.setSelectionRange(at + offset,at + offset + length);
    } else {
      // Append a text node so existing attachment chips and multiline drafts survive.
      node = document.createTextNode(code);
      editor.appendChild(node);
    }
    editor.dispatchEvent(new Event('input',{bubbles:true}));
    saveDraft();
    window.DChatCenter.close();
    const focus = () => {
      if (!q('roomCenter').hidden) return;
      if (markdown && q('markdownEditor').dataset.view === 'preview') {
        q('markdownEditor').querySelector('[data-md-view="split"]').click();
      }
      editor.focus();
      if (node?.isConnected) {
        const range = new Range();
        range.setStart(node,offset);
        range.setEnd(node,offset+length);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }
    };
    if (q('roomCenter').hidden) focus();
    else window.addEventListener('popstate',focus,{once:true});
  }

  function handle(raw) {
    const request = command(raw);
    if (!request) return false;
    const {action} = request;
    if (action === 'invalid' || inputEl.querySelector('.chip')) {
      add('err','请单独输入 /chatcolor help、choose、gradient、on 或 off。');
      return true;
    }
    clearComposer();
    saveDraft();
    if (['on','off','0','1'].includes(action)) {
      muted = action === 'off' || action === '0';
      refresh();
      add('sys',!CHAT_COLOR ? '服务器已关闭彩色聊天' : muted ? '本页彩色文字已关闭' : '本页彩色文字已开启');
      return true;
    }
    gradient = action !== 'choose';
    if (request.stops) stops = request.stops;
    field.value = request.text || '';
    q('ccHelp').open = action === 'help';
    window.DChatCenter.open('cmd');
    if (q('ccHelp').open) q('ccHelp').scrollIntoView({block:'nearest'});
    else if (!q('ccEditor').hidden) field.focus();
    return true;
  }

  colors.forEach((color,i) => {
    const button = document.createElement('button');
    button.style.backgroundColor = color;
    button.dataset.index = i;
    button.title = '&' + digits[i] + ' · ' + color;
    button.setAttribute('aria-label',button.title);
    button.addEventListener('click',() => { quick = i; solid = color; refresh(); });
    q('ccPalette').appendChild(button);
  });
  q('ccSolid').onclick = () => { gradient = false; refresh(); };
  q('ccGradient').onclick = () => { gradient = true; refresh(); };
  q('ccEnable').onclick = () => { muted = !muted; refresh(); };
  q('ccReverse').onclick = () => { stops.reverse(); refresh(); };
  q('ccAdd').onclick = () => {
    if (stops.length >= 8) return;
    stops.splice(-1,0,blend(stops.slice(-2),0.5));
    refresh();
    q('ccStops').children[stops.length-2].querySelector('input').focus();
  };
  q('ccCopy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(q('ccCode').textContent);
      q('ccCopy').textContent = '已复制';
      clearTimeout(feedback);
      feedback = setTimeout(() => { q('ccCopy').textContent = '复制'; },1600);
    } catch {
      const range = new Range();
      range.selectNodeContents(q('ccCode'));
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      q('ccError').hidden = false;
      q('ccError').textContent = '已选中色码，请手动复制。';
    }
  };
  q('ccInsert').onclick = insert;
  field.addEventListener('input', update);
  return {handle, refresh, muted:() => muted, reset() { field.value = ''; update(); }};
})();
