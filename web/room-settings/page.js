const ROOM = document.getElementById('dchatConfig').dataset.room || '';
let ws = null, credentials = null, reconnectDelay = 2000, myRole = '';
let reconnectTimer = null;
let loggedIn = false;   // 服务端确认过「已登录」（登录阶段的 ERROR 才当认证失败）
let original = {};   // 服务端下发的原值，用来算「到底改了哪几项」
let dirty = false;
let saving = false;

function el(id) { return document.getElementById(id); }
function setState(t, on) { el('state').textContent = t; el('state').className = on ? 'on' : ''; }
function send(line) { if (ws && ws.readyState === 1) ws.send(line); }
function msg(text, bad) {
  const d = document.createElement('div');
  d.className = bad ? 'bad' : 'ok';
  d.textContent = text;
  el('msg').innerHTML = '';
  el('msg').appendChild(d);
}
if (ROOM) el('back').href = '/room/' + encodeURIComponent(ROOM);

// 重试进房，直到拿到 SETTINGS 为止（见上面 STATE 分支的说明）
let openTries = 0;
let gotSettings = false;
function askOpen() {
  if (gotSettings || !ROOM) return;
  send('INPUT\t/open ' + ROOM);
  if (++openTries < 8) setTimeout(askOpen, 1500);
}

function connect(host, user, pass) {
  clearTimeout(reconnectTimer);
  if (ws) {
    ws.onopen = null; ws.onmessage = null; ws.onclose = null; ws.onerror = null;
    try { ws.close(); } catch (_) {}
  }
  el('login').style.display = 'none';
  setState('连接中…', false);
  loggedIn = false;
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  ws = new WebSocket(proto + location.host + '/ws');
  const socket = ws;
  ws.onopen = () => {
    setState('已连接', true);
    send(credentials && credentials.resume ? 'RESUME' :
      'LOGIN\t' + user + '\t' + pass + '\t0');
  };
  ws.onmessage = (ev) => {
    const f = ev.data.split('\t');
    if (f[0] === 'AUTH_REQUIRED') {
      credentials = null;
      if (ws) { ws.onclose = null; ws.close(); ws = null; }
      el('login').style.display = '';
      document.body.classList.remove('auth-checking');
      setState('请重新登录', false);
      return;
    }
    if (f[0] === 'AUTH_TICKET') {
      const active = credentials;
      window.DChatAuth.redeem(f[1]).then((ok) => {
        if (!ok || !active || credentials !== active) return;
        credentials.pass = '';
        credentials.resume = true;
        try { localStorage.setItem('dchat_login_epoch', String(Date.now())); } catch (_) {}
      }).catch(() => msg('当前连接正常，但自动登录会话暂未保存', true));
      return;
    }
    if (f[0] === 'STATE') {
      setState(f[1] + (f[2] ? '　' + f[2] : ''), f[1] === '已登录');
      loggedIn = (f[1] === '已登录');
      if (loggedIn) reconnectDelay = 2000;
      // 登录成功后进这个房间：SETTINGS 帧描述的是「当前会话」的设置，不进房就没有。
      // **要重试**：登录那一刻服务器还没把会话列表发过来，ChatCore 的 SwitchRoom
      // 会在本地查不到这个 id 而直接返回「没有这个会话」。列表到之前发的都白发。
      if (f[1] === '已登录' && ROOM) { openTries = 0; askOpen(); }
      return;
    }
    if (f[0] === 'SETTINGS') { original = {}; myRole = f[3] || ''; gotSettings = true; return; }
    if (f[0] === 'SETTING') { original[f[1]] = f[2]; return; }
    if (f[0] === 'SETTINGS_END') {
      fill();
      if (saving) msg('服务端已更新设置', false);
      saving = false;
      dirty = false;
      return;
    }
    if (f[0] === 'ERROR') {
      msg(f[1], true);
      // 只有确定是凭据无效时才停重连；网络或上游故障保留内存凭据。
      if (!loggedIn) {
        if ((f[1] || '').includes('昵称已被占用')) {
          credentials = null;
          clearTimeout(reconnectTimer);
          if (ws) { ws.onclose = null; ws.close(); ws = null; }
          el('login').style.display = '';
          document.body.classList.remove('auth-checking');
          setState('账号已在其他窗口连接', false);
          return;
        }
        const rejected = /密码错误|用户名不存在|用户名已存在|已被封|登录失败次数过多/.test(f[1] || '');
        if (!rejected) { if (ws && ws.readyState !== WebSocket.CLOSED) ws.close(); return; }
        credentials = null;
        clearTimeout(reconnectTimer);
        try {
          localStorage.removeItem('dchat_login');
          localStorage.setItem('dchat_skip_resume', '1');
        } catch (e) { /* 隐私模式忽略 */ }
        window.DChatAuth.logout().catch(() => {});
        el('login').style.display = '';
        // 这条连接已经死了，摘掉回调再关：否则重新登录时会多出一条连接
        if (ws) {
          ws.onopen = null; ws.onmessage = null; ws.onclose = null; ws.onerror = null;
          try { ws.close(); } catch (e) { /* 已关 */ }
          ws = null;
        }
      }
      return;
    }
    // SYS / INFO 是聊天流的噪音，设置页不显示
  };
  ws.onclose = () => {
    if (ws !== socket) return;
    ws = null;
    loggedIn = false;
    setState('已断开', false);
    if (credentials) {
      reconnectTimer = setTimeout(() => {
        if (credentials) connect(credentials.host, credentials.user, credentials.pass);
      }, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 2, 30000);
    }
  };
  ws.onerror = () => msg('连接出错', true);
}
window.addEventListener('storage', (event) => {
  if (!event.newValue) return;
  if (event.key === 'dchat_login_epoch' && !credentials) {
    try { localStorage.removeItem('dchat_skip_resume'); } catch (_) {}
    restoreSession();
  }
  if (event.key === 'dchat_logout_epoch') {
    credentials = null;
    clearTimeout(reconnectTimer);
    if (ws) { ws.onclose = null; ws.close(); ws = null; }
    location.reload();
  }
});

