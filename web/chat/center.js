// A routed view on the active chat connection. Keep the composer and message DOM intact.
function q(id) { return document.getElementById(id); }
let myRole = 'member';
let panelRoom = '';
function closePanel() { window.DChatCenter.close(); }

window.DChatCenter = (() => {
  const page = q('roomCenter');
  const links = [...page.querySelectorAll('nav a[data-tab]')];
  const title = document.title;
  const path = id => '/room/' + encodeURIComponent(id);
  let tab = '', target = '', kind = '', announcement = '', ready = false;
  let returnFocus, saved, actionUntil = 0;

  function notice(level, text) {
    if (!target || (level !== 'err' && (level !== 'sys' || Date.now() > actionUntil))) return;
    if (tab === 'cmd' && q('banResult').textContent && Date.now() <= actionUntil) {
      showBanResult(text,level === 'err');
      return;
    }
    q('rcStatus').classList.toggle('error', level === 'err');
    q('rcStatus').textContent = text;
  }
  function clearStatus() {
    actionUntil = 0;
    q('rcStatus').textContent = '';
    q('banResult').textContent = '';
  }
  function render(load = false) {
    if (!target) return;
    page.inert = q('login').style.display !== 'none';
    const room = roomBuf.find(row => row[1] === target);
    const available = loggedIn && ready && currentRoom === target && panelRoom === target && !!room;
    q('rcContent').hidden = !available;
    q('rcWait').hidden = available;
    q('rcSettings').hidden = true;
    if (!available) {
      q('rcWait').textContent = loggedIn ? '正在同步房间信息…' : '正在等待连接…';
      return;
    }
    const group = kind === 'group';
    const owner = myRole === 'owner';
    const admin = group && (owner || myRole === 'admin');
    const name = room[3] || target;
    const user = window.__MINE__ || '';
    if (q('rcUser').textContent !== user) {
      q('rcUser').textContent = user;
      window.DChatAvatar.decorate(q('rcFace'), user);
    }
    q('rcSettings').hidden = tab !== 'manage' || !admin;
    q('rcSettings').href = path(target) + '/settings';
    q('rcName').textContent = q('rcMembersTitle').textContent = name;
    q('rcRole').textContent = group ? roleText(myRole) : kind === 'dm' ? '私聊' : '公共大厅';
    q('rcMeta').textContent = group ? 'ID  ' + target + '   ·   ' + room[4] + ' / ' + room[5] + ' 位成员'
      : kind === 'dm' ? '一对一会话' : '所有在线用户均可参与';
    q('rcAnn').textContent = announcement || '暂无公告';
    q('rcAnnouncement').hidden = !group && !announcement;
    q('rcAnnEdit').hidden = q('rcAudit').hidden = !admin;
    q('rcNick').hidden = q('rcRisk').hidden = !group;
    q('rcExplore').hidden = group;
    q('deleteGo').hidden = !owner;
    q('rcLeaveHint').textContent = owner ? '解散后，所有成员都将失去此群组。' : '退出后需要重新加入才能参与讨论。';
    if (!load) return;
    if (tab === 'bot') window.DChatRoomBot.open(target,name,kind);
    else window.DChatRoomBot.reset();
    if (tab === 'members') q('membersGo').click();
    if (tab === 'online') renderOnline();
    if (tab === 'cmd') window.DChatColorTools?.refresh();
  }

  function resetFields() {
    for (const id of ['annText','nickText','cpNew','cpNew2']) q(id).value = '';
    q('auditGo').textContent = '查看申请';
    q('cmdNick').value = q('banCustom').value = '';
    q('banLength').value = '1h';
    q('banCustom').hidden = q('banHint').hidden = true;
    q('myAppList').replaceChildren();
    q('pendingList').replaceChildren();
    q('memberList').replaceChildren();
    window.DChatRoomBot.reset();
    window.DChatColorTools?.reset();
    clearStatus();
  }
  function settings(f) {
    if (f[0] === 'SETTINGS') {
      const role = f[2] === 'group' ? f[3] : 'member';
      const changed = panelRoom !== f[1] || myRole !== role;
      if (changed) {
        resetFields();
        ready = false;
      }
      panelRoom = f[1];
      kind = f[2];
      myRole = role;
      announcement = '';
    } else if (f[0] === 'SETTING') {
      if (f[1] === 'announcement') {
        announcement = f[2] || '';
        if (announcement && q('annText').value.trim() === announcement) q('annText').value = '';
      }
    } else {
      const first = !ready;
      ready = true;
      render(first);
    }
  }
  function offline() {
    ready = false;
    panelRoom = '';
    myRole = 'member';
    resetFields();
    render();
  }
  function rooms() {
    // A successful leave/delete can move the connection to the lobby.
    if (target && currentRoom && !roomBuf.some(row => row[1] === target)) {
      wantRoom = currentRoom;
      changeDraftRoom(currentRoom);
      syncRoomLink();
      history.replaceState({}, '', path(currentRoom));
      sync();
    } else render();
  }
  function sync() {
    const match = /^\/room\/([^/]+)\/center\/?$/.exec(location.pathname);
    if (!match) {
      if (!target) return;
      page.hidden = true;
      document.body.classList.remove('center-open');
      document.title = title;
      resetFields();
      tab = target = '';
      if (saved?.room === viewRoom() && !saved.bottom) logEl.scrollTop = saved.top;
      else if (roomUnread.get(viewRoom()) && unreadDividerEl.isConnected) logEl.scrollTop = unreadDividerEl.offsetTop;
      else logEl.scrollTop = logEl.scrollHeight;
      updateUnreadIndicator();
      if (loggedIn) (returnFocus?.getClientRects().length ? returnFocus : q('btnPanel')).focus({preventScroll:true});
      return;
    }
    if (!target) {
      window.DChatMiniApp.stop();
      returnFocus = document.activeElement;
      saved = {room:viewRoom(), top:logEl.scrollTop, bottom:nearBottom()};
      document.body.classList.remove('drawer');
      q('menu').setAttribute('aria-expanded', 'false');
      document.body.classList.add('center-open');
      page.hidden = false;
    }
    target = decodeURIComponent(match[1]);
    const requested = new URLSearchParams(location.search).get('tab');
    const active = links.find(link => link.dataset.tab === requested) || links[0];
    tab = active.dataset.tab;
    if (tab !== 'account') q('rcPassword').reset();
    clearStatus();
    q('rclose').href = path(target);
    q('rcTitle').textContent = active.querySelector('span').textContent;
    document.title = q('rcTitle').textContent + ' · DChat';
    for (const link of page.querySelectorAll('a[data-tab]')) {
      link.href = path(target) + '/center?tab=' + link.dataset.tab;
    }
    for (const link of links) {
      if (link === active) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
      q('ptab-' + link.dataset.tab).hidden = link !== active;
    }
    render(true);
    page.scrollTop = 0;
    active.scrollIntoView({block:'nearest', inline:'nearest'});
    if (loggedIn) q('rcTitle').focus({preventScroll:true});
  }
  function open(name = 'manage') {
    const id = viewRoom() || 'hall';
    history.pushState({center:true}, '', path(id) + '/center?tab=' + name);
    sync();
  }
  function close() {
    if (!target) return;
    if (history.state?.center) history.back();
    else {
      history.replaceState({}, '', path(target));
      sync();
    }
  }

  q('btnPanel').addEventListener('click', () => open());
  q('rcHttp').hidden = window.isSecureContext;
  page.addEventListener('click', e => {
    const link = e.target.closest('a');
    if (!link || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (link === q('rclose')) { e.preventDefault(); close(); }
    else if (link.dataset.tab) {
      e.preventDefault();
      history.replaceState(history.state, '', link.href);
      sync();
    }
  });
  page.addEventListener('click', e => {
    if (!e.target.closest('button')) return;
    if (!loggedIn || ws?.readyState !== WebSocket.OPEN || !ready || target !== currentRoom || target !== panelRoom) {
      e.preventDefault();
      e.stopPropagation();
      notice('err', '房间连接尚未就绪，请稍后重试。');
      return;
    }
    if (e.isTrusted) {
      clearStatus();
      actionUntil = Date.now() + 10000;
    }
  }, true);
  document.addEventListener('keydown', e => {
    if (target && loggedIn && e.key === 'Escape' && !e.isComposing) close();
  });
  window.addEventListener('popstate', sync);
  window.addEventListener('DOMContentLoaded', sync);
  return {open, close, sync, settings, rooms, offline, notice};
})();
