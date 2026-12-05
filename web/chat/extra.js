// ============================================================================
// 房间面板 / 语音 / 指令面板
//
// 和上面的聊天脚本共用全局作用域（两个 classic script 共享同一个全局词法环境），
// 所以 send() / add() / currentRoom 能直接用；帧通过上面 switch 的 default
// 分支转进来（window.__EXTRA_FRAME__）。
// ============================================================================

let myRole = 'member';   // 我在当前房间的角色（SETTINGS 帧带过来）
let panelRoom = '';      // 面板针对的房间

function q(id) { return document.getElementById(id); }
function pickTab(name) {
  for (const b of document.querySelectorAll('#rpanel .tabs button[data-tab]')) {
    b.classList.toggle('on', b.dataset.tab === name);
  }
  for (const id of ['find', 'create', 'members', 'online', 'account', 'manage', 'cmd']) {
    q('ptab-' + id).style.display = (id === name) ? 'block' : 'none';
  }
  const content = q('ptab-' + name);
  content.classList.remove('tab-enter');
  void content.offsetWidth;
  content.classList.add('tab-enter');
  if (name === 'online') renderOnline();
  if (name === 'manage') {
    const can = (myRole === 'owner' || myRole === 'admin');
    q('manageTip').textContent = can
      ? '你是' + (myRole === 'owner' ? '群主' : '管理员') + '，下面的操作都能用。'
      : '你是普通成员：公告/审核/踢人会被服务器拒绝（改群昵称、退群仍可用）。';
  }
}
function openPanel(tab) {
  clearTimeout(q('rpanel').closeTimer);
  q('rpanel').classList.remove('closing');
  panelReturnFocus = document.activeElement;
  q('rpanel').classList.add('on');
  pickTab(tab || 'find');
  if ((tab || 'find') === 'members') send('MEMBERS');
  q('rclose').focus();
}
let panelReturnFocus = null;
function closePanel() {
  if (!q('rpanel').classList.contains('on')) return;
  if (!q('rpanel').classList.contains('closing'))
    closeAnimated(q('rpanel'), () => q('rpanel').classList.remove('on'));
  const target = panelReturnFocus && panelReturnFocus.getClientRects().length ?
    panelReturnFocus : q('btnPanel');
  target.focus();
}

q('btnPanel').addEventListener('click', () => openPanel('manage'));
q('rclose').addEventListener('click', closePanel);
q('rpanel').addEventListener('click', (e) => { if (e.target.id === 'rpanel') closePanel(); });
q('rpanel').addEventListener('keydown', (e) => trapDialogFocus(q('rpanel'), e));
for (const b of document.querySelectorAll('#rpanel .tabs button[data-tab]')) {
  b.addEventListener('click', () => {
    pickTab(b.dataset.tab);
    if (b.dataset.tab === 'members') send('MEMBERS');
  });
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePanel(); });

// ---- 搜索 ----
q('findGo').addEventListener('click', () => {
  const kw = q('findKw').value.trim();
  if (!kw) return;
  q('findList').innerHTML = '<div class="tip">搜索中…</div>';
  send('FIND\t' + kw);
});
q('findKw').addEventListener('keydown', (e) => { if (e.key === 'Enter') q('findGo').click(); });

function joinModeText(mode) {
  return mode === 'direct' ? '可直接加入' : mode === 'auto' ? '自动审核' : '需管理员同意';
}
function renderHits(rows) {
  const box = q('findList');
  box.innerHTML = '';
  if (!rows.length) {
    box.innerHTML = '<div class="tip">没搜到。群必须由管理员打开「向公众展示」才会出现。</div>';
    return;
  }
  for (const h of rows) {
    const row = document.createElement('div'); row.className = 'prow';
    const g = document.createElement('div'); g.className = 'g';
    const b = document.createElement('b'); b.textContent = h.name || h.id;
    const s = document.createElement('span');
    s.textContent = h.id + '　' + h.members + '/' + h.max + ' 人　' + joinModeText(h.mode);
    g.append(b, s);
    const btn = document.createElement('button'); btn.textContent = '加入';
    btn.addEventListener('click', () => { send('INPUT\t/join ' + h.id); add('sys', '已请求加入 ' + h.id); });
    row.append(g, btn);
    box.appendChild(row);
  }
}

// ---- 建群 ----
q('createGo').addEventListener('click', () => {
  const id = q('newId').value.trim(), name = q('newName').value.trim();
  if (!id || !name) { add('err', '群 ID 和名称都要填'); return; }
  send('INPUT\t/create ' + id + ' ' + name);
  add('sys', '正在建群 ' + id + ' …');
  closePanel();
});

