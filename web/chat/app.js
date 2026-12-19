const pageConfig = document.getElementById('dchatConfig').dataset;
window.DCHAT_ROOM = pageConfig.room;
const UPLOAD_MB = Number(pageConfig.uploadMb);
let CHAT_COLOR = pageConfig.chatColor === 'true';
const logEl = document.getElementById('log');
const stateEl = document.getElementById('state');
const inputEl = document.getElementById('input');
const sendEl = document.getElementById('send');
const themeModeEl = document.getElementById('themeMode');
const accentColorEl = document.getElementById('accentColor');
const loginThemeModeEl = document.getElementById('loginThemeMode');
const loginAccentColorEl = document.getElementById('loginAccentColor');
function setAccent(color) {
  return window.DChatTheme.setAccent(color, true);
}
function applyTheme() {
  const mode = themeModeEl.value;
  loginThemeModeEl.value = mode;
  try { localStorage.setItem('dchat_theme', mode); } catch (_) {}
  window.DChatTheme.apply();
  const saved = document.documentElement.style.getPropertyValue('--accent');
  accentColorEl.value = saved || (document.documentElement.dataset.theme === 'light' ? '#6966e9' : '#7775f7');
  loginAccentColorEl.value = accentColorEl.value;
  if (saved) setAccent(saved);
}
try {
  const saved = localStorage.getItem('dchat_theme');
  themeModeEl.value = saved === 'light' || saved === 'system' ? saved : 'dark';
} catch (_) {}
applyTheme();
themeModeEl.addEventListener('change', applyTheme);
loginThemeModeEl.addEventListener('change', () => { themeModeEl.value = loginThemeModeEl.value; applyTheme(); });
matchMedia('(prefers-color-scheme:light)').addEventListener('change', () => {
  if (themeModeEl.value === 'system') applyTheme();
});
accentColorEl.addEventListener('change', () => {
  const adjusted = setAccent(accentColorEl.value);
  if (adjusted) accentColorEl.value = adjusted;
  loginAccentColorEl.value = accentColorEl.value;
});
loginAccentColorEl.addEventListener('change', () => {
  accentColorEl.value = loginAccentColorEl.value;
  accentColorEl.dispatchEvent(new Event('change'));
});
if (location.protocol !== 'https:' && location.hostname !== 'localhost' &&
    location.hostname !== '127.0.0.1') {
  document.getElementById('transportNote').textContent =
    'HTTP 未加密，请谨慎登录。';
} else {
  document.getElementById('transportNote').textContent =
    location.protocol === 'https:' ? '连接已加密。' : '本机预览连接。';
}
let ws = null;
const profileTriggerEl = document.getElementById('profileTrigger');
const profileMenuEl = document.getElementById('profileMenu');
function closeAnimated(element, finish) {
  clearTimeout(element.closeTimer);
  element.classList.add('closing');
  const delay = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200;
  element.closeTimer = setTimeout(() => { element.classList.remove('closing'); finish(); }, delay);
}
function closeProfile() {
  if (!profileMenuEl.hidden && !profileMenuEl.classList.contains('closing'))
    closeAnimated(profileMenuEl, () => { profileMenuEl.hidden = true; });
  profileTriggerEl.setAttribute('aria-expanded', 'false');
}
profileTriggerEl.addEventListener('click', () => {
  if (!profileMenuEl.hidden && !profileMenuEl.classList.contains('closing')) { closeProfile(); return; }
  clearTimeout(profileMenuEl.closeTimer);
  profileMenuEl.classList.remove('closing');
  profileMenuEl.hidden = false;
  profileTriggerEl.setAttribute('aria-expanded', 'true');
  document.getElementById('profileAccount').focus();
});
document.addEventListener('click', (e) => {
  if (!profileMenuEl.contains(e.target) && e.target !== profileTriggerEl) closeProfile();
});
document.getElementById('profileAccount').addEventListener('click', () => {
  closeProfile(); window.DChatCenter.open('account');
});
document.getElementById('profileAppearance').addEventListener('click', () => {
  closeProfile(); document.getElementById('themeMode').focus();
});
const avatarFileEl = document.getElementById('avatarFile');
document.getElementById('profileAvatar').addEventListener('click', () => {
  closeProfile();
  if (!loggedIn) { add('err', '请先登录再更换头像'); return; }
  avatarFileEl.click();
});
avatarFileEl.addEventListener('change', async () => {
  const file = avatarFileEl.files[0];
  avatarFileEl.value = '';
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    add('err', '请选择不超过 5 MB 的 PNG、JPEG 或 WebP 图片'); return;
  }
  const temporary = URL.createObjectURL(file);
  try {
    const picture = new Image();
    picture.src = temporary;
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d');
    const scale = Math.max(256 / picture.naturalWidth, 256 / picture.naturalHeight);
    context.drawImage(picture, (256 - picture.naturalWidth * scale) / 2,
      (256 - picture.naturalHeight * scale) / 2,
      picture.naturalWidth * scale, picture.naturalHeight * scale);
    const encoded = canvas.toDataURL('image/webp', .8);
    if (!encoded.startsWith('data:image/webp;base64,') || encoded.length > 350000) throw new Error();
    send('AVATAR\t' + encoded.split(',')[1]);
  } catch (_) { add('err', '头像处理失败，请换一张图片重试'); }
  finally { URL.revokeObjectURL(temporary); }
});
async function signOut(broadcast = true) {
  let revoked = false;
  try { revoked = await window.DChatAuth.logout(); } catch (_) {}
  if (!revoked) {
    add('err', '退出登录暂时失败，请检查网络后重试');
    return;
  }
  sendState.disconnect();
  credentials = null;
  reconnect.stop();
  try {
    localStorage.removeItem('dchat_last');
    localStorage.removeItem('dchat_login');
    localStorage.setItem('dchat_skip_resume', '1');
    if (broadcast) localStorage.setItem('dchat_logout_epoch', String(Date.now()));
  } catch (_) {}
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
  if (pageConfig.admin === 'true') fetch('/admin/logout', {method:'POST', keepalive:true}).catch(() => {});
  await window.DChatRoomBot?.signOut();
  location.reload();
}
document.getElementById('profileLogout').addEventListener('click', () => {
  closeProfile(); signOut();
});
window.addEventListener('storage', (event) => {
  if (event.key === 'dchat_logout_epoch' && event.newValue) signOut(false);
  if (event.key === 'dchat_login_epoch' && event.newValue && !credentials) {
    try { localStorage.removeItem('dchat_skip_resume'); } catch (_) {}
    restoreSession();
  }
});
const fileTickets = new Map();
const pendingFileLinks = new Map();
const fileObjectUrls = new Map();
async function fetchFileBlob(id, options = {}) {
  const ticket = fileTickets.get(id);
  if (!ticket) throw new Error('附件票据已过期，请重新获取');
  const response = await fetch('/file/' + encodeURIComponent(id), {
    headers: {'X-Dchat-Ticket': ticket}, cache:'no-store', signal:options.signal, redirect:'error'
  });
  if (!response.ok) throw new Error('附件读取失败（HTTP ' + response.status + '）');
  if (options.limit && Number(response.headers.get('Content-Length')) > options.limit) {
    await response.body?.cancel();
    throw new Error('小程序超过 1 MiB，仍可下载文件。');
  }
  return response.blob();
}
async function fileUrl(id) {
  if (fileObjectUrls.has(id)) return fileObjectUrls.get(id);
  const url = URL.createObjectURL(await fetchFileBlob(id));
  fileObjectUrls.set(id, url);
  return url;
}
async function downloadFile(id, name) {
  try {
    const url = URL.createObjectURL(await fetchFileBlob(id));
    const link = document.createElement('a');
    link.href = url;
    link.download = name || id;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (error) { add('err', error.message || '附件下载失败'); }
}
function prepareFileLink(a, id, name) {
  a.href = '#';
  a.addEventListener('click', (e) => {
    e.preventDefault();
    if (fileTickets.has(id)) { downloadFile(id, name); return; }
    pendingFileLinks.set(id, name || id);
    send('INPUT\t/get ' + id);
  });
}
let confirmedRoom = ''; // Set only after the gateway finishes the active room snapshot.
let roomBuf = [];      // 正在收的一批会话
let currentRoom = '';  // 网关告诉我们"当前在哪个会话"

// URL 里指定的房间（`/room/<房间名>` 进入时由服务端注入；从根路径进来是空串）
const pageRoom = window.DCHAT_ROOM || '';
// 想要待在哪个房间。它会跟着左侧点击/前进后退变，**不能**直接改 pageRoom，
// 否则断线重连后会被拽回最初那个房间。
let wantRoom = pageRoom;
// 等房间列表到了再进。
//
// **为什么不能登录一成功就发 /open**：ChatCore::SwitchRoom 会先在本地 rooms_ 里查
// 这个 id，查不到就判「没有这个会话」直接返回；而登录那一刻服务端的 ROOMLIST 还没到，
// rooms_ 是空的。紧接着 ROOMLIST_END 又会把用户落到大厅 ——
// 结果就是「网址写着 /room/test，页面却停在大厅」。
let pendingOpenRoom = '';
const roomScroll = new Map();
const roomUnread = new Map();
const newMessagesEl = document.getElementById('newMessages');
const unreadDividerEl = document.createElement('div');
unreadDividerEl.className = 'unread-divider';
unreadDividerEl.textContent = '以下是未读消息';
let replayPending = false;
let replayTimer = null;
const viewRoom = () => wantRoom || currentRoom;
let draftRoom = '';
let draftUser = '';
let draftTimer = null;
function saveDraft() {
  clearTimeout(draftTimer);
  if (!draftRoom || !draftUser || !window.DChatMarkdown) return;
  const draft = window.DChatMarkdown.snapshot();
  draft.plain = draft.plain.replace(/\[\[file:staged:[^\]]+\]\]/g, '').trim();
  if (/^\/(?:cp|changepassword|login|register)\b/i.test(draft.plain)) return;
  window.DChatDraftStore.write(draftUser, draftRoom, draft);
}
function changeDraftRoom(room) {
  if (!room || !window.__MINE__ || !window.DChatMarkdown ||
      (room === draftRoom && window.__MINE__ === draftUser)) return;
  saveDraft();
  draftRoom = room; draftUser = window.__MINE__;
  window.DChatMarkdown.restore(window.DChatDraftStore.read(draftUser, draftRoom));
}
window.DChatDrafts = {save:saveDraft, schedule:() => {
  clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 250);
}};
inputEl.addEventListener('input', window.DChatDrafts.schedule);
window.addEventListener('pagehide', saveDraft);
function nearBottom() {
  if (document.body.classList.contains('center-open')) return false;
  return logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 72;
}
function scrollToLatest() {
  logEl.scrollTo({top:logEl.scrollHeight,
    behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
  if (viewRoom()) roomUnread.set(viewRoom(), 0);
  unreadDividerEl.remove();
  updateUnreadIndicator();
}
function updateUnreadIndicator() {
  const count = roomUnread.get(viewRoom()) || 0;
  newMessagesEl.hidden = replayPending || !count || nearBottom();
  if (!newMessagesEl.hidden) {
    newMessagesEl.textContent = count + ' 条新消息 · 返回最新';
    newMessagesEl.style.bottom = (document.getElementById('chatFooter').offsetHeight + 12) + 'px';
  }
}
newMessagesEl.addEventListener('click', scrollToLatest);
logEl.addEventListener('scroll', () => {
  if (!replayPending && nearBottom()) {
    roomUnread.set(viewRoom(), 0);
    unreadDividerEl.remove();
  }
  updateUnreadIndicator();
}, {passive:true});
if (typeof ResizeObserver === 'function') {
  new ResizeObserver(updateUnreadIndicator).observe(document.getElementById('chatFooter'));
}
function rememberScroll() {
  if (viewRoom()) roomScroll.set(viewRoom(), {top:logEl.scrollTop, bottom:nearBottom()});
}
function finishReplay() {
  if (!replayPending) return;
  replayPending = false;
  clearTimeout(replayTimer);
  const saved = roomScroll.get(viewRoom());
  requestAnimationFrame(() => {
    const unread = roomUnread.get(viewRoom()) || 0;
    if (unread) {
      const messages = logEl.querySelectorAll(':scope > .msg');
      if (messages.length) logEl.insertBefore(unreadDividerEl,
        messages[Math.max(0, messages.length - unread)]);
    }
    const searchPositioned = window.DChatMessageSearch &&
      window.DChatMessageSearch.onReplayFinished();
    if (!searchPositioned) logEl.scrollTop = saved && !saved.bottom ? saved.top : logEl.scrollHeight;
    if (nearBottom()) roomUnread.set(viewRoom(), 0);
    updateUnreadIndicator();
  });
}
function appendRow(row, unread = false, own = false) {
  const follow = !replayPending && (nearBottom() || own);
  if (!follow && unread && !own && !replayPending && viewRoom() &&
      !(roomUnread.get(viewRoom()) || 0)) logEl.appendChild(unreadDividerEl);
  logEl.appendChild(row);
  if (follow) logEl.scrollTop = logEl.scrollHeight;
  else if (unread && !own && !replayPending && viewRoom())
    roomUnread.set(viewRoom(), (roomUnread.get(viewRoom()) || 0) + 1);
  updateUnreadIndicator();
}

/** 同步「房间设置」入口：没房间就藏起来。 */
function syncRoomLink() {
  const rset = document.getElementById('rset');
  if (wantRoom) {
    rset.href = '/room/' + encodeURIComponent(wantRoom) + '/settings';
    rset.style.display = 'flex';
  } else {
    rset.style.display = 'none';
  }
}
syncRoomLink();

/** 切到一个房间：改 URL + 更新设置入口 + 真的发 /open。 */
function goRoom(id, push) {
  if (!id) return;
  window.DChatMiniApp.stop();
  if (id === currentRoom) {
    if (window.DChatMessageSearch) window.DChatMessageSearch.returnLatest();
    return;
  }
  if (window.DChatMessageSearch) window.DChatMessageSearch.leaveHistory();
  rememberScroll();
  saveDraft();
  wantRoom = id;
  changeDraftRoom(id);
  window.DChatAppLinks.refresh();
  if (window.DChatMessageSearch) window.DChatMessageSearch.onRoomChanged();
  updateUnreadIndicator();
  if (push) history.pushState({room: id}, '', '/room/' + encodeURIComponent(id));
  syncRoomLink();
  const wanted = roomBuf.find((room) => room[1] === id);
  if (wanted) document.getElementById('where').textContent = wanted[3] || id;
  document.querySelectorAll('#roomItems .room').forEach((row) => {
    const selected = row.dataset.roomId === id;
    row.classList.toggle('on', selected);
    row.setAttribute('aria-current', selected ? 'page' : 'false');
  });
  document.querySelector('.conversation').classList.add('switching');
  clearTimeout(goRoom.timeout);
  goRoom.timeout = setTimeout(() => document.querySelector('.conversation').classList.remove('switching'), 5000);
  send('INPUT\t/open ' + id);
  if (!document.getElementById('contextPanel').hidden)
    document.getElementById('memberItems').textContent = '正在加载成员…';
}
const commandPaletteEl = document.getElementById('commandPalette');
const commandInputEl = document.getElementById('commandInput');
const commandResultsEl = document.getElementById('commandResults');
let commandReturnFocus = null;
function trapDialogFocus(dialog, event) {
  if (event.key !== 'Tab') return;
  const controls = [...dialog.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
    .filter(node => node.getClientRects().length > 0);
  if (!controls.length) { event.preventDefault(); return; }
  const first = controls[0], last = controls[controls.length - 1];
  if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
    event.preventDefault(); last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
    event.preventDefault(); first.focus();
  }
}
function closeCommands() {
  if (!commandPaletteEl.hidden && !commandPaletteEl.classList.contains('closing'))
    closeAnimated(commandPaletteEl, () => { commandPaletteEl.hidden = true; });
  if (commandReturnFocus && document.contains(commandReturnFocus)) commandReturnFocus.focus();
}
function renderCommands() {
  const query = commandInputEl.value.trim().toLocaleLowerCase();
  const actions = [
    {label:'撰写消息', run:() => inputEl.focus()},
    {label:'机器人管理', run:() => window.DChatCenter.open('bot')},
    {label:'房间中心', run:() => document.getElementById('btnPanel').click()},
    {label:'查看当前会话成员', run:() => document.getElementById('contextToggle').click()},
    {label:'下载客户端', run:() => { location.href = '/download'; }}
  ];
  if (wantRoom) actions.push({label:'房间设置', run:() => { location.href = document.getElementById('rset').href; }});
  if (document.getElementById('adminlink').style.display !== 'none')
    actions.push({label:'服务器管理', run:() => { location.href = '/admin'; }});
  for (const room of roomBuf) {
    if (room[1]) actions.push({label:'切换会话 · ' + (room[3] || room[1]), run:() => goRoom(room[1], true)});
  }
  commandResultsEl.replaceChildren();
  let count = 0;
  for (const action of actions) {
    if (query && !action.label.toLocaleLowerCase().includes(query)) continue;
    const button = document.createElement('button');
    button.className = 'command-item'; button.type = 'button'; button.textContent = action.label;
    button.addEventListener('click', () => { closeCommands(); action.run(); });
    commandResultsEl.appendChild(button); count++;
  }
  if (!count) {
    const empty = document.createElement('div'); empty.className = 'command-empty';
    empty.textContent = '没有匹配的会话或操作'; commandResultsEl.appendChild(empty);
  }
}
function openCommands() {
  if (!loggedIn) return;
  clearTimeout(commandPaletteEl.closeTimer);
  commandPaletteEl.classList.remove('closing');
  commandReturnFocus = document.activeElement;
  commandInputEl.value = '';
  commandPaletteEl.hidden = false;
  renderCommands(); commandInputEl.focus();
}
commandInputEl.addEventListener('input', renderCommands);
commandInputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { const first = commandResultsEl.querySelector('button'); if (first) first.click(); }
});
commandPaletteEl.addEventListener('click', (e) => { if (e.target === commandPaletteEl) closeCommands(); });
commandPaletteEl.addEventListener('keydown', (e) => trapDialogFocus(commandPaletteEl, e));

