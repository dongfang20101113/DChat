// Shared avatar display. One request per user per page; the server supplies WebP only.
(() => {
  const images = new Map();
  function key(nick) {
    return Array.from(new TextEncoder().encode(nick), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  async function load(nick) {
    if (!nick) return null;
    if (!images.has(nick)) {
      images.set(nick, fetch('/avatar/' + key(nick) + '?optional=1', {cache:'no-store'}).then(async (response) => {
        if (!response.ok || response.status === 204) return null;
        const blob = await response.blob();
        return blob.type === 'image/webp' ? URL.createObjectURL(blob) : null;
      }).catch(() => null));
    }
    return images.get(nick);
  }
  function decorate(node, nick) {
    node.dataset.avatarNick = nick;
    node.textContent = (nick || '?').trim().slice(0, 1).toUpperCase();
    load(nick).then((url) => {
      if (!url || node.dataset.avatarNick !== nick || !node.isConnected) return;
      const img = document.createElement('img');
      img.src = url;
      img.alt = '';
      node.appendChild(img);
    });
  }
  function refresh(nick) {
    const old = images.get(nick);
    images.delete(nick);
    if (old) old.then((url) => { if (url) URL.revokeObjectURL(url); });
    document.querySelectorAll('[data-avatar-nick]').forEach((node) => {
      if (node.dataset.avatarNick === nick) decorate(node, nick);
    });
  }
  window.DChatAvatar = {decorate, refresh};
})();
