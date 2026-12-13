window.DChatMarkdownRenderer = (appendStyledText = (host, text) => host.append(text)) => {
/** 安全的 Markdown 子集：只创建 DOM 节点，不把用户文本交给 innerHTML。 */
function appendMarkdownInline(host, text) {
  const token = /(<gradient:(?:#[\da-fA-F]{6}:){1,7}#[\da-fA-F]{6}>[^<\r\n]+<\/gradient>|\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
  let last = 0, match;
  while ((match = token.exec(text))) {
    // Leave the whole gradient with the surrounding text so outer ChatColor codes resume.
    if (match[0].startsWith('<gradient:')) continue;
    if (match.index > last) appendStyledText(host, text.slice(last, match.index));
    let node;
    if (match[2]) { node = document.createElement('strong'); appendStyledText(node, match[2]); }
    else if (match[3]) { node = document.createElement('em'); appendStyledText(node, match[3]); }
    else if (match[4]) { node = document.createElement('code'); node.className = 'md-inline-code'; node.textContent = match[4]; }
    else {
      node = document.createElement('a'); node.className = 'md-link';
      node.href = match[6]; node.target = '_blank'; node.rel = 'noopener noreferrer';
      appendStyledText(node, match[5]);
    }
    host.appendChild(node);
    last = token.lastIndex;
  }
  if (last < text.length) appendStyledText(host, text.slice(last));
}
function appendMarkdownText(host, text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let code = null, codeLines = [];
  const finishCode = () => {
    if (!code) return;
    const source = codeLines.join('\n');
    const copy = document.createElement('button');
    copy.type = 'button'; copy.className = 'ghost md-code-copy'; copy.textContent = '复制';
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(source); copy.textContent = '已复制';
        setTimeout(() => { copy.textContent = '复制'; }, 1800);
      } catch (_) { copy.textContent = '复制失败'; }
    });
    const content = document.createElement('code');
    const tokens = /(\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:const|let|var|function|return|class|if|else|import|export|def|async|await)\b)/g;
    let last = 0, match;
    while ((match = tokens.exec(source))) {
      if (match.index > last) content.appendChild(document.createTextNode(source.slice(last, match.index)));
      const span = document.createElement('span');
      span.className = match[0].startsWith('//') ? 'md-syntax-comment' :
        /^["']/.test(match[0]) ? 'md-syntax-string' : 'md-syntax-keyword';
      span.textContent = match[0]; content.appendChild(span); last = tokens.lastIndex;
    }
    if (last < source.length) content.appendChild(document.createTextNode(source.slice(last)));
    code.append(copy, content); host.appendChild(code);
    if (code.dataset.language === 'html' && host.classList.contains('body') && window.DChatMiniApp)
      host.appendChild(window.DChatMiniApp.card({source}));
    code = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      if (code) finishCode();
      else {
        code = document.createElement('pre'); code.className = 'md-code'; codeLines = [];
        if (/^\s*\x60{3}\s*html?\s*$/i.test(line)) code.dataset.language = 'html';
      }
      continue;
    }
    if (code) { codeLines.push(line); continue; }
    if (i + 1 < lines.length && /^\s*\|?\s*:?-{3,}:?(?:\s*\|\s*:?-{3,}:?)+\s*\|?\s*$/.test(lines[i + 1])) {
      const table = document.createElement('table'); table.className = 'md-table';
      const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
      const addRow = (row, header) => {
        const tr = document.createElement('tr');
        for (const cell of cells(row)) { const td = document.createElement(header ? 'th' : 'td');
          appendMarkdownInline(td, cell); tr.appendChild(td); }
        table.appendChild(tr);
      };
      addRow(line, true); i++;
      while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1])) addRow(lines[++i], false);
      host.appendChild(table); continue;
    }
    if (!line.trim()) { const gap = document.createElement('div'); gap.className = 'md-gap'; host.appendChild(gap); continue; }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    const quote = /^>\s?(.*)$/.exec(line);
    const list = /^(\s*)([-*]|\d+\.)\s+(.+)$/.exec(line);
    const block = document.createElement('div');
    block.className = heading ? 'md-heading level-' + heading[1].length :
      quote ? 'md-quote' : list ? 'md-list' : 'md-line';
    if (list) appendStyledText(block, /^\d/.test(list[2]) ? list[2] + ' ' : '• ');
    appendMarkdownInline(block, heading ? heading[2] : quote ? quote[1] : list ? list[3] : line);
    host.appendChild(block);
  }
  finishCode();
}

return appendMarkdownText;
};
