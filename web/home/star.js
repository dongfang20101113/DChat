(() => {
  'use strict';
  const result = document.body.dataset.result;
  if (result) {
    const state = new URLSearchParams(location.search).get('state');
    history.replaceState(null, '', '/');
    if (state && 'BroadcastChannel' in window) {
      const channel = new BroadcastChannel('dchat-star-' + state);
      channel.postMessage(result);
      channel.close();
      if (result === 'ok') setTimeout(() => window.close(), 1200);
    }
    return;
  }
  const button = document.getElementById('githubStar');
  if (!button || document.body.dataset.star !== 'true' || location.protocol !== 'https:') return;
  const notice = document.getElementById('starNotice');
  let timer, channel, expiry;
  function notify(message) {
    clearTimeout(timer);
    notice.textContent = message;
    notice.hidden = false;
    timer = setTimeout(() => {notice.hidden = true;}, 5500);
  }
  function finish(value) {
    clearTimeout(expiry);
    channel?.close();
    button.disabled = false;
    if (value === 'ok') {
      button.classList.add('starred');
      button.disabled = true;
      button.title = '已为 DChat 点星';
      button.setAttribute('aria-label',button.title);
      button.querySelector('span').textContent = '已点星';
      notify('已为 DChat 添加 GitHub 星标，感谢支持！');
    } else if (value === 'cancel') notify('已取消授权，未添加星标。');
    else if (value === 'error') notify('未能确认点星结果，请在 GitHub 仓库查看。');
  }
  button.hidden = false;
  button.onclick = async () => {
    const popup = window.open('about:blank','_blank','popup,width=620,height=760');
    if (!popup) {notify('请允许本站打开 GitHub 授权窗口后重试。'); return;}
    popup.opener = null;
    popup.document.title = '正在连接 GitHub…';
    clearTimeout(expiry);
    channel?.close();
    button.disabled = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(),10000);
    try {
      const response = await fetch('/github/star/start', {
        method:'POST', headers:{'X-DChat-Star':'1'}, referrerPolicy:'same-origin',
        cache:'no-store', signal:controller.signal
      });
      if (!response.ok) throw new Error();
      const url = new URL(await response.text());
      const state = url.searchParams.get('state');
      if (url.origin !== 'https://github.com' || url.pathname !== '/login/oauth/authorize' ||
          !/^[a-f0-9]{64}$/.test(state) || popup.closed) throw new Error();
      if ('BroadcastChannel' in window) {
        channel = new BroadcastChannel('dchat-star-' + state);
        channel.onmessage = event => finish(event.data);
      }
      popup.location.replace(url.href);
      notify('请在 GitHub 窗口中授权，随后将为 DChat 点星。');
      // GitHub may isolate the popup via COOP, so popup.closed is not a reliable cancellation signal.
      expiry = setTimeout(() => finish('expired'), 600000);
      setTimeout(() => {if (!button.classList.contains('starred')) button.disabled = false;},5000);
    } catch (_) {
      popup.close();
      finish('unavailable');
      notify('暂时无法开始授权，请稍后重试。');
    } finally {clearTimeout(timeout);}
  };
})();