// 浏览器前进/后退：地址变了就跟着切房间
window.addEventListener('popstate', () => {
  if (location.pathname === '/' || location.pathname === '/index.html') {
    location.reload();
    return;
  }
  const parts = location.pathname.replace(/^\/+/, '').split('/');
  const id = (parts[0] === 'room' && parts[1]) ? decodeURIComponent(parts[1]) : '';
  const next = id || (/^\/chat\/?$/.test(location.pathname) ? 'hall' : '');
  if (next && next !== wantRoom) goRoom(next, false);
});

/**
 * 房间列表到了才真正切房间。
 *
 * 调用点有两个：登录成功时、每次收到 ROOMS_END 时。谁先到都行，条件满足了才动手。
 * 列表里没有这个房间就别硬切（会被服务端拒绝），并且**把地址改回 / **——
 * 地址栏写着 /room/test 而实际停在大厅，是最容易让人以为"页面坏了"的那种不一致。
 */
function tryOpenPending() {
  if (!pendingOpenRoom) return;
  if (!roomBuf.length) return;                 // 列表还没到
  const target = pendingOpenRoom;
  if (target === currentRoom) { pendingOpenRoom = ''; return; }
  let found = false;
  for (const f of roomBuf) { if (f[1] === target) found = true; }
  pendingOpenRoom = '';
  if (!found) {
    add('err', '没有这个会话：' + target + '（你可能不在里面，或 ID 打错了）');
    wantRoom = currentRoom;
    syncRoomLink();
    history.replaceState({}, '', '/chat');
    window.DChatCenter?.sync();
    return;
  }
  add('sys', '正在进入 ' + target + ' …');
  send('INPUT\t/open ' + target);
}

