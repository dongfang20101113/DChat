// Opaque browser session helpers. No password or bearer token enters browser storage.
(() => {
  async function request(path, options = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      return await fetch(path, {cache:'no-store', credentials:'same-origin',
        signal:controller.signal, ...options});
    } finally { clearTimeout(timeout); }
  }
  window.DChatAuth = {
    async state() {
      if (location.protocol !== 'https:') return false;
      const response = await request('/auth/state');
      if (!response.ok) throw new Error('会话检查失败');
      return (await response.json()).authenticated === true;
    },
    async redeem(ticket) {
      if (location.protocol !== 'https:') return false;
      const response = await request('/auth/session', {method:'POST',
        headers:{'Content-Type':'application/x-www-form-urlencoded'},
        body:'ticket=' + encodeURIComponent(ticket)});
      return response.ok;
    },
    async logout() {
      if (location.protocol !== 'https:') return true;
      const response = await request('/auth/logout', {method:'POST'});
      return response.ok;
    }
  };
})();
