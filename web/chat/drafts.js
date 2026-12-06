// Drafts stay in this browser tab's session storage and are scoped to account and room.
(() => {
  const prefix = 'dchat_draft_v1:';
  const key = (user, room) => prefix + encodeURIComponent(user) + ':' + encodeURIComponent(room);
  const read = (user, room) => {
    if (!user || !room) return null;
    try {
      const value = JSON.parse(sessionStorage.getItem(key(user, room)) || 'null');
      return value && typeof value.plain === 'string' && typeof value.markdown === 'string' ? value : null;
    } catch (_) { return null; }
  };
  const write = (user, room, draft) => {
    if (!user || !room) return;
    try {
      if (!draft.plain && !draft.markdown) sessionStorage.removeItem(key(user, room));
      else sessionStorage.setItem(key(user, room), JSON.stringify({
        plain:draft.plain.slice(0, 100000), markdown:draft.markdown.slice(0, 100000),
        active:!!draft.active, view:draft.view || 'split',
        selectionStart:Math.max(0, Math.min(100000, Number(draft.selectionStart) || 0)),
        selectionEnd:Math.max(0, Math.min(100000, Number(draft.selectionEnd) || 0)),
        scrollTop:Math.max(0, Math.min(1000000, Number(draft.scrollTop) || 0))}));
    } catch (_) { /* Storage may be unavailable or full. Editing remains usable. */ }
  };
  const clear = (user, room) => {
    if (!user || !room) return;
    try { sessionStorage.removeItem(key(user, room)); } catch (_) {}
  };
  window.DChatDraftStore = {read, write, clear};
})();
