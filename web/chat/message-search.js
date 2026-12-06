(() => {
  const panel = document.getElementById('messageSearch');
  const toggle = document.getElementById('searchToggle');
  const close = document.getElementById('searchClose');
  const form = document.getElementById('messageSearchForm');
  const queryInput = document.getElementById('messageSearchQuery');
  const senderInput = document.getElementById('messageSearchSender');
  const status = document.getElementById('messageSearchStatus');
  const results = document.getElementById('messageSearchResults');
  const more = document.getElementById('messageSearchMore');
  const banner = document.getElementById('historyViewBanner');
  const latest = document.getElementById('returnLatest');
  let serial = 0;
  let activeId = '';
  let searchRoom = '';
  let searchQuery = '';
  let searchSender = '';
  let nextBefore = 0;
  let pending = false;
  let timeout = null;
  let historyMode = false;
  let targetSeq = '';

  function decode(value) {
    try {
      return new TextDecoder().decode(Uint8Array.from(atob(value || ''), c => c.charCodeAt(0)));
    } catch (_) { return ''; }
  }
  function showPanel() {
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    queryInput.focus();
  }
  function hidePanel() {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.focus();
  }
  function resetResults() {
    clearTimeout(timeout);
    activeId = '';
    pending = false;
    nextBefore = 0;
    results.replaceChildren();
    more.hidden = true;
    more.disabled = false;
  }
  function markMatch(container, value) {
    const at = value.toLocaleLowerCase().indexOf(searchQuery.toLocaleLowerCase());
    if (at < 0) { container.textContent = value; return; }
    container.append(document.createTextNode(value.slice(0, at)));
    const mark = document.createElement('mark');
    mark.textContent = value.slice(at, at + searchQuery.length);
    container.append(mark, document.createTextNode(value.slice(at + searchQuery.length)));
  }
  function request(before = 0) {
    const room = viewRoom() || 'hall';
    const query = queryInput.value.trim();
    const sender = senderInput.value.trim();
    if (!loggedIn) { status.textContent = '登录后可搜索消息。'; return; }
    if (!query) { status.textContent = '请输入要搜索的内容。'; queryInput.focus(); return; }
    if (new TextEncoder().encode(query).length > 200 ||
        new TextEncoder().encode(sender).length > 64) {
      status.textContent = '搜索词或昵称太长。'; return;
    }
    if (pending) return;
    if (!before || room !== searchRoom || query !== searchQuery || sender !== searchSender)
      resetResults();
    searchRoom = room;
    searchQuery = query;
    searchSender = sender;
    activeId = Date.now().toString(36) + (++serial).toString(36);
    pending = true;
    more.disabled = true;
    status.textContent = before ? '正在加载更早结果…' : '正在搜索…';
    if (!send('SEARCH\t' + activeId + '\t' + room + '\t' +
              query.replace(/\t/g, ' ') + '\t' + sender.replace(/\t/g, ' ') + '\t' + before)) {
      pending = false;
      status.textContent = '连接尚未恢复，请稍后重试。';
      return;
    }
    timeout = setTimeout(() => {
      if (!pending) return;
      pending = false;
      more.disabled = false;
      status.textContent = '搜索未收到回复，请重试。';
    }, 8000);
  }
  function addHit(frame) {
    if (frame[1] !== activeId || frame[2] !== searchRoom) return;
    const seq = frame[3];
    if (!/^\d+$/.test(seq)) return;
    const sender = decode(frame[5]);
    const text = decode(frame[6]);
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'message-search-hit';
    row.setAttribute('role', 'listitem');
    const meta = document.createElement('span');
    meta.className = 'message-search-meta';
    meta.textContent = sender + (frame[4] ? ' · ' + frame[4] : '');
    const excerpt = document.createElement('span');
    excerpt.className = 'message-search-excerpt';
    markMatch(excerpt, text.replace(/\s+/g, ' '));
    row.append(meta, excerpt);
    row.addEventListener('click', () => {
      if (!send('SEARCH_OPEN\t' + searchRoom + '\t' + seq))
        status.textContent = '连接尚未恢复，无法定位消息。';
    });
    results.appendChild(row);
  }
  function onHistoryOpened(room, seq) {
    rememberScroll();
    saveDraft();
    wantRoom = room;
    if (location.pathname !== '/room/' + encodeURIComponent(room))
      history.pushState({room}, '', '/room/' + encodeURIComponent(room));
    syncRoomLink();
    const match = roomBuf.find(row => row[1] === room);
    whereEl.textContent = match ? match[3] || room : room;
    document.querySelectorAll('#roomItems .room').forEach(row => {
      const selected = row.dataset.roomId === room;
      row.classList.toggle('on', selected);
      row.setAttribute('aria-current', selected ? 'page' : 'false');
    });
    historyMode = true;
    targetSeq = seq;
    banner.hidden = false;
    hidePanel();
  }
  function onReplayFinished() {
    if (!historyMode || !targetSeq) return false;
    const row = [...logEl.querySelectorAll('.msg[data-history-seq]')]
      .find(item => item.dataset.historySeq === targetSeq);
    targetSeq = '';
    if (!row) return false;
    row.classList.add('search-target');
    row.setAttribute('tabindex', '-1');
    row.scrollIntoView({block:'center'});
    row.focus({preventScroll:true});
    return true;
  }
  function leaveHistory() {
    historyMode = false;
    targetSeq = '';
    banner.hidden = true;
  }
  function returnLatest() {
    if (!historyMode) return;
    const room = viewRoom() || 'hall';
    leaveHistory();
    send('INPUT\t/open ' + room);
  }
  function onRoomChanged() {
    resetResults();
    status.textContent = '搜索当前会话中仍保留的消息。';
  }

  toggle.addEventListener('click', () => panel.hidden ? showPanel() : hidePanel());
  close.addEventListener('click', hidePanel);
  form.addEventListener('submit', event => { event.preventDefault(); request(); });
  more.addEventListener('click', () => { if (nextBefore) request(nextBefore); });
  latest.addEventListener('click', returnLatest);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) hidePanel();
  });
  window.__MESSAGE_SEARCH_FRAME__ = frame => {
    if (frame[0] === 'SEARCH_HIT') { addHit(frame); return true; }
    if (frame[0] === 'SEARCH_END' && frame[1] === activeId) {
      clearTimeout(timeout);
      pending = false;
      nextBefore = Number(frame[2]) || 0;
      more.hidden = !nextBefore;
      more.disabled = false;
      status.textContent = results.childElementCount ?
        `找到 ${results.childElementCount} 条消息${nextBefore ? '，还有更早结果' : ''}` :
        '没有匹配的消息。';
      return true;
    }
    if (frame[0] === 'SEARCH_ERROR' && frame[1] === activeId) {
      clearTimeout(timeout);
      pending = false;
      more.disabled = false;
      status.textContent = decode(frame[2]) || '搜索失败，请重试。';
      return true;
    }
    if (frame[0] === 'SEARCH_OPENED') {
      onHistoryOpened(frame[1], frame[2]);
      return true;
    }
    return false;
  };
  window.DChatMessageSearch = {onReplayFinished, leaveHistory, returnLatest, onRoomChanged};
})();