// ---- 成员 ----
q('membersGo').addEventListener('click', () => send('MEMBERS'));
function roleText(role) { return role === 'owner' ? '群主' : role === 'admin' ? '管理员' : '成员'; }
function renderMembers(rows) {
  const box = q('memberList');
  const context = q('memberItems');
  box.innerHTML = '';
  context.innerHTML = '';
  if (!rows.length) {
    box.textContent = '没有成员数据（先进一个群，再点刷新）。';
    context.textContent = '当前会话没有成员数据。';
    return;
  }
  const can = (myRole === 'owner' || myRole === 'admin');
  for (const m of rows) {
    const sideRow = document.createElement('div'); sideRow.className = 'member-row';
    const avatar = document.createElement('span'); avatar.className = 'avatar';
    avatar.textContent = (m.nick || '?').slice(0, 1).toUpperCase(); avatar.setAttribute('aria-hidden', 'true');
    const sideName = document.createElement('span'); sideName.className = 'member-name';
    sideName.textContent = m.display || m.nick;
    const sideRole = document.createElement('span'); sideRole.className = 'member-role';
    sideRole.textContent = roleText(m.role);
    sideRow.append(avatar, sideName, sideRole); context.appendChild(sideRow);
    const row = document.createElement('div'); row.className = 'prow';
    const g = document.createElement('div'); g.className = 'g';
    const b = document.createElement('b');
    b.textContent = m.nick + (m.display ? '（' + m.display + '）' : '');
    const s = document.createElement('span'); s.textContent = roleText(m.role);
    g.append(b, s); row.appendChild(g);
    if (can && m.role !== 'owner') {
      const r = document.createElement('button'); r.className = 'ghost';
      r.textContent = (m.role === 'admin') ? '降为成员' : '设为管理员';
      r.addEventListener('click', () => {
        send('INPUT\t/role ' + m.nick + ' ' + (m.role === 'admin' ? 'member' : 'admin'));
      });
      const k = document.createElement('button'); k.className = 'warn'; k.textContent = '踢出';
      k.addEventListener('click', () => { if (confirm('把 ' + m.nick + ' 踢出该群？')) send('INPUT\t/gkick ' + m.nick); });
      row.append(r, k);
    }
    box.appendChild(row);
  }
}

// ---- 在线名单 / 私聊 ----
// 名单由网关推（登录后一次，有人进出再推），不是每次开面板都问服务器。
let onlineNicks = [];
function renderOnline() {
  const box = q('onlineList');
  box.innerHTML = '';
  if (!onlineNicks.length) {
    box.innerHTML = '<div class="tip">现在只有你自己在线（这个列表不含自己）。</div>';
    return;
  }
  const me = (window.__MINE__ || '');
  for (const nick of onlineNicks) {
    const row = document.createElement('div'); row.className = 'prow';
    const g = document.createElement('div'); g.className = 'g';
    const b = document.createElement('b'); b.textContent = nick;
    g.appendChild(b);
    if (nick === me) {
      const s = document.createElement('span'); s.textContent = '这是我';
      g.appendChild(s);
    }
    row.appendChild(g);
    if (nick !== me) {
      const btn = document.createElement('button'); btn.textContent = '私聊';
      btn.addEventListener('click', () => {
        send('INPUT\t/dm ' + nick);
        add('sys', '正在和 ' + nick + ' 建立私聊…');
        closePanel();
      });
      row.appendChild(btn);
    }
    box.appendChild(row);
  }
}

// ---- 管理 ----
q('annGo').addEventListener('click', () => {
  const t = q('annText').value.trim();
  if (!t) { send('INPUT\t/announce'); return; }
  send('INPUT\t/announce ' + t);
  add('sys', '已提交公告');
});
q('auditGo').addEventListener('click', () => {
  q('pendingList').innerHTML = '<div class="tip">拉取中…</div>';
  send('AUDIT');
});
q('nickGo').addEventListener('click', () => {
  const n = q('nickText').value.trim();
  if (!n) { add('err', '群昵称不能为空'); return; }
  send('INPUT\t/nick ' + n);
});
q('leaveGo').addEventListener('click', () => {
  if (!panelRoom) { add('err', '还没进任何群'); return; }
  if (!confirm('退出 ' + panelRoom + ' ？')) return;
  send('INPUT\t/leave ' + panelRoom);
});
q('deleteGo').addEventListener('click', () => {
  if (!panelRoom) { add('err', '还没进任何群'); return; }
  if (!confirm('解散 ' + panelRoom + ' ？不可恢复。')) return;
  send('INPUT\t/delete ' + panelRoom);
});
function renderPending(rows) {
  const box = q('pendingList');
  box.innerHTML = '';
  if (!rows.length) { box.innerHTML = '<div class="tip">没有待审的申请。</div>'; return; }
  for (const nick of rows) {
    const row = document.createElement('div'); row.className = 'prow';
    const g = document.createElement('div'); g.className = 'g';
    const b = document.createElement('b'); b.textContent = nick;
    g.appendChild(b); row.appendChild(g);
    const ok = document.createElement('button'); ok.textContent = '同意';
    ok.addEventListener('click', () => { send('INPUT\t/ok ' + nick); row.remove(); });
    const no = document.createElement('button'); no.className = 'warn'; no.textContent = '拒绝';
    no.addEventListener('click', () => { send('INPUT\t/no ' + nick); row.remove(); });
    row.append(ok, no);
    box.appendChild(row);
  }
}

