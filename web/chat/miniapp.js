// All message types use the same opt-in viewer. No app runs during message replay.
window.DChatMiniApp = (() => {
  const limit = 1024 * 1024;
  const isHtml = name => /\.html?$/i.test(name);
  const isDocument = text => /^\s*(?:<!doctype\s+html\s*>\s*)?<html(?:\s[^>]*)?>[\s\S]*<\/html>\s*$/i.test(text);
  let current = null;

  function stop(reason = '') {
    const job = current;
    if (!job) return;
    current = null;
    job.abort.abort();
    job.port?.close();
    job.observer.disconnect();
    clearTimeout(job.timeout);
    job.card.closest('.msg')?.classList.remove('app-open');
    job.frame?.remove();
    job.run.textContent = reason ? '重试' : '运行';
    job.status.textContent = reason || '仅运行可信内容，请勿输入密码。';
    job.status.classList.toggle('error',!!reason);
    job.expand.hidden = true;
    job.card.classList.remove('mini-active','mini-large');
  }

  function display(job, source) {
    if (current !== job) return;
    if (!source.trim() || source.includes('\0')) {
      stop('请使用非空的 UTF-8 HTML 文档。');
      return;
    }
    if (new Blob([source]).size > limit) {
      stop('小程序超过 1 MiB，无法在聊天中运行。');
      return;
    }
    job.status.textContent = '正在打开隔离环境…';
    const frame = document.createElement('iframe');
    job.frame = frame;
    frame.title = 'HTML 小程序隔离窗口';
    frame.sandbox = 'allow-scripts';
    frame.referrerPolicy = 'no-referrer';
    frame.src = '/miniapp/runner';
    frame.addEventListener('load',() => {
      if (current !== job) return;
      const channel = new MessageChannel();
      job.port = channel.port1;
      job.port.onmessage = ({data}) => {
        if (current !== job) return;
        if (data === 'ready') job.port.postMessage(source);
        if (data === 'loaded') {
          clearTimeout(job.timeout);
          job.port.close();
          job.status.textContent = '用户分享 · 隔离运行中，请勿输入密码。';
          job.card.dispatchEvent(new Event('app-ready'));
          job.expand.hidden = false;
          job.expand.textContent = '展开';
        }
      };
      // The runner has an opaque origin. Only an empty channel goes to the frame;
      // the private port carries plain HTML without URLs, credentials or tickets.
      frame.contentWindow.postMessage('dchat:init','*',[channel.port2]);
    },{once:true});
    clearTimeout(job.timeout);
    job.timeout = setTimeout(() => stop('加载超时，请检查浏览器是否支持隔离窗口。'),10000);
    job.card.closest('.msg')?.classList.add('app-open');
    job.card.appendChild(frame);
    job.card.scrollIntoView({block:'nearest'});
  }

  async function read(job) {
    if (current !== job || job.reading) return;
    job.reading = true;
    try {
      const blob = await fetchFileBlob(job.id,{signal:job.abort.signal,limit});
      if (current !== job) return;
      if (blob.size > limit) throw new Error('小程序超过 1 MiB，仍可下载文件。');
      let text;
      try { text = new TextDecoder('utf-8',{fatal:true}).decode(await blob.arrayBuffer()); }
      catch { throw new Error('请使用 UTF-8 编码的 HTML 文件。'); }
      display(job,text);
    } catch (error) {
      if (current !== job) return;
      fileTickets.delete(job.id);
      stop(error.message || '附件读取失败，请重试。');
    }
  }

  function start(job) {
    if (current?.card === job.card) { stop(); return; }
    stop();
    current = job;
    job.abort = new AbortController();
    job.run.textContent = '停止';
    job.card.classList.add('mini-active');
    job.status.classList.remove('error');
    job.status.textContent = '正在读取小程序…';
    job.observer = new MutationObserver(() => { if (!job.card.isConnected && current === job) stop(); });
    job.observer.observe(job.card.parentElement,{childList:true});
    if (job.card.closest('#log')) job.observer.observe(logEl,{childList:true,subtree:true});
    if (!job.id) { display(job,job.source); return; }
    job.timeout = setTimeout(() => stop('读取超时，请重试。'),30000);
    if (fileTickets.has(job.id)) read(job);
    else if (!send('INPUT\t/get ' + job.id)) stop('连接已断开，请重试。');
  }

  function card({id, name, source, standalone = false}) {
    const box = document.createElement('div');
    box.className = 'mini-card';
    const bar = document.createElement('div');
    bar.className = 'mini-bar';
    const title = document.createElement('strong');
    title.textContent = 'HTML 小程序';
    const status = document.createElement('div');
    status.className = 'mini-status';
    status.setAttribute('role','status');
    status.textContent = '仅运行可信内容，请勿输入密码。';
    const run = document.createElement('button');
    run.type = 'button';
    run.className = 'mini-run';
    run.textContent = '运行';
    const expand = document.createElement('button');
    expand.type = 'button';
    expand.className = 'ghost mini-expand';
    expand.hidden = true;
    expand.onclick = () => {
      expand.textContent = box.classList.toggle('mini-large') ? '收起' : '展开';
      box.scrollIntoView({block:'nearest'});
    };
    run.addEventListener('click',() => start({id,source,card:box,run,expand,status}));
    bar.appendChild(title);
    if (id) {
      const link = document.createElement('a');
      link.textContent = '下载';
      prepareFileLink(link,id,name);
      bar.appendChild(link);
    }
    bar.append(expand,run);
    box.append(bar,status);
    if (!standalone && !id && isDocument(source)) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      const code = document.createElement('pre');
      summary.textContent = '查看源代码';
      code.textContent = source;
      details.append(summary,code);
      box.appendChild(details);
    }
    return box;
  }
  window.addEventListener('pagehide',() => stop());
  return {
    card, isHtml, isDocument, stop,
    onFile(id) { if (current?.id === id && id) read(current); },
    onError(text) {
      if (!current?.id || window.DChatMediaStatus.failedId(text) !== current.id) return false;
      stop('附件不存在或已过期。');
      return true;
    }
  };
})();
