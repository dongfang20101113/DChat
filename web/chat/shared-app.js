(() => {
  const viewer = document.getElementById('viewer');
  const payload = document.getElementById('payload');
  try {
    const bytes = Uint8Array.from(atob(payload.content.textContent), c => c.charCodeAt(0));
    const source = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    const card = window.DChatMiniApp.card({source,standalone:true});
    viewer.appendChild(card);
    const run = card.querySelector('.mini-run');
    // Count the first successful load only. No event data from the sandbox.
    card.addEventListener('app-ready',async () => {
      try {
        const app = location.pathname.split('/').filter(Boolean).pop();
        const key = 'dchat_plaza_seed';
        let seed = localStorage.getItem(key);
        if (!seed) {
          seed = crypto.randomUUID();
          localStorage.setItem(key,seed);
        }
        const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(seed+app));
        const visitor = Array.from(new Uint8Array(digest,0,24),n=>n.toString(16).padStart(2,'0')).join('');
        const record = event => fetch('/apps/activity',{method:'POST',credentials:'omit',
          headers:{'X-App-Event':event,'X-App-Id':app,'X-App-Visitor':visitor}});
        const response = await record('open');
        if (!response.ok) return;
        let seconds = 0, previous = performance.now();
        const timer = setInterval(() => {
          if (!card.querySelector('iframe')) { clearInterval(timer); return; }
          const now = performance.now();
          if (!document.hidden) seconds += Math.min(1,(now-previous)/1000);
          previous = now;
          if (seconds >= 15) {
            clearInterval(timer);
            record('engaged').catch(()=>{});
          }
        },1000);
      } catch { /* Storage and analytics are optional. */ }
    },{once:true});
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