// ---- 指令面板（走和聊天框完全相同的路径，权限由服务器判）----
q('cmdBan').addEventListener('click', () => { const n = q('cmdNick').value.trim(); if (n) send('INPUT\t/ban ' + n); });
q('cmdKick').addEventListener('click', () => { const n = q('cmdNick').value.trim(); if (n) send('INPUT\t/kick ' + n); });
q('cmdUnban').addEventListener('click', () => { const n = q('cmdNick').value.trim(); if (n) send('INPUT\t/unban ' + n); });
q('cmdSayGo').addEventListener('click', () => { const t = q('cmdSay').value.trim(); if (t) send('INPUT\t/say ' + t); });
q('cmdOps').addEventListener('click', () => send('INPUT\t/ops'));
q('blockGo').addEventListener('click', () => { const n = q('blockNick').value.trim(); if (n) send('INPUT\t/block ' + n); });
q('unblockGo').addEventListener('click', () => { const n = q('blockNick').value.trim(); if (n) send('INPUT\t/unblock ' + n); });
q('blocksGo').addEventListener('click', () => send('INPUT\t/blocks'));

// ---- 账号：改密码 ----
// 走 /cp（服务器会校验强度，太短/太简单由服务器拒绝并回 ERROR）。
// 新密码先记在 pendingNewPass 里；收到「密码已修改」的回执后，才把本机记住的
// 密码换成新的（见 SYS 分支）。这样自动登录不会拿着旧密码一直失败。
q('cpGo').addEventListener('click', () => {
  const a = q('cpNew').value, b = q('cpNew2').value;
  if (!a) { add('err', '新密码不能为空'); return; }
  if (a !== b) { add('err', '两次输入不一致'); return; }
  if (a.indexOf(' ') >= 0) { add('err', '密码里不能有空格'); return; }
  pendingNewPass = a;
  send('INPUT\t/cp ' + a);
  q('cpNew').value = '';
  q('cpNew2').value = '';
  add('sys', '已提交改密码，注意看下面的结果。成功后本机会自动改成新密码。');
});

// ---- 收网关推来的结构化列表 ----
let pendingHits = null, pendingMembers = null, pendingReqs = null;
let pendingPlay = '';

window.__EXTRA_FRAME__ = function (f) {
  switch (f[0]) {
    case 'SETTINGS':
      panelRoom = f[1] || '';
      myRole = f[3] || 'member';
      break;
    case 'NAMES':
      // NAMES \t <人数> \t <昵称>…
      onlineNicks = f.slice(2);
      renderOnline();
      break;
    case 'GHITS':    pendingHits = []; break;
    case 'GHIT':
      if (pendingHits) {
        pendingHits.push({id: f[1], name: f[2], members: f[3], max: f[4], mode: f[5]});
      }
      break;
    case 'GHITS_END':
      if (pendingHits) { renderHits(pendingHits); pendingHits = null; }
      break;
    case 'MEMBERS':   pendingMembers = []; break;
    case 'MEMBER':
      if (pendingMembers) pendingMembers.push({nick: f[1], role: f[2], display: f[3] || ''});
      break;
    case 'MEMBERS_END':
      if (pendingMembers) { renderMembers(pendingMembers); pendingMembers = null; }
      break;
    case 'PENDING':   pendingReqs = []; break;
    case 'REQ':       if (pendingReqs) pendingReqs.push(f[1]); break;
    case 'PENDING_END':
      if (pendingReqs) { renderPending(pendingReqs); pendingReqs = null; }
      break;
    case 'FILEOFFER': {
      // 别人发的附件：画成和客户端一样的卡片（图片直接显示、文件点一下就下载）
      appendFileOffer(f[1], f[2] === '1', f[3] || '', f[4] || '');
      break;
    }
    case 'FILE': {
      // 网关已经把附件落到本机：语音直接放，其它给下载链接
      if (pendingPlay && f[1] === pendingPlay) {
        fileUrl(f[1]).then((url) => {
          const audio = new Audio(url);
          audio.controls = true;
          audio.play().catch(() => add('sys', '浏览器拦了自动播放，点播放键即可'));
          const d = document.createElement('div'); d.className = 'row sys';
          d.appendChild(audio);
          document.getElementById('log').appendChild(d);
        }).catch(() => add('err', '语音读取失败，请重试'));
        pendingPlay = '';
        return true;
      }
      break;
    }
  }
};