/** 把服务端下发的 8 项填进表单。 */
function fill() {
  const put = (id, value) => {
    const e = el(id);
    if (!e) return;
    if (e.type === 'checkbox') e.checked = (value === 'true');
    else e.value = value;
  };
  put('f-name', original.name || '');
  put('f-ann', original.announcement || '');
  put('f-join', original.joinmode || 'approval');
  put('f-max', original.maxmembers || '');
  put('f-cache', original.cachemaxmb || '');
  put('f-listed', original.listed || 'false');
  put('f-imp', original.importantnotice || 'false');
  put('f-enc', original.fileencryption || 'false');
  el('panel').style.display = 'block';
  // 能不能改由服务器说了算，这里只是提前把按钮灰掉，少一次白跑
  const canEdit = (myRole === 'owner' || myRole === 'admin');
  el('rolegap').style.display = canEdit ? 'none' : 'block';
  for (const control of el('panel').querySelectorAll('input,select,textarea')) control.disabled = !canEdit;
  el('save').disabled = !canEdit || saving;
}

for (const control of document.querySelectorAll('#panel input,#panel select,#panel textarea')) {
  control.addEventListener('input', () => {
    if (saving) return;
    dirty = true;
    msg('有未保存的修改', false);
  });
  control.addEventListener('change', () => {
    if (saving) return;
    dirty = true;
    msg('有未保存的修改', false);
  });
}
window.addEventListener('beforeunload', (event) => {
  if (!dirty) return;
  event.preventDefault();
  event.returnValue = '';
});

function save() {
  if (saving || !loggedIn || (myRole !== 'owner' && myRole !== 'admin')) return;
  for (const id of ['f-name','f-ann','f-max','f-cache']) {
    const control = el(id);
    if (!control.checkValidity()) { control.reportValidity(); control.focus(); return; }
  }
  const now = {
    name: el('f-name').value,
    announcement: el('f-ann').value,
    joinmode: el('f-join').value,
    maxmembers: el('f-max').value,
    cachemaxmb: el('f-cache').value,
    listed: el('f-listed').checked ? 'true' : 'false',
    importantnotice: el('f-imp').checked ? 'true' : 'false',
    fileencryption: el('f-enc').checked ? 'true' : 'false'
  };
  let sent = 0;
  for (const key of Object.keys(now)) {
    // 空值跳过：数值框被清空时服务器只会回一个非法值错误，不如不提交
    if (now[key] === '') continue;
    if ((original[key] || '') === now[key]) continue;
    send('INPUT\t/set ' + key + ' ' + now[key]);
    ++sent;
  }
  if (sent) {
    saving = true;
    dirty = false;
    el('save').disabled = true;
    msg('已提交 ' + sent + ' 项修改，等待服务端确认…', false);
    setTimeout(() => {
      if (!saving) return;
      saving = false;
      el('save').disabled = false;
      msg('尚未收到设置确认，请刷新后核对结果。', true);
    }, 8000);
  } else msg('没有改动', false);
}

el('save').addEventListener('click', save);
el('loginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const host = '本站网关';
  credentials = {host: host, user: el('user').value, pass: el('pass').value};
  try {
    localStorage.setItem('dchat_last', JSON.stringify({host, user: credentials.user}));
    localStorage.removeItem('dchat_login');
    localStorage.removeItem('dchat_skip_resume');
  } catch (err) { /* 隐私模式忽略 */ }
  connect(credentials.host, credentials.user, credentials.pass);
});

let sessionRestoreTimer = null;
function restoreSession() {
  clearTimeout(sessionRestoreTimer);
  sessionRestoreTimer = null;
  if (location.protocol !== 'https:' || credentials) {
    document.body.classList.remove('auth-checking'); return;
  }
  try { if (localStorage.getItem('dchat_skip_resume') === '1') {
    document.body.classList.remove('auth-checking'); return;
  } } catch (_) {}
  document.body.classList.add('auth-checking');
  window.DChatAuth.state().then((valid) => {
    if (valid && !credentials) {
      credentials = {host:'本站网关', user:'', pass:'', resume:true};
      connect(credentials.host, '', '');
    }
  }).catch(() => {
    el('loginHint').textContent = '暂时无法检查会话；网络恢复后会重试。';
    if (!credentials) sessionRestoreTimer = setTimeout(restoreSession, 5000);
  }).finally(() => document.body.classList.remove('auth-checking'));
}

// 设置页复用安全会话；HTTP 环境仍需手动输入密码。
(function autoLogin() {
  let last = null;
  try {
    last = JSON.parse(localStorage.getItem('dchat_last') || 'null');
    localStorage.removeItem('dchat_login');
  } catch (e) { /* 隐私模式忽略 */ }
  el('host').value = '本站网关';
  el('host').readOnly = true;
  if (last && last.user) el('user').value = last.user;
  if (ROOM) msg('要改「' + ROOM + '」的设置，先登录。', true);
  restoreSession();
})();
window.addEventListener('online', () => { if (!credentials) restoreSession(); });