function add(kind, text) {
  window.DChatCenter?.notice(kind, text);
  const d = document.createElement('div');
  d.className = 'row ' + kind;
  d.textContent = text;
  appendRow(d);
}

/**
 * 消息正文里的附件标记：`[[file:附件ID|URL编码的文件名]]`。
 *
 * 为什么用文本标记而不是另开协议：一条消息就是一段文本（服务端只认文本），
 * 想「文字里任意位置插图片」，唯一不改协议的办法就是让附件在正文里占一段标记，
 * 网页端把它渲染成图片/文件卡片，其余客户端只会看到这段标记本身（已知代价）。
 */
const FILE_MARK_RE = /\[\[file:([A-Za-z0-9_-]+)(?:\|([^\]]*))?\]\]/g;
const IMG_NAME_RE = /\.(png|jpe?g|gif|webp|bmp|avif)$/i;
const inlineAttachmentIds = new Set();
const attachmentOfferRows = new Map();

/** 正在等 /get 的图片：附件 id -> [img 元素] */
const imageWaiters = new Map();
/** 已经发过 /get 的附件 id（同一条消息只请求一次） */
const imageRequested = new Set();
/** 确定取不回来的附件 id：别再反复试，省得把会话打挂 */
const imageFailed = new Set();
/** 取图队列：串行，最多一条 /get 在飞 */
const imageQueue = [];
const visibleImageIds = new Set();
let imageBusy = false;
let imageQueueTimer = null;
const imageLoadTimers = new Map();
const imageCheckPending = new WeakSet();
const imageObserver = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting || imageCheckPending.has(entry.target)) continue;
    const img = entry.target;
    imageCheckPending.add(img);
    // History is replayed while the view follows the bottom. Wait until it settles
    // so pictures that only passed through the viewport are not downloaded.
    setTimeout(() => {
      imageCheckPending.delete(img);
      if (!img.isConnected || !img.classList.contains('loading')) return;
      const box = img.getBoundingClientRect(), view = logEl.getBoundingClientRect();
      if (box.bottom < view.top - 160 || box.top > view.bottom + 160) return;
      imageObserver.unobserve(img);
      const id = img.dataset.fileId;
      visibleImageIds.add(id);
      queueImage(id);
    }, 600);
  }
}, {root: logEl, rootMargin: '160px'}) : null;

function queueImage(id) {
  if (imageFailed.has(id) || imageRequested.has(id) || !imageWaiters.has(id)) return;
  imageRequested.add(id);
  imageQueue.push(id);
  pumpImageQueue();
}

/**
 * 图片预览的取图流程：
 *   /file/<id> 只在「网关本机已经下载过这个附件」时才回 200，否则 404。
 *   所以这里先发一条 /get（让网关去服务器取），等 FILE 帧回来再把 src 指过去。
 *   图片一律不带文件名（alt 留空），加载中是一块灰底占位，失败就不显示。
 */
function wireImage(img, id) {
  img.alt = '';
  img.classList.add('loading');
  if (fileObjectUrls.has(id)) {
    img.src = fileObjectUrls.get(id);
    img.classList.remove('loading');
    return;
  }
  const list = imageWaiters.get(id) || [];
  list.push(img);
  imageWaiters.set(id, list);
  if (imageFailed.has(id)) { failImages(id, '图片已过期'); return; }
  img.dataset.fileId = id;
  if (imageObserver) imageObserver.observe(img);
  else { visibleImageIds.add(id); queueImage(id); }
}

/** 串行取图：上一条 /get 发出 4 秒后才放下一条。 */
function pumpImageQueue() {
  if (imageBusy || !imageQueue.length || !loggedIn || !ws || ws.readyState !== WebSocket.OPEN) return;
  const id = imageQueue.shift();
  imageBusy = true;
  send('INPUT\t/get ' + id);
  imageLoadTimers.set(id, setTimeout(() => failImages(id, '图片暂时无法加载'), 65000));
  imageQueueTimer = setTimeout(() => {
    imageBusy = false; imageQueueTimer = null; pumpImageQueue();
  }, 4000);
}

/** 取不到（过期/被清）：把占位换成一句灰字，别留一个空框给用户猜。 */
function failImages(id, note) {
  imageFailed.add(id);      // 以后不再为这个附件发 /get
  clearTimeout(imageLoadTimers.get(id)); imageLoadTimers.delete(id);
  const list = imageWaiters.get(id);
  if (!list || !list.length) return;
  imageWaiters.delete(id);
  for (const img of list) {
    if (imageObserver) imageObserver.unobserve(img);
    img.classList.remove('loading');
    img.classList.add('failed');
    const tip = document.createElement('span');
    tip.className = 'img-expired';
    tip.textContent = note || '图片已过期';
    if (img.parentNode) img.parentNode.insertBefore(tip, img.nextSibling);
  }
}
function cleanServerText(text) {
  return window.DChatMediaStatus.clean(text);
}
function backgroundImageFailure(text) {
  const id = window.DChatMediaStatus.failedId(text);
  if (!id || !imageRequested.has(id) || pendingFileLinks.has(id)) return false;
  failImages(id, '图片已过期');
  return true;
}
/** FILE 帧到了：把等这张图的 <img> 一次性点亮。 */
function revealImages(id) {
  const list = imageWaiters.get(id);
  if (!list || !list.length) return false;
  fileUrl(id).then((url) => {
    clearTimeout(imageLoadTimers.get(id)); imageLoadTimers.delete(id);
    imageWaiters.delete(id);
    for (const img of list) {
      img.classList.remove('loading', 'failed');
      img.src = url;
    }
  }).catch(() => failImages(id, '图片读取失败，请重试'));
  return true;
}
/** 把 @某人 画成金色（如果这一段本身设了颜色，就用那段的颜色）。 */
function appendTextWithAt(host, text, color) {
  const wrap = (node) => {
    if (!color) return node;
    const span = document.createElement('span');
    span.style.color = color;
    span.appendChild(node);
    return span;
  };
  const re = /@[^\s@]+/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) {
      host.appendChild(wrap(document.createTextNode(text.slice(last, m.index))));
    }
    const s = document.createElement('span');
    if (color) {
      s.style.color = color;
    } else {
      s.className = 'at';
    }
    s.textContent = m[0];
    host.appendChild(s);
    last = m.index + m[0].length;
  }
  if (last < text.length) host.appendChild(wrap(document.createTextNode(text.slice(last))));
}

/** 带颜色的一段文字（服务端关了 chatcolor 就整段原样输出）。 */
function appendStyledText(host, text) {
  if (!CHAT_COLOR || window.DChatColorTools?.muted()) {
    appendTextWithAt(host, text, '');
    return;
  }
  const segments = window.DChatColor.split(text);
  for (const seg of segments) appendTextWithAt(host, seg.text, seg.color);
}

const appendMarkdownText = window.DChatMarkdownRenderer(appendStyledText);