// ============================================================================
// 语音：在浏览器里录 16 kHz / 单声道 / 16 位 PCM WAV
//
// 格式和桌面端、安卓端**必须一致**，否则发出去对方放不出来
// （src/voice_notes.h：16000 Hz、单声道、16 位、2 MB 上限、最短 1 秒）。
// 浏览器没有现成的 WAV 录音，所以自己从 Web Audio 取 PCM 再拼 WAV 头。
// ============================================================================
let voice = null;

function wavHeader(dataBytes, sampleRate) {
  const buf = new ArrayBuffer(44);
  const v = new DataView(buf);
  const put = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  put(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); put(8, 'WAVE');
  put(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);              // 单声道
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true); // 字节率
  v.setUint16(32, 2, true);              // 块对齐
  v.setUint16(34, 16, true);             // 16 位
  put(36, 'data'); v.setUint32(40, dataBytes, true);
  return new Uint8Array(buf);
}

async function startVoice() {
  if (!navigator.mediaDevices || !window.AudioContext) {
    add('err', '这个浏览器不支持录音（需要 https 或 localhost）');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio: {channelCount: 1}});
    const ctx = new AudioContext({sampleRate: 16000});
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = [];
    proc.onaudioprocess = (e) => { chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
    src.connect(proc);
    proc.connect(ctx.destination);
    voice = {stream, ctx, src, proc, chunks, startedAt: Date.now()};
    q('mic').textContent = '⏹';
    q('mic').style.color = '#ff6b6b';
    add('sys', '🎤 正在录音…再点一下发送（最多 64 秒）');
    voice.timer = setTimeout(() => stopVoice(), 64000);
  } catch (err) {
    add('err', '录不了音：' + err.message);
  }
}

async function stopVoice() {
  const v = voice;
  if (!v) return;
  voice = null;
  clearTimeout(v.timer);
  q('mic').textContent = '🎤';
  q('mic').style.color = '';
  v.stream.getTracks().forEach((t) => t.stop());
  try { v.proc.disconnect(); } catch (e) {}
  try { await v.ctx.close(); } catch (e) {}

  const seconds = (Date.now() - v.startedAt) / 1000;
  if (seconds < 1) { add('err', '太短了（至少 1 秒）'); return; }

  let total = 0;
  for (const c of v.chunks) total += c.length;
  const all = new Float32Array(total);
  let off = 0;
  for (const c of v.chunks) { all.set(c, off); off += c.length; }

  // 有些浏览器不认 sampleRate 请求，所以按真实采样率重采样到 16 kHz
  const srcRate = v.ctx.sampleRate || 16000;
  const ratio = srcRate / 16000;
  const outLen = Math.floor(all.length / ratio);
  const data = new Uint8Array(outLen * 2);
  for (let i = 0; i < outLen; i++) {
    let s = all[Math.floor(i * ratio)] || 0;
    s = s < -1 ? -1 : (s > 1 ? 1 : s);
    const v16 = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    data[i * 2] = v16 & 0xFF;
    data[i * 2 + 1] = (v16 >> 8) & 0xFF;
  }
  if (data.length > 2 * 1024 * 1024) { add('err', '超过 64 秒上限，没发'); return; }

  const header = wavHeader(data.length, 16000);
  const whole = new Uint8Array(header.length + data.length);
  whole.set(header, 0);
  whole.set(data, header.length);
  let bin = '';
  for (let i = 0; i < whole.length; i++) bin += String.fromCharCode(whole[i]);
  send('VOICE\t' + btoa(bin));
  add('sys', '🎤 语音已提交（' + Math.round(seconds) + ' 秒，' + whole.length + ' 字节）');
}

q('mic').addEventListener('click', () => { voice ? stopVoice() : startVoice(); });
