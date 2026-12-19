// Publish only the HTML deliberately included in a new group message. File
// references copied from history never grant permission to share the file.
window.DChatAppLinks = (() => {
  const notice = document.getElementById('appShareNotice');
  const checkbox = document.getElementById('sharePublic');
  const listed = document.getElementById('shareListed');
  checkbox.onchange = () => { listed.disabled = !checkbox.checked; };
  const attached = new WeakMap();
  const available = () => viewRoom() &&
    roomBuf.some(r => r[1] === viewRoom() && ['hall','group'].includes(r[2]));
  const htmlFiles = () => Array.from(inputEl.querySelectorAll('.chip'),el => attached.get(el)).filter(Boolean);

  function inline(text) {
    if (window.DChatMiniApp.isDocument(text)) return [text];
    if (!text.includes('```')) return [];
    const blocks = [];
    let fence = false, html = false, lines = [];
    for (const line of text.split(/\r?\n/)) {
      if (/^\s*```/.test(line)) {
        if (fence && html && lines.join('').trim()) blocks.push(lines.join('\n'));
        html = !fence && /^\s*```\s*html?\s*$/i.test(line);
        fence = !fence;
        lines = [];
      } else if (html) lines.push(line);
    }
    return blocks;
  }

  function refresh() {
    if (!available()) { notice.hidden = true; return; }
    const md = window.DChatMarkdown?.active();
    const text = md ? window.DChatMarkdown.value().trim() : composerText();
    notice.hidden = !((md || !text.startsWith('/')) &&
      ((!md && htmlFiles().length) || inline(text).length));
  }

  async function prepare(text, markdown) {
    if (!available() || !checkbox.checked || (!markdown && text.startsWith('/'))) return '';
    const publish = listed.checked;
    const files = markdown ? [] : htmlFiles();
    const sources = inline(text).map(src => new Blob([src]));
    const items = [...files,...sources];
    if (!items.length) return '';
    if (items.length > 8 || items.reduce((n,item) => n + item.size,0) > 1048576)
      throw new Error('一次最多公开 8 个网页，合计 1 MiB。可取消生成公开链接后再发送。');
    const encoded = [];
    for (const item of items) {
      const bytes = new Uint8Array(await item.arrayBuffer());
      if (!bytes.length || bytes.includes(0)) throw new Error('空文件或二进制文件无法生成网页链接。');
      try { new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
      catch { throw new Error('公开网页需要 UTF-8 编码，请检查文件或取消分享。'); }
      let binary = '';
      for (let i=0;i<bytes.length;i+=8192)
        binary += String.fromCharCode(...bytes.subarray(i,i+8192));
      encoded.push(btoa(binary));
    }
    return {op:publish ? 'SEND_LISTED' : 'SEND_APP', data:encoded.join(',')};
  }

  const format = /^(https?:\/\/[^/\s]+)\/room\/([a-z0-9_-]{2,64})\/([0-9a-f]{48})$/;
  function extract(text) {
    const links = [];
    const lines = text.split('\n');
    while (lines.length) {
      const match = format.exec(lines.at(-1));
      if (!match || match[1] !== location.origin) break;
      links.unshift({url:lines.pop(),room:match[2],token:match[3]});
    }
    return {text:links.length ? lines.join('\n') : text,links};
  }
  function append(host, links, own) {
    for (const item of links) {
      const box = document.createElement('div');
      box.className = 'app-link';
      box.dataset.appId = item.token;
      const open = document.createElement('a');
      open.href = item.url;
      open.target = '_blank';
      open.rel = 'noopener noreferrer';
      open.textContent = '打开公开网页 ↗';
      const url = document.createElement('code');
      url.textContent = item.url;
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'ghost';
      copy.textContent = '复制链接';
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(item.url);
          copy.textContent = '已复制';
          setTimeout(() => {copy.textContent = '复制链接';},1600);
        } catch {
          getSelection().selectAllChildren(url);
          copy.textContent = '请手动复制';
        }
      };
      box.append(open,copy);
      if (own) {
        const revoke = document.createElement('button');
        revoke.type = 'button';
        revoke.className = 'ghost';
        revoke.textContent = '撤销';
        revoke.onclick = () => {
          if (!confirm('撤销这个公开链接？已打开的网页和群内原消息仍会保留。')) return;
          if (!send('APP_REVOKE\t' + item.room + '\t' + item.token)) add('err','连接已断开，请稍后重试');
        };
        box.appendChild(revoke);
      }
      box.appendChild(url);
      host.appendChild(box);
    }
  }
  let myApps;
  function list(paths) {
    myApps.replaceChildren();
    if (!paths.length) myApps.textContent = '暂无公开链接。';
    for (const path of paths) append(myApps,extract(location.origin + path).links,true);
  }
  function revoked(token,ok) {
    if (!ok) { add('err','链接已撤销或你没有撤销权限。'); return; }
    for (const box of document.querySelectorAll('.app-link')) {
      if (box.dataset.appId === token) box.textContent = '公开链接已撤销';
    }
  }

  window.addEventListener('DOMContentLoaded',() => {
    myApps = document.getElementById('myAppList');
    document.getElementById('myAppLinks').addEventListener('click',() => {
      myApps.textContent = send('APP_LIST') ? '正在加载…' : '连接已断开，请重试。';
    });
    document.getElementById('markdownSource').addEventListener('input',refresh);
    const observer = new MutationObserver(refresh);
    observer.observe(inputEl,{childList:true,subtree:true,characterData:true});
    observer.observe(document.getElementById('markdownEditor'),{attributes:true,attributeFilter:['hidden']});
  });
  return {refresh,prepare,extract,append,revoked,list,attach:(chip,file)=>attached.set(chip,file)};
})();