/** 把一条消息正文画出来：普通文字 / @高亮 / 行内图片 / 行内文件卡片。 */
function renderRichBody(host, text) {
  host.textContent = '';
  text = text || '';
  if (window.DChatMiniApp.isDocument(text)) {
    host.appendChild(window.DChatMiniApp.card({source:text}));
    return;
  }
  let last = 0, m;
  FILE_MARK_RE.lastIndex = 0;
  while ((m = FILE_MARK_RE.exec(text))) {
    if (m.index > last) appendMarkdownText(host, text.slice(last, m.index));
    const id = m[1];
    inlineAttachmentIds.add(id);
    const offer = attachmentOfferRows.get(id);
    if (offer) { offer.remove(); attachmentOfferRows.delete(id); }
    let name = id;
    try { if (m[2]) name = decodeURIComponent(m[2]); } catch (e) { name = m[2] || id; }
    if (window.DChatMiniApp.isHtml(name)) {
      host.appendChild(window.DChatMiniApp.card({id,name}));
    } else if (IMG_NAME_RE.test(name) || IMG_NAME_RE.test(id)) {
      const img = document.createElement('img');
      img.className = 'inline-img';
      wireImage(img, id);
      img.alt = '';
      img.title = '查看图片';
      img.addEventListener('click', () => { if (img.src && !img.classList.contains('loading')) window.open(img.src, '_blank', 'noopener'); });
      host.appendChild(img);
    } else {
      const a = document.createElement('a');
      a.className = 'inline-file';
      prepareFileLink(a, id, name);
      a.textContent = '📎 下载文件';
      host.appendChild(a);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) appendMarkdownText(host, text.slice(last));
}

/** 一条消息 = 气泡（头像区不画，昵称+时间在气泡里）。 */
function appendMessage(msg) {
  const d = document.createElement('div');
  d.className = 'row msg' + (msg.own ? ' own' : '') + (msg.atMe ? ' mention' : '');
  if (msg.seq && /^\d+$/.test(String(msg.seq))) d.dataset.historySeq = String(msg.seq);
  const meta = document.createElement('div');
  meta.className = 'meta';
  const avatar = document.createElement('span');
  avatar.className = 'avatar';
  window.DChatAvatar.decorate(avatar, msg.nick || '');
  avatar.setAttribute('aria-hidden', 'true');
  const n = document.createElement('span');
  n.className = 'nick';
  n.textContent = msg.nick;
  const t = document.createElement('span');
  t.className = 'time';
  t.textContent = msg.time;
  meta.appendChild(avatar);
  meta.appendChild(n);
  meta.appendChild(t);
  const body = document.createElement('div');
  body.className = 'body';
  FILE_MARK_RE.lastIndex = 0;
  const onlyAttachment = FILE_MARK_RE.exec((msg.text || '').trim());
  if (onlyAttachment && onlyAttachment[0] === (msg.text || '').trim()) {
    let name = onlyAttachment[1];
    try { if (onlyAttachment[2]) name = decodeURIComponent(onlyAttachment[2]); } catch (_) {}
    if (IMG_NAME_RE.test(name)) d.classList.add('image-only');
  }
  const shared = window.DChatAppLinks.extract(msg.text || '');
  renderRichBody(body, shared.text);
  window.DChatAppLinks.append(body,shared.links,msg.own);
  d.appendChild(meta);
  d.appendChild(body);
  appendRow(d, true, !!msg.own);
  return d;
}

/** 从 "📎 文件 名字 (1.2 MB)" 这种描述里拆出文件名和大小。 */
function parseOfferText(text) {
  let s = String(text || '').replace(/^\[[^\]]*\]\s*/, '');   // 去掉 "[房间名] " 前缀
  s = s.replace(/^🎤\s*语音\s*/, '').replace(/^📎\s*文件\s*/, '');
  const m = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(s);
  if (m) return { name: m[1], size: m[2] };
  return { name: s, size: '' };
}

/**
 * 附件消息：和客户端一样 —— 图片直接显示（点开大图），其它显示文件卡片，
 * 整张卡片点一下就下载。
 */
function appendFileOffer(id, isVoice, text, nick) {
  if (inlineAttachmentIds.has(id) || attachmentOfferRows.has(id)) return null;
  const info = parseOfferText(text);
  const mine = (window.__MINE__ && nick && nick === window.__MINE__);
  const isImage = !isVoice && /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(info.name);
  const d = document.createElement('div');
  d.className = 'row msg' + (mine ? ' own' : '');
  const meta = document.createElement('div');
  meta.className = 'meta';
  const n = document.createElement('span');
  n.className = 'nick';
  n.textContent = nick || '';
  meta.appendChild(n);
  const body = document.createElement('div');
  body.className = 'body';
  if (isVoice) {
    body.classList.add('voice-body');
    const a = document.createElement('a');
    a.className = 'filecard';
    a.href = '#';
    const ico = document.createElement('div'); ico.className = 'ico'; ico.textContent = '🎤';
    const wrap = document.createElement('div');
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = '语音消息';
    const sz = document.createElement('div'); sz.className = 'sz';
    sz.textContent = (info.size ? info.size + ' · ' : '') + '点击播放';
    wrap.appendChild(nm); wrap.appendChild(sz);
    a.appendChild(ico); a.appendChild(wrap);
    a.addEventListener('click', (e) => {
      e.preventDefault();
      pendingPlay = id;
      send('INPUT\t/get ' + id);
    });
    body.appendChild(a);
    if (window.DChatVoiceTranscript) {
      window.DChatVoiceTranscript.attach({id, card:a, body,
        hasTicket:() => fileTickets.has(id),
        requestTicket:() => send('INPUT\t/get ' + id),
        getAudio:() => fetchFileBlob(id)});
    }
  } else if (window.DChatMiniApp.isHtml(info.name)) {
    body.appendChild(window.DChatMiniApp.card({id,name:info.name}));
  } else if (isImage) {
    const img = document.createElement('img');
    img.className = 'inline-img';
    wireImage(img, id);
    img.alt = '';
    img.title = '查看图片';
    img.addEventListener('click', () => { if (img.src && !img.classList.contains('loading')) window.open(img.src, '_blank', 'noopener'); });
    d.classList.add('image-only');
    body.appendChild(img);
    // 图片就长在气泡里，不再额外挂一行"下载"链接 —— 点图看大图、右键可另存
  } else {
    const a = document.createElement('a');
    a.className = 'filecard';
    prepareFileLink(a, id, info.name);
    a.target = '_blank';
    a.rel = 'noopener';
    const ico = document.createElement('div'); ico.className = 'ico'; ico.textContent = '📎';
    const wrap = document.createElement('div');
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = '文件';
    const sz = document.createElement('div'); sz.className = 'sz';
    sz.textContent = (info.size ? info.size + ' · ' : '') + '点击下载';
    wrap.appendChild(nm); wrap.appendChild(sz);
    a.appendChild(ico); a.appendChild(wrap);
    body.appendChild(a);
  }
  d.appendChild(meta);
  d.appendChild(body);
  appendRow(d, true, !!mine);
  attachmentOfferRows.set(id, d);
  return d;
}
function setState(text, on) {
  stateEl.textContent = text;
  stateEl.className = on ? 'on' : '';
}
function send(line) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try { ws.send(line); return true; } catch (_) { return false; }
}

// ---- 连接：手动登录和自动登录共用这一个函数 ----
let credentials = null;      // 有值 = 断开后要自动重连
let loggedIn = false;        // 服务端确认过「已登录」
const retryConnectionEl = document.getElementById('retryConnection');
const reconnect = window.DChatReconnect.create(() => {
  if (credentials) connect(credentials.host, credentials.user, credentials.pass, false);
}, (kind, delay) => {
  retryConnectionEl.hidden = !credentials || !reconnect.active() ||
    kind === 'connected' || kind === 'stopped';
  if (kind === 'waiting') setState('连接断开，' + Math.ceil(delay / 1000) + ' 秒后重试', false);
  if (kind === 'offline') setState('网络离线，等待恢复', false);
});
retryConnectionEl.addEventListener('click', () => reconnect.retryNow());

// 改密码时记下的新密码：等服务端回「密码已修改」再写进 localStorage。
// 提前写不行 —— 服务器可能因为密码太短/参数不对而拒绝，那样记住的密码就和
// 真实密码不一致，下次自动登录又是一次"口令不对"。
let pendingNewPass = '';
function notePasswordChange(text) {
  const m = /^\/(?:cp|changepassword)\s+(\S+)\s*$/i.exec(text || '');
  if (m) pendingNewPass = m[1];
}

/**
 * 登录阶段被服务器拒了（密码错/没有这个人/已被封/登太多次）。
 *
 * 必须**停掉自动重连**：记住的密码已经不对了，再拿同一份去试只会
 * 「密码错误 → 断开 → 2 秒后重连 → 密码错误」无限循环，用户看到的是一屏红字，
 * 连输入新密码的机会都没有（实测就是这么卡住的）。
 *
 * 密码被拒时顺手把 localStorage 里那份密码清掉（保留用户名），这样下次打开
 * 页面不会又拿旧的自动登一遍。
 */
function onLoginRejected(text) {
  if (loggedIn) return false;  // 登录之后的 ERROR 是指令报错，和密码无关
  if (text.indexOf('昵称已被占用') >= 0) {
    // The upstream permits one live socket per account. Keep the secure cookie
    // so this tab can resume after the other tab closes.
    credentials = null;
    reconnect.stop();
    if (ws) { ws.onclose = null; ws.close(); ws = null; }
    document.getElementById('login').style.display = '';
    document.body.classList.remove('auth-checking');
    setState('账号已在其他窗口连接', false);
    return true;
  }
  const credentialRejected = text.indexOf('密码错误') >= 0 ||
                             text.indexOf('用户名不存在') >= 0 ||
                             text.indexOf('用户名已存在') >= 0 ||
                             text.indexOf('已被封') >= 0 ||
                             text.indexOf('登录失败次数过多') >= 0;
  if (!credentialRejected) {
    // 网关或网络暂时不可用时保留内存凭据，让 onclose 按退避策略重试。
    if (ws && ws.readyState !== WebSocket.CLOSED) ws.close();
    return false;
  }
  credentials = null;
  reconnect.stop();
  try {
    localStorage.removeItem('dchat_login');
    localStorage.setItem('dchat_skip_resume', '1');
  } catch (_) {}
  window.DChatAuth.logout().catch(() => {});
  add('err', '登录信息被拒绝，请重新输入密码');
  // 这条连接已经是死的（登录没通过），直接关掉并摘掉所有回调：
  // 不关的话用户重新输入密码时会开出第二条连接，旧那条的帧还会继续往同一个
  // 日志区里写，看起来像两个人在说话。
  if (ws) {
    ws.onopen = null; ws.onmessage = null; ws.onclose = null; ws.onerror = null;
    try { ws.close(); } catch (e) { /* 已经关了 */ }
    ws = null;
  }
  document.getElementById('login').style.display = '';
  setState('未登录', false);
  return true;
}

