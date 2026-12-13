(() => {
  const viewer = document.getElementById('viewer');
  const payload = document.getElementById('payload');
  try {
    const bytes = Uint8Array.from(atob(payload.content.textContent), c => c.charCodeAt(0));
    const source = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    const card = window.DChatMiniApp.card({source,standalone:true});
    viewer.appendChild(card);
    const run = card.querySelector('.mini-run');
    run.click();
    window.addEventListener('pageshow', e => {
      if (e.persisted) location.reload();
    });
  } catch {
    viewer.textContent = '无法打开此网页，请联系分享者。';
  }
  payload.remove();
  const copy = document.getElementById('copy');
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(location.origin + location.pathname);
      copy.textContent = '已复制';
    } catch { copy.textContent = '请复制地址栏网址'; }
    setTimeout(() => {copy.textContent = '复制链接';},1800);
  };
})();
