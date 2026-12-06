// One retry timer per page. Offline time does not consume backoff attempts.
(() => {
  function create(run, onState, isOnline = () => navigator.onLine !== false,
                  schedule = setTimeout, cancel = clearTimeout, random = Math.random) {
    let timer = null;
    let active = false;
    let failures = 0;
    const clear = () => { if (timer !== null) cancel(timer); timer = null; };
    const queue = () => {
      if (!active || timer !== null) return;
      if (!isOnline()) { onState('offline', 0); return; }
      const base = Math.min(30000, 2000 * 2 ** Math.min(failures, 4));
      const delay = Math.round(base * (0.8 + random() * 0.4));
      failures++;
      onState('waiting', delay);
      timer = schedule(() => {
        timer = null;
        if (!active) return;
        if (!isOnline()) { onState('offline', 0); return; }
        onState('connecting', 0);
        run();
      }, delay);
    };
    return {
      start() { active = true; queue(); },
      connecting() { clear(); onState('connecting', 0); },
      success() { clear(); active = false; failures = 0; onState('connected', 0); },
      stop() { clear(); active = false; failures = 0; onState('stopped', 0); },
      offline() { if (active) { clear(); onState('offline', 0); } },
      online() { if (active) { clear(); onState('connecting', 0); run(); } },
      retryNow() {
        if (!active) return false;
        clear();
        if (!isOnline()) { onState('offline', 0); return false; }
        onState('connecting', 0); run(); return true;
      },
      pending() { return timer !== null; },
      active() { return active; }
    };
  }
  window.DChatReconnect = {create};
})();