/** 从路径里取文件名（网关的落盘路径用 / 分隔，桌面端传来的可能带 \）。 */
function fileNameOf(path) {
  if (!path) return '';
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return i >= 0 ? path.slice(i + 1) : path;
}

function connect(host, user, pass, reg) {
  reconnect.connecting();
  sendState.disconnect();
  if (ws) {
    ws.onopen = null; ws.onmessage = null; ws.onclose = null; ws.onerror = null;
    try { ws.close(); } catch (_) {}
  }
  document.getElementById('login').style.display = 'none';
  setState('连接中…', false);
  loggedIn = false;  // 每次连接都是一次新的登录：重连后要重新等「已登录」
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  ws = new WebSocket(proto + location.host + '/ws');
  const socket = ws;
  ws.onopen = () => {
    setState('已连接', true);
    send(credentials && credentials.resume ? 'RESUME' :
      'LOGIN\t' + user + '\t' + pass + '\t' + (reg ? '1' : '0'));
  };
  ws.onmessage = (ev) => {
    const f = ev.data.split('\t');
    switch (f[0]) {
      case 'AUTH_REQUIRED':
        credentials = null;
        reconnect.stop();
        if (ws) { ws.onclose = null; ws.close(); ws = null; }
        document.body.classList.remove('auth-checking');
        document.getElementById('login').style.display = '';
        setState('请重新登录', false);
        break;
      case 'AUTH_TICKET': {
        const sessionCredentials = credentials;
        window.DChatAuth.redeem(f[1]).then((ok) => {
          if (!ok || !sessionCredentials || credentials !== sessionCredentials) return;
          credentials.pass = '';
          credentials.resume = true;
          try { localStorage.setItem('dchat_login_epoch', String(Date.now())); } catch (_) {}
        }).catch(() => add('err', '本次连接正常，但自动登录会话暂未保存'));
        break;
      }
      case 'CHATCOLOR':
        CHAT_COLOR = f[1] === '1';
        window.DChatColorTools?.refresh();
        break;
      case 'AVATAR_UPDATED':
        window.DChatAvatar.refresh(f[1] || '');
        break;
      case 'SAY': {
        appendMessage({nick: f[1], time: f[2], text: f.slice(3, -3).join('\t'),
                       seq: f[f.length - 3],
                       own: f[f.length - 2] === '1', atMe: f[f.length - 1] === '1'});
        break;
      }
      case 'APP_LIST': window.DChatAppLinks.list(f.slice(1)); break;
      case 'APP_REVOKED': window.DChatAppLinks.revoked(f[1],f[2] === '1'); break;
      case 'SEND_ACK': sendState.ack(f[1]); window.DChatAppLinks.refresh(); break;
      case 'SEND_FAIL': sendState.fail(f[1], f.slice(2).join('\t')); break;
      // ---- 左侧会话选择器：网关每秒比对一次，变了才推 ----
      case 'ROOMS':
        // A command such as /dm can change the active conversation without a sidebar click.
        if (currentRoom && currentRoom === wantRoom && f[2] && f[2] !== currentRoom &&
            !pendingOpenRoom && !document.body.classList.contains('center-open')) {
          wantRoom = f[2];
          history.replaceState({room:wantRoom}, '', '/room/' + encodeURIComponent(wantRoom));
          syncRoomLink();
        }
        confirmedRoom = '';
        roomBuf = [];
        currentRoom = f[2] || '';
        updateUnreadIndicator();
        if (loggedIn) changeDraftRoom(viewRoom());
        break;
      case 'ROOM':    roomBuf.push(f); break;
      case 'ROOMS_END': confirmedRoom = currentRoom; renderRooms(); window.DChatCenter?.rooms(); window.DChatAppLinks.refresh(); break;
      // 切房清屏：网关在 /open 时发这个，避免上一个房间的消息留在屏幕上
      case 'CLEAR':
        window.DChatMiniApp.stop();
        changeDraftRoom(viewRoom());
        replayPending = true;
        clearTimeout(replayTimer);
        replayTimer = setTimeout(finishReplay, 10000);
        logEl.innerHTML = '';
        inlineAttachmentIds.clear(); attachmentOfferRows.clear();
        if (imageObserver) for (const list of imageWaiters.values()) for (const img of list) imageObserver.unobserve(img);
        imageWaiters.clear(); visibleImageIds.clear(); imageQueue.length = 0;
        for (const timer of imageLoadTimers.values()) clearTimeout(timer);
        imageLoadTimers.clear(); clearTimeout(imageQueueTimer); imageQueueTimer = null; imageBusy = false;
        setTimeout(() => document.querySelector('.conversation').classList.remove('switching'), 90);
        break;
      // op 登录后收到 60 秒一次性票据，交给服务端兑换 HttpOnly Cookie。
      case 'ADMINSTATE':
        if (pageConfig.admin !== 'true') break;
        if (f[1] === '1' && f[2]) {
          fetch('/admin/session', {
            method: 'POST',
            headers: {'Content-Type':'application/x-www-form-urlencoded'},
            body: 'ticket=' + encodeURIComponent(f[2])
          }).then(r => {
            document.getElementById('adminlink').style.display = r.ok ? 'flex' : 'none';
          }).catch(() => { document.getElementById('adminlink').style.display = 'none'; });
        } else {
          fetch('/admin/logout', {method:'POST'}).catch(() => {});
          document.getElementById('adminlink').style.display = 'none';
        }
        break;
      case 'SYS': {
        // 附件过期/服务端清掉了：把等这张图的占位换成一句灰字
        if (window.DChatMiniApp.onError(f[1]) || backgroundImageFailure(f[1])) break;
        // A structured FILEOFFER identifies the uploader. A status string can also
        // describe somebody else's attachment and must not acknowledge our upload.
        if (/^📎 .*\bid=[\w-]+\s+（\/get /.test(f[1] || '')) break;
        // 改密码成功：把本机记住的密码换成新的。
        // 不换的话下次自动登录会拿旧密码去登，用户看到的只是「口令不对」，
        // 完全想不到是自己刚才改过密码。没记过新密码（比如在别的客户端改的）
        // 就退回老办法：把记住的账号清掉，至少不会一直自动登录失败。
        if (f[1] && f[1].indexOf('密码已修改') >= 0) {
          try {
            if (pendingNewPass) {
              // 断开重连用内存里的那份，自动登录用 localStorage 里的那份，两份都要换
              if (credentials) credentials.pass = pendingNewPass;
              if (credentials) credentials.resume = false;
              send('REKEY');
              localStorage.removeItem('dchat_login');
              add('sys', '当前连接的密码已更新');
              pendingNewPass = '';
            } else {
              localStorage.removeItem('dchat_login');
            }
          } catch (e) { /* 隐私模式忽略 */ }
        }
        if (!window.DChatMediaStatus.transferNotice(f[1])) add('sys', cleanServerText(f[1]));
        if ((f[1] || '').includes('以上是历史消息')) finishReplay();
        break;
      }
      case 'ERROR':
        if (window.DChatMiniApp.onError(f[1]) || backgroundImageFailure(f[1])) break;
        if (window.DChatVoiceTranscript?.onError(f[1])) break;
        if (uploadWaiters.length && window.DChatMediaStatus.uploadFailure(f[1])) {
          const waiter = uploadWaiters.shift();
          waiter.fin({id:'', error:cleanServerText(f[1]),
            retryable:window.DChatMediaStatus.retryableUploadFailure(f[1])});
          break;
        }
        add('err', cleanServerText(f[1]));
        pendingNewPass = '';
        onLoginRejected(f[1]);  // 登录阶段的拒绝要停掉自动重连（否则无限重试）
        break;
      case 'INFO': {
        const fetching = window.DChatMediaStatus.fetchingId(f[1]);
        if (fetching && imageRequested.has(fetching) && !pendingFileLinks.has(fetching)) break;
        // 传输进度属于附件操作，不插入聊天记录。
        if (window.DChatMediaStatus.transferNotice(f[1])) break;
        add('sys', cleanServerText(f[1]));
        break;
      }
      case 'FILEOFFER': {
        const [_, id, voice, description, sender] = f;
        const waiter = uploadWaiters[0];
        if (waiter && sender === window.__MINE__ && parseOfferText(description).name === waiter.name) {
          uploadWaiters.shift();
          waiter.fin({id,error:'',retryable:false});
          break;
        }
        appendFileOffer(id,voice === '1',description || '',sender || '');
        break;
      }
      case 'FILE': {
        if (f[3]) {
          fileTickets.set(f[1], f[3]);
          const ticket = f[3];
          setTimeout(() => {
            if (fileTickets.get(f[1]) === ticket) fileTickets.delete(f[1]);
          }, 9 * 60 * 1000);
        }
        window.DChatMiniApp.onFile(f[1]);
        if (window.DChatVoiceTranscript) window.DChatVoiceTranscript.onFile(f[1]);
        const imageReady = revealImages(f[1]);
        const voiceReady = window.__EXTRA_FRAME__ && window.__EXTRA_FRAME__(f);
        const pending = pendingFileLinks.get(f[1]);
        if (pending) {
          pendingFileLinks.delete(f[1]);
          downloadFile(f[1], pending);
          break;
        }
        // 这是在等预览图的附件：把图片点亮就收工，别再多插一行下载链接
        //（以前这里无条件插链接，图片那条链路其实一直没等到"文件已就绪"的信号）
        if (imageReady || voiceReady || imageRequested.has(f[1]) ||
            inlineAttachmentIds.has(f[1]) || attachmentOfferRows.has(f[1])) break;
        const d = document.createElement('div');
        d.className = 'row sys';
        const a = document.createElement('a');
        const name = fileNameOf(f[2]) || f[1];
        prepareFileLink(a, f[1], name);
        // 链接上写**原始文件名**（f[2] 是网关本机的落盘路径，取最后一段），
        // 不再显示附件 id —— 用户要看的是"这是什么文件"。
        a.textContent = '⬇ 下载文件';
        d.appendChild(a);
        appendRow(d);
        break;
      }
      case 'STATE':
        setState(f[1] + (f[2] ? '　' + f[2] : ''), f[1] === '已登录');
        loggedIn = (f[1] === '已登录');
        if (loggedIn) {
          reconnect.success();
          for (const id of visibleImageIds) queueImage(id);
          pumpImageQueue();
          window.__MINE__ = f[2] || '';   // 记下自己的昵称，在线名单里要标「这是我」
          changeDraftRoom(viewRoom() || 'hall');
          document.getElementById('profileName').textContent = window.__MINE__;
          window.DChatAvatar.decorate(profileTriggerEl, window.__MINE__ || '');
          setComposerEnabled(true); sendEl.disabled = !!sendState.current(); pickEl.disabled = false;
          importHomeDraft();
          const micEl = document.getElementById('mic');
          if (micEl) micEl.disabled = false;
          if (!window.DChatMarkdown?.active()) inputEl.focus();
          // `/房间名` 进来的：登录成功后自动切到那个房间。
          // 断线重连后要再走一遍——服务端那边是个全新会话，房间是空的。
          // 房间列表可能还没到，交给 tryOpenPending 等它
          if (wantRoom) pendingOpenRoom = wantRoom;
          tryOpenPending();
        }
        break;
      // 房间面板 / 语音 / 指令面板的帧交给第二个 script（它挂在这个钩子上）
      default:
        if (window.__MESSAGE_SEARCH_FRAME__ && window.__MESSAGE_SEARCH_FRAME__(f)) break;
        if (window.__EXTRA_FRAME__) window.__EXTRA_FRAME__(f);
        break;
    }
  };
  ws.onclose = () => {
    if (ws !== socket) return;
    window.DChatMiniApp.stop();
    window.DChatVoiceTranscript?.onDisconnect();
    sendState.disconnect();
    ws = null;
    loggedIn = false;
    currentRoom = confirmedRoom = '';
    roomBuf = [];
    window.DChatCenter?.offline();
    setState('已断开', false);
    fileTickets.clear();
    imageBusy = false; imageQueue.length = 0; imageRequested.clear();
    imageFailed.clear();
    clearTimeout(imageQueueTimer); imageQueueTimer = null;
    for (const timer of imageLoadTimers.values()) clearTimeout(timer);
    imageLoadTimers.clear();
    pendingFileLinks.clear();
    for (const url of fileObjectUrls.values()) URL.revokeObjectURL(url);
    fileObjectUrls.clear();
    setComposerEnabled(false); sendEl.disabled = true; pickEl.disabled = true;
    // 断线时把"等附件号"的等待全部放掉：否则 submit() 会一直空等，
    // 用户看到的就是"按了发送什么也没发生"。
    while (uploadWaiters.length) {
      const waiter = uploadWaiters.shift();
      if (waiter) waiter.fin({id:'', error:'连接中断', retryable:false});
    }
    imageBusy = false;
    imageQueue.length = 0;
    if (credentials) reconnect.start();
  };
  ws.onerror = () => setState('连接异常，等待恢复', false);
}

/** 上游地址由网关配置；此值仅用于页面提示。 */
function defaultServer() {
  return '本站网关';
}

document.getElementById('loginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const host = defaultServer();
  const user = document.getElementById('user').value;
  const pass = document.getElementById('pass').value;
  const reg = document.getElementById('reg').checked;
  credentials = {host: host, user: user, pass: pass, reg: false};
  // 只保留昵称；清理旧版保存的密码。
  try {
    localStorage.setItem('dchat_last', JSON.stringify({host: host, user: user}));
    localStorage.removeItem('dchat_login');
    localStorage.removeItem('dchat_skip_resume');
  } catch (err) { /* 隐私模式下 localStorage 会抛异常，忽略即可 */ }
  add('sys', '正在连接 ' + host + ' …');
  connect(host, user, pass, reg);
});

let sessionRestoreTimer = null;
// 打开页面时恢复昵称；HTTPS Cookie 有效时自动恢复会话。
function restoreSession() {
  clearTimeout(sessionRestoreTimer);
  sessionRestoreTimer = null;
  if (location.protocol !== 'https:' || credentials) {
    document.body.classList.remove('auth-checking');
    return;
  }
  try { if (localStorage.getItem('dchat_skip_resume') === '1') {
    document.body.classList.remove('auth-checking'); return;
  } } catch (_) {}
  document.body.classList.add('auth-checking');
  window.DChatAuth.state().then((valid) => {
    if (valid && !credentials) {
      credentials = {host:defaultServer(), user:'', pass:'', resume:true};
      connect(credentials.host, '', '', false);
    }
  }).catch(() => {
    document.getElementById('transportNote').textContent = '暂时无法检查会话；网络恢复后会重试。';
    if (!credentials) sessionRestoreTimer = setTimeout(restoreSession, 5000);
  }).finally(() => document.body.classList.remove('auth-checking'));
}

(function autoLogin() {
  let last = null;
  try {
    last = JSON.parse(localStorage.getItem('dchat_last') || 'null');
    localStorage.removeItem('dchat_login');
  } catch (e) { last = null; }
  // 上游地址始终由网关统一配置。
  const hostInput = document.getElementById('host');
  hostInput.value = defaultServer();
  // 昵称：记住过就填好。
  const userInput = document.getElementById('user');
  if (last && last.user) userInput.value = last.user;
  if (userInput.value) document.getElementById('pass').focus();
  restoreSession();
})();
window.addEventListener('online', () => {
  if (credentials) {
    if (!ws || ws.readyState === WebSocket.CLOSED) reconnect.online();
  } else restoreSession();
});
window.addEventListener('offline', () => reconnect.offline());

/**
 * 把输入框里的内容读成一条消息文本。
 *
 * 输入框是 contenteditable：文字是文本节点，图片/文件是**不可编辑的小卡片**
 * （contenteditable=false，退格键能整块删掉），这里把它们还原成 `[[file:ID|名字]]`
 * 标记 —— 渲染消息时又变回图片/文件卡片。
 */
function composerText() {
  const parts = [];
  const walk = (node) => {
    if (node.nodeType === 3) { parts.push(node.textContent); return; }   // 文本节点
    if (node.nodeType !== 1) return;
    if (node.classList && node.classList.contains('chip')) {
      const prefix = node.dataset.key ? ('staged:' + node.dataset.key) : node.dataset.id;
      parts.push('[[file:' + prefix + '|' + encodeURIComponent(node.dataset.name) + ']]');
      return;
    }
    if (node.tagName === 'BR') { parts.push('\n'); return; }
    const block = node.tagName === 'DIV' || node.tagName === 'P';
    if (block && parts.length) parts.push('\n');
    node.childNodes.forEach(walk);
  };
  inputEl.childNodes.forEach(walk);
  return parts.join('').replace(/\u00a0/g, ' ').trim();
}

function clearComposer() { inputEl.innerHTML = ''; }

/** 输入框能不能用（contenteditable 用开关，不是 disabled 属性）。 */
function setComposerEnabled(on) {
  inputEl.setAttribute('contenteditable', on ? 'true' : 'false');
  inputEl.classList.toggle('off', !on);
}

let sending = false;
const sendStatusEl = document.getElementById('sendStatus');
let sendStatusTimer = null;
const sendState = window.DChatSendState.create((state, pending, reason) => {
  clearTimeout(sendStatusTimer);
  sendEl.disabled = !loggedIn || state === 'sending';
  sendStatusEl.classList.toggle('failed', state === 'failed');
  if (state === 'sending') {
    sendStatusEl.textContent = '发送中，等待服务器确认…';
    saveDraft();
  } else if (state === 'failed') {
    sendStatusEl.textContent = reason || '发送状态未确认，草稿已保留';
    saveDraft();
  } else {
    // Only remove the exact submitted version. Edits made while waiting stay intact.
    if ((viewRoom() || 'hall') === pending.room) {
      if (pending.mode === 'markdown' && window.DChatMarkdown.active() &&
          window.DChatMarkdown.value().trim() === pending.raw) window.DChatMarkdown.clear();
      if (pending.mode === 'plain' && !window.DChatMarkdown.active() &&
          composerText() === pending.raw) clearComposer();
      saveDraft();
    } else {
      const draft = window.DChatDraftStore.read(draftUser, pending.room);
      if (draft && (pending.mode === 'markdown' ? draft.markdown.trim() : draft.plain) === pending.raw) {
        draft[pending.mode === 'markdown' ? 'markdown' : 'plain'] = '';
        window.DChatDraftStore.write(draftUser, pending.room, draft);
      }
    }
    sendStatusEl.textContent = '已发送';
    sendStatusTimer = setTimeout(() => { sendStatusEl.textContent = ''; }, 3000);
  }
});

function sendChatText(mode, text, apps) {
  const room = viewRoom() || 'hall';
  const pending = sendState.begin(room, mode, text);
  if (!pending) return;
  const header = (apps ? apps.op : 'SEND') + '\t' + pending.id + '\t' + mode + '\t';
  if (!send(header + (apps ? room + '\t' + apps.data + '\t' : '') + text))
    sendState.fail(pending.id, '连接不可用，草稿已保留');
}

/**
 * 发送：附件**到这里才上传**（放进输入框时只是暂存），拿到附件号后
 * 把消息里的占位标记换成真实 id，再把整条消息发出去。
 */
async function submit() {
  if (sending || sendState.current()) return;
  const room = viewRoom();
  const markdown = window.DChatMarkdown?.active();
  const draft = markdown ? window.DChatMarkdown.value().trim() : composerText();
  if (!draft) return;
  let apps;
  sending = true;
  try {
    // Sidebar selection is optimistic. Wait for the gateway before uploading
    // bytes or deciding whether this is a group, a direct chat or the lobby.
    if (room && loggedIn && confirmedRoom !== room) {
      const socket = ws;
      const until = performance.now() + 4000;
      while (confirmedRoom !== room && performance.now() < until &&
             room === viewRoom() && loggedIn && ws === socket)
        await new Promise(resolve => setTimeout(resolve,50));
      if (room !== viewRoom() || socket !== ws || !loggedIn) return;
      if (confirmedRoom !== room) throw new Error('会话尚未就绪，请稍后重试。');
    }
    apps = await window.DChatAppLinks.prepare(draft,markdown);
  } catch (error) {
    add('err',error.message);
    return;
  } finally { sending = false; }
  if (room !== viewRoom() || markdown !== window.DChatMarkdown?.active() ||
      draft !== (markdown ? window.DChatMarkdown.value().trim() : composerText())) {
    add('err','草稿或房间已变化，请重新确认发送。');
    return;
  }
  if (window.DChatMarkdown && window.DChatMarkdown.active()) {
    const text = window.DChatMarkdown.value().trim();
    if (!text) return;
    if (!loggedIn || !ws || ws.readyState !== WebSocket.OPEN) {
      add('err', '连接不可用，Markdown 草稿已保留'); saveDraft(); return;
    }
    sendChatText('markdown', text, apps);
    return;
  }
  const raw = composerText();
  if (!raw) return;
  if (window.DChatColorTools.handle(raw)) return;
  if (!loggedIn || !ws || ws.readyState !== WebSocket.OPEN) {
    add('err', '连接不可用，草稿已保留'); saveDraft(); return;
  }
  let text = raw;
  const tokens = [...raw.matchAll(/\[\[file:staged:([A-Za-z0-9]+)\|([^\]]*)\]\]/g)];
  if (tokens.length) {
    sending = true;
    try {
      for (const token of tokens) {
        const info = stagedFiles.get(token[1]);
        if (!info) { text = text.replace(token[0], ''); continue; }
        if (room !== viewRoom()) return;
        const result = await uploadStagedWithRetry(info);
        if (room !== viewRoom()) return;
        if (!result.id) {
          add('err', '上传失败：' + info.name + '（' + (result.error || '未收到确认') + '），消息与附件仍在输入框中');
          return;
        }
        const id = result.id;
        text = text.replace(token[0], '[[file:' + id + '|' + token[2] + ']]');
        const chip = inputEl.querySelector('.chip[data-key="' + token[1] + '"]');
        if (chip) { chip.dataset.id = id; delete chip.dataset.key; }
        stagedFiles.delete(token[1]);
      }
    } finally {
      sending = false;
    }
    text = text.trim();
    if (!text) return;
  }
  // 在聊天框里直接敲 /cp <新密码>：和「账号」页签走同一条路 —— 先记下新密码，
  // 等服务端回「密码已修改」再把本机记住的那一份换掉。
  notePasswordChange(text);
  if (text.startsWith('/')) {
    if (!send('INPUT\t' + text)) { add('err', '指令发送失败，草稿已保留'); saveDraft(); return; }
    clearComposer(); saveDraft();
  } else {
    sendChatText('plain', text, apps);
  }
}
const roomsEl = document.getElementById('rooms');
const roomItemsEl = document.getElementById('roomItems');
const whereEl = document.getElementById('where');
const contextPanelEl = document.getElementById('contextPanel');
const contextToggleEl = document.getElementById('contextToggle');
contextToggleEl.addEventListener('click', () => {
  if (!contextPanelEl.hidden && !contextPanelEl.classList.contains('closing')) {
    closeAnimated(contextPanelEl, () => { contextPanelEl.hidden = true; });
  } else {
    clearTimeout(contextPanelEl.closeTimer);
    contextPanelEl.classList.remove('closing');
    contextPanelEl.hidden = false;
  }
  const open = !contextPanelEl.hidden && !contextPanelEl.classList.contains('closing');
  contextToggleEl.setAttribute('aria-expanded', String(open));
  if (open && loggedIn) send('MEMBERS');
});
document.getElementById('refreshMembers').addEventListener('click', () => {
  if (loggedIn) send('MEMBERS');
});

/** 把一批 ROOM 行画成左侧列表。点一下就切会话（等价于 /open <id>）。 */
function renderRooms() {
  roomItemsEl.innerHTML = '';
  let currentName = '';
  for (const f of roomBuf) {
    // ROOM \t id \t kind \t 名字 \t 成员数 \t 最大人数 \t 我的角色
    const id = f[1], kind = f[2], name = f[3], members = f[4], max = f[5], role = f[6];
    const row = document.createElement('div');
    row.className = 'room' + (id === currentRoom ? ' on' : '');
    row.dataset.roomId = id;
    row.setAttribute('role', 'button');
    row.setAttribute('tabindex', '0');
    row.setAttribute('aria-current', id === currentRoom ? 'page' : 'false');
    const nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = name || id;
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = (kind === 'hall' ? '大厅' : members + '/' + max + ' 人') +
                      (role && role !== 'member' ? '　' + role : '');
    row.append(nm, sub);
    const openRoom = () => {
      if (id !== currentRoom) goRoom(id, true);  // 让地址栏变成 /room/<id>，可收藏可分享
      document.body.classList.remove('drawer');  // 手机上选完自动收起
      document.getElementById('menu').setAttribute('aria-expanded', 'false');
    };
    row.addEventListener('click', openRoom);
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRoom(); }
    });
    roomItemsEl.appendChild(row);
    if (id === currentRoom) currentName = name || id;
  }
  whereEl.textContent = currentName || '选择会话';
  if (!contextPanelEl.hidden && currentRoom === wantRoom) send('MEMBERS');
  // 列表到了：这时候 /open 才有东西可查
  tryOpenPending();
  // 从首页进来（地址里没房间）时，等网关告诉我们当前在哪个会话，
  // 再把「房间设置」入口显出来——不然那个链接永远是隐藏的。
  if (!wantRoom && currentRoom) {
    wantRoom = currentRoom;
    syncRoomLink();
  }
}

// 手机上的 ☰：展开/收起会话抽屉
document.getElementById('menu').addEventListener('click', () => {
  document.body.classList.toggle('drawer');
  document.getElementById('menu').setAttribute('aria-expanded', document.body.classList.contains('drawer') ? 'true' : 'false');
});
document.addEventListener('keydown', (e) => {
  if (document.body.classList.contains('center-open')) return;
  if (e.key === 'Escape' && !profileMenuEl.hidden) {
    closeProfile(); profileTriggerEl.focus(); return;
  }
  if (e.key === 'Escape' && document.body.classList.contains('drawer')) {
    document.body.classList.remove('drawer');
    document.getElementById('menu').setAttribute('aria-expanded', 'false');
    document.getElementById('menu').focus();
  }
  if (e.key === 'Escape' && !contextPanelEl.hidden) {
    closeAnimated(contextPanelEl, () => { contextPanelEl.hidden = true; });
    contextToggleEl.setAttribute('aria-expanded', 'false');
    contextToggleEl.focus();
  }
  if (e.key === 'Escape' && !commandPaletteEl.hidden) { closeCommands(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (commandPaletteEl.hidden) openCommands(); else closeCommands();
  }
});

sendEl.addEventListener('click', submit);
// Enter 发送，Shift+Enter 换行（输入框是 contenteditable，不拦的话回车会插 <div>）
inputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    submit();
  }
});
// 粘贴：文件/截图走上传；纯文字按纯文本插进来（别把网页格式带进消息）
inputEl.addEventListener('paste', (e) => {
  if (!e.clipboardData) return;
  const files = [...(e.clipboardData.items || [])]
    .filter((it) => it.kind === 'file')
    .map((it) => it.getAsFile())
    .filter(Boolean);
  if (files.length) {
    // 页面底下还有一个 document 级的 paste 监听（整页粘贴用）。不 stopPropagation
    // 的话同一张图会被上传两次 —— 用户看到的就是"传图片之后一堆解码失败"。
    e.preventDefault();
    e.stopPropagation();
    for (const f of files) stageFile(f);
    return;
  }
  const text = e.clipboardData.getData('text/plain');
  if (text) {
    e.preventDefault();
    document.execCommand('insertText', false, text);
  }
});

// 发文件：读成 Base64 一帧发过去。网关那边解码写临时文件再走 /send。
// 上限由 chatrule 的 webuploadmb 决定（以前是写死的 8 MB）——
// 网页版是把整个文件塞进一帧 WebSocket，所以它和桌面端的 documentsize 分开。
// （桌面端没这个限制，它直接读盘分块发）。
const pickEl = document.getElementById('pick');
const fileEl = document.getElementById('file');

/** 等服务器回附件号的挂起上传（FIFO）。上传改成"按发送才上传"之后，
 *  这里等的是 submit 里那次上传的结果。 */
let uploadWaiters = [];

/** 已放进输入框、但还没上传的附件：key -> {file, name}。 */
const stagedFiles = new Map();
document.getElementById('clearDraft').addEventListener('click', () => {
  stagedFiles.clear();
  clearComposer();
  if (window.DChatMarkdown) window.DChatMarkdown.clear();
  saveDraft();
  if (window.DChatMarkdown?.active()) document.getElementById('markdownSource').focus();
  else inputEl.focus();
});
let stageSeq = 0;

// Only the landing page's explicit navigation carries a draft. Consume it once,
// after restoring the account's existing hall draft and before sending anything.
function importHomeDraft() {
  const incoming = history.state?.homeDraft;
  if (!incoming || location.pathname !== '/chat' || !window.DChatMarkdown) return;
  history.replaceState(null, '', '/chat');
  if (typeof incoming.text !== 'string' || !Array.isArray(incoming.files) ||
      !Number.isFinite(incoming.time) || Date.now() - incoming.time > 30 * 60 * 1000) {
    add('err', '主页草稿已过期，请返回主页重新打开。');
    return;
  }
  const previous = window.DChatMarkdown.snapshot();
  if (previous.plain || previous.markdown) {
    const dialog = document.getElementById('draftConflict');
    const owner = draftUser;
    dialog.addEventListener('close', () => {
      if (dialog.returnValue === 'append' && draftUser === owner && draftRoom === 'hall')
        appendHomeDraft(incoming, window.DChatMarkdown.snapshot());
    }, {once:true});
    dialog.showModal();
    return;
  }
  appendHomeDraft(incoming, previous);
}

function appendHomeDraft(incoming, previous) {
  const files = incoming.files.filter(f => f instanceof File);
  const existing = [...new Set([previous.plain, previous.markdown].filter(Boolean))].join('\n\n');
  const mention = incoming.ai && !/^\s*@小d(?:\s|$)/.test(incoming.text)
    ? (incoming.markdown ? '@小d\n' : '@小d ') : '';
  const text = [existing, mention + incoming.text].filter(Boolean).join('\n\n');
  const markdown = !files.length && (previous.active || incoming.markdown);
  window.DChatMarkdown.restore({active:markdown, view:'split',
    plain:markdown ? '' : text, markdown:markdown ? text : '',
    selectionStart:text.length, selectionEnd:text.length});
  for (const file of files) stageFile(file);
  saveDraft();
  if (markdown) document.getElementById('markdownSource').focus();
  else caretToEnd();
  if (files.length && incoming.markdown) add('sys', '含附件的草稿在普通输入框中编辑，发送后正文会渲染 Markdown。');
  if (incoming.ai) add('sys', '当前是公开大厅。发送后群成员可见，AI 仅回复获授权的账号。');
}

/**
 * 把文件先"放进输入框"（不发送）。图片用 object URL 直接预览 ——
 * 不经过服务器，所以不会有裂图；文件名只在悬停提示里出现。
 */
function stageFile(f) {
  if (!f) return;
  if (f.size > UPLOAD_MB * 1024 * 1024) {
    add('err', '网页版单文件上限 ' + UPLOAD_MB + ' MB（服务器设置），更大的文件请用桌面客户端');
    return;
  }
  const key = 'L' + (++stageSeq);
  const name = f.name || 'file';
  stagedFiles.set(key, { file: f, name: name });
  const chip = document.createElement('span');
  chip.className = 'chip';
  chip.contentEditable = 'false';
  chip.dataset.key = key;
  chip.dataset.name = name;
  chip.title = name + '（退格键可以删掉）';
  if (window.DChatMiniApp.isHtml(name)) {
    window.DChatAppLinks.attach(chip,f);
    chip.appendChild(document.createTextNode('HTML 小程序'));
  } else if (/^image\//.test(f.type || '') || /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(name)) {
    const img = document.createElement('img');
    img.src = URL.createObjectURL(f);
    img.alt = '';
    chip.appendChild(img);
  } else {
    const ico = document.createElement('span');
    ico.className = 'ico';
    ico.textContent = '📎';
    chip.appendChild(ico);
  }
  inputEl.appendChild(chip);
  inputEl.appendChild(document.createTextNode('\u00a0'));
  caretToEnd();
}

/** 真正把暂存的附件发给服务器，等它回附件号（id）。 */
function uploadStaged(info) {
  return new Promise((resolve) => {
    let settled = false;
    const waiter = { name: info.name, fin: (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    } };
    uploadWaiters.push(waiter);
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const at = uploadWaiters.indexOf(waiter);
      if (at >= 0) uploadWaiters.splice(at, 1);
      resolve({id:'', error:'服务器未确认上传', retryable:false});
    }, 90000);
    const reader = new FileReader();
    reader.onload = () => {
      if (settled) return;
      if (!send('UPLOAD\t' + info.name + '\t' + (String(reader.result).split(',')[1] || ''))) {
        const at = uploadWaiters.indexOf(waiter);
        if (at >= 0) uploadWaiters.splice(at, 1);
        waiter.fin({id:'', error:'连接不可用', retryable:false});
      }
    };
    reader.onerror = () => {
      if (settled) return;
      const at = uploadWaiters.indexOf(waiter);
      if (at >= 0) uploadWaiters.splice(at, 1);
      waiter.fin({id:'', error:'读取文件失败', retryable:true});
    };
    reader.readAsDataURL(info.file);
  });
}

async function uploadStagedWithRetry(info) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await uploadStaged(info);
    if (result.id || !result.retryable || attempt === 2) return result;
    await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
  }
}

/** 在输入框光标处插入一段文字（附件标记就是这么进去的）。 */
function insertAtCaret(text) {
  const el = inputEl;
  const start = (el.selectionStart === null || el.selectionStart === undefined)
    ? el.value.length : el.selectionStart;
  const end = (el.selectionEnd === null || el.selectionEnd === undefined) ? start : el.selectionEnd;
  el.value = el.value.slice(0, start) + text + el.value.slice(end);
  const pos = start + text.length;
  el.focus();
  try { el.setSelectionRange(pos, pos); } catch (e) { /* 老浏览器忽略 */ }
}

/** 把光标挪到可编辑区末尾。 */
function caretToEnd() {
  inputEl.focus();
  const range = document.createRange();
  range.selectNodeContents(inputEl);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

/** 在光标处插入一个节点（附件卡片）。 */
function insertNodeAtCaret(node) {
  inputEl.focus();
  const sel = window.getSelection();
  let range;
  if (sel && sel.rangeCount && inputEl.contains(sel.anchorNode)) {
    range = sel.getRangeAt(0);
    range.deleteContents();
  } else {
    range = document.createRange();
    range.selectNodeContents(inputEl);
    range.collapse(false);
  }
  range.insertNode(node);
  // 卡片后面留一个可编辑的空位，否则光标会贴在卡片上不好继续打字
  const space = document.createTextNode('\u00a0');
  node.parentNode.insertBefore(space, node.nextSibling);
  range.setStartAfter(space);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

/**
 * 往输入框里放一个附件卡片：图片显示缩略图，其它显示 📎 + 名字。
 * 卡片是 contenteditable=false，所以**退格键能整块删掉**。
 */
function insertAttachmentChip(id, name) {
  const chip = document.createElement('span');
  chip.className = 'chip';
  chip.contentEditable = 'false';
  chip.dataset.id = id;
  chip.dataset.name = name;
  chip.title = name + '（退格键可以删掉）';
  if (/\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(name)) {
    const img = document.createElement('img');
    wireImage(img, id);
    img.alt = '';
    chip.appendChild(img);
  } else {
    const ico = document.createElement('span');
    ico.textContent = '📎';
    chip.appendChild(ico);
  }
  const label = document.createElement('span');
  label.className = 'nm';
  label.textContent = name;
  chip.appendChild(label);
  // 直接接到输入框末尾：比"按光标插入"稳 —— 光标在别处（甚至没聚焦）也不会把卡片塞丢
  inputEl.appendChild(chip);
  inputEl.appendChild(document.createTextNode('\u00a0'));
  caretToEnd();
}

pickEl.addEventListener('click', () => fileEl.click());
fileEl.addEventListener('change', () => {
  for (const f of fileEl.files) stageFile(f);
  fileEl.value = '';
});
// ---- 拖拽：文件拖进窗口任何地方都收 ----
let dragDepth = 0;
document.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
  e.preventDefault();
  dragDepth++;
  document.body.classList.add('dragging');
});
document.addEventListener('dragover', (e) => {
  if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault();
});
document.addEventListener('dragleave', (e) => {
  if (!dragDepth) return;
  dragDepth--;
  if (dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); }
});
document.addEventListener('drop', (e) => {
  if (!e.dataTransfer) return;
  const files = [...(e.dataTransfer.files || [])];
  if (!files.length) return;
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('dragging');
  for (const f of files) stageFile(f);
});

// ---- 粘贴：截图/图片直接粘进输入框 ----
document.addEventListener('paste', (e) => {
  if (!e.clipboardData) return;
  const files = [...(e.clipboardData.items || [])]
    .filter((it) => it.kind === 'file')
    .map((it) => it.getAsFile())
    .filter(Boolean);
  if (!files.length) return;      // 纯文字照旧粘
  e.preventDefault();
  for (const f of files) stageFile(f);
});
