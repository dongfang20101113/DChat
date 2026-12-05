(function () {
  var config = document.getElementById('botConfig');
  window.__ROOM__ = config ? config.dataset.room : '';
  window.__PAGE__ = config ? config.dataset.page : '';
  if (config) {
    document.documentElement.classList.add('room-mode');
    if (window.__PAGE__ === 'manage') document.documentElement.classList.add('room-manage');
    if (config.dataset.admin === 'true') document.documentElement.classList.add('room-admin');
  }
  var state = null, dirty = false;
  var el = function (id) { return document.getElementById(id); };
  function api(path, body) {
    // 单群页挂在 /room/<群>/bot 上（经网关转发），相对路径会解析成 /room/<群>/api/...，
    // 所以这种情况下一律走 /bot/ 前缀 —— 网关认得它。
    var base = window.__ROOM__ ? '/bot/' : '';
    var opt = { method: body ? 'POST' : 'GET', headers: { 'X-Dchat-Bot': '1' } };
    if (body) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    return fetch(base + path, opt).then(function (r) { return r.json(); });
  }
  function setMsg(text, cls) {    var m = el('msg'); m.textContent = text || ''; m.className = cls || '';
  }
  function markDirty() {
    dirty = true; el('save').disabled = false; el('reload').disabled = false;
    if (!el('msg').textContent) setMsg('有未保存的修改');
  }
  function tags(host, items, onRemove) {
    host.innerHTML = '';
    if (!items.length) {
      var none = document.createElement('span');
      none.className = 'muted'; none.textContent = '（空）'; host.appendChild(none); return;
    }
    items.forEach(function (item) {
      var t = document.createElement('span'); t.className = 'tag';
      t.appendChild(document.createTextNode(item));
      var x = document.createElement('b'); x.textContent = '×'; x.title = '移除';
      x.onclick = function () { onRemove(item); };
      t.appendChild(x); host.appendChild(t);
    });
  }
  function render() {
    el('st').textContent = state.online ? '在线' : '离线';
    el('st').className = 'badge ' + (state.online ? 'on' : 'off');
    el('addr').textContent = state.nick + ' @ ' + state.server;

    // 单群的两页（/room/<群>/bot/manage 与 …/api-key）。
    // 没有独立的"总览页"了：全局设置只在 manage 页、且只有能管所有群的人看得到。
    if (window.__ROOM__) {
      var isApiKeyPage = window.__PAGE__ === 'apikey';
      var canAll = !!state.canManageAll;
      // 默认 API Key 和"每个群一行"的多行输入都不在这两页出现：
      // 单群的 key 走 api-key 页那个单独的输入框。
      ['rowApiKey', 'rowRoomKey'].forEach(function (id) {
        var node = document.getElementById(id);
        if (node) node.style.display = 'none';
      });
      // api-key 页只要 key；manage 页把「用哪个大脑 / 接口地址 / 模型」留给
      // 能管所有群的人（整张卡片本身已经被 CSS 按 room-admin 藏好了）。
      if (isApiKeyPage) {
        ['rowBrainType', 'rowApiUrl', 'rowApiModel'].forEach(function (id) {
          var node = document.getElementById(id);
          if (node) node.style.display = 'none';
        });
      }
      var single = document.getElementById('rowSingleRoomKey');
      var nav = document.getElementById('cardRoomNav');
      var h2 = document.querySelector('#cardBrain h2');
      if (isApiKeyPage) {
        // api-key 页：只有"本群的 key"一个输入框（群由地址决定，不让手写群名）
        ['cardRooms', 'cardReply', 'cardTrigger', 'cardLocal', 'cardTyping', 'cardRoomManage']
          .forEach(function (id) {
            var node = document.getElementById(id);
            if (node) node.style.display = 'none';
          });
        if (single) single.style.display = 'flex';
        if (nav) nav.style.display = 'none';
        var singleLabel = document.getElementById('singleRoomKeyLabel');
        if (singleLabel) {
          singleLabel.innerHTML = '本群 API Key（只写：留空=不改，填 <code>-</code> 清空）';
        }
        if (h2) h2.textContent = 'API Key';
      } else {
        // manage 页：入口卡片永远有；全局设置只有管理员看得到（CSS 已经按
        // room-admin 类名先藏好了，这里只补 JS 侧的收尾）。
        if (single) single.style.display = 'none';
        if (nav) nav.style.display = 'block';
        var link = document.getElementById('toApiKey');
        if (link) link.href = '/room/' + encodeURIComponent(window.__ROOM__) + '/bot/api-key';
        if (!canAll) {
          ['cardRooms', 'cardReply', 'cardTrigger', 'cardLocal', 'cardTyping', 'cardBrain']
            .forEach(function (id) {
              var node = document.getElementById(id);
              if (node) node.style.display = 'none';
            });
          var sv = document.getElementById('save');
          if (sv) sv.style.display = 'none';
          var rl = document.getElementById('reload');
          if (rl) rl.style.display = 'none';
        } else {
          var brainCard = document.getElementById('cardBrain');
          if (brainCard) brainCard.style.display = '';
        }
      }
      // 头部返回链接：api-key 页返回本群 manage；manage 页没有上一层了（总览页已删）
      var back = document.getElementById('backAll');
      if (back) {
        if (isApiKeyPage) {
          back.href = '/room/' + encodeURIComponent(window.__ROOM__) + '/bot/manage';
          back.textContent = '← 群管理';
          back.style.display = 'inline';
        } else {
          back.style.display = 'none';
        }
      }
    } else if (!state.canManageAll) {
      // 只管理某些群的人打开总览：全局设置他也改不了，藏掉，只留"群管理"和日志
      ['cardRooms', 'cardReply', 'cardTrigger', 'cardLocal', 'cardTyping', 'cardBrain']
        .forEach(function (id) {
          var node = document.getElementById(id);
          if (node) node.style.display = 'none';
        });
      var saveBtn = document.getElementById('save');
      if (saveBtn) saveBtn.style.display = 'none';
      var reloadBtn = document.getElementById('reload');
      if (reloadBtn) reloadBtn.style.display = 'none';
    }

    // 群管理入口：管理员看到所有群，群主/群管理员只看到自己那几个
    var linksHost = document.getElementById('roomLinks');
    if (linksHost) {
      linksHost.innerHTML = '';
      var canAll = !!state.canManageAll;
      var mine = state.opRooms || [];
      var list = (state.known || []).filter(function (room) {
        if (canAll) return true;
        for (var i = 0; i < mine.length; i++) {
          if (mine[i].toLowerCase() === String(room.id).toLowerCase()) return true;
        }
        return false;
      });
      if (!list.length) {
        var none = document.createElement('span');
        none.className = 'muted'; none.textContent = '（没有你能管理的群）';
        linksHost.appendChild(none);
      } else {
        list.forEach(function (room) {
          var a = document.createElement('a');
          a.className = 'tag';
          a.style.textDecoration = 'none';
          a.href = '/room/' + encodeURIComponent(room.id) + '/bot/manage';
          a.textContent = (room.name || room.id) + ' ›';
          linksHost.appendChild(a);
        });
      }
    }

    var rooms = el('rooms'); rooms.innerHTML = '';
    state.known.forEach(function (room) {
      var row = document.createElement('div'); row.className = 'row';
      var name = document.createElement('span'); name.className = 'name';
      name.textContent = room.name || room.id;
      var id = document.createElement('span'); id.className = 'id'; id.textContent = room.kind === 'hall' ? '大厅' : room.id;
      var sw = document.createElement('button');
      sw.type = 'button';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-label', '接入 ' + (room.name || room.id));
      sw.className = 'switch' + (state.rooms.indexOf(room.id) >= 0 ? ' on' : '');
      sw.setAttribute('aria-checked', state.rooms.indexOf(room.id) >= 0 ? 'true' : 'false');
      sw.title = '点击切换是否接入';
      sw.onclick = function () {
        var at = state.rooms.indexOf(room.id);
        if (at >= 0) state.rooms.splice(at, 1); else state.rooms.push(room.id);
        sw.classList.toggle('on');
        sw.setAttribute('aria-checked', sw.classList.contains('on') ? 'true' : 'false');
        markDirty();
      };
      row.appendChild(name); row.appendChild(id); row.appendChild(sw);
      rooms.appendChild(row);
    });
    if (!state.known.length) rooms.innerHTML = '<p class="muted">还没加入任何群。下面按群 ID 加入，或先搜索。</p>';

    document.querySelectorAll('#mode button').forEach(function (b) {
      b.classList.toggle('act', b.dataset.m === state.replyMode);
    });
    tags(el('list'), state.replyList, function (nick) {
      state.replyList = state.replyList.filter(function (x) { return x !== nick; });
      render(); markDirty();
    });
    tags(el('aliases'), state.aliases, function (a) {
      state.aliases = state.aliases.filter(function (x) { return x !== a; });
      render(); markDirty();
    });
    el('mentionOnly').className = 'switch' + (state.mentionOnly ? ' on' : '');
    el('mentionOnly').setAttribute('aria-checked', state.mentionOnly ? 'true' : 'false');
    el('brainMode').className = 'switch' + (state.brainMode === 'local' ? ' on' : '');
    el('brainMode').setAttribute('aria-checked', state.brainMode === 'local' ? 'true' : 'false');
    el('workDir').value = state.workDir || '';
    el('fileMaxMb').value = state.fileMaxMb;
    el('fileRoots').value = (state.fileRoots || []).join(';');
    el('patchHint').textContent = state.patch
      ? '当前生效的 DSH 补丁：' + state.patch
      : '没有生效的补丁：headless 下没人能点"允许"，需要补丁才能让工具真的执行。';
    el('brainType').value = state.brainType || 'dsh';
    el('apiUrl').value = state.apiUrl || '';
    // 模型用下拉：常见两个直接选，"其它"才出现输入框。
    // 群页上这是**本群**的模型，所以多一个"跟随默认"选项（值空 = 不单独指定）。
    var knownModels = ['deepseek-flash', 'deepseek-v4-pro'];
    var model;
    if (window.__ROOM__) {
      var sel = el('apiModel');
      var inherit = document.getElementById('modelInherit');
      if (!inherit) {
        inherit = document.createElement('option');
        inherit.id = 'modelInherit';
        inherit.value = '';
        sel.insertBefore(inherit, sel.firstChild);
      }
      inherit.textContent = '跟随默认（' + (state.apiModel || 'deepseek-flash') + '）';
      model = state.roomModel || '';
      if (model === '') {
        el('apiModel').value = '';
        el('apiModelCustom').style.display = 'none';
        el('apiModelCustom').value = '';
      } else if (knownModels.indexOf(model) >= 0) {
        el('apiModel').value = model;
        el('apiModelCustom').style.display = 'none';
        el('apiModelCustom').value = '';
      } else {
        el('apiModel').value = '__custom__';
        el('apiModelCustom').style.display = 'block';
        el('apiModelCustom').value = model;
      }
    } else if (knownModels.indexOf(model = state.apiModel || 'deepseek-flash') >= 0) {
      el('apiModel').value = model;
      el('apiModelCustom').style.display = 'none';
      el('apiModelCustom').value = '';
    } else {
      el('apiModel').value = '__custom__';
      el('apiModelCustom').style.display = 'block';
      el('apiModelCustom').value = model;
    }
    // API Key 是**只写**的：页面永远拿不到 key 的任何片段，只能设置/替换/清空。
    // 想看 key 只有一条路 —— 上服务器看 /etc/dchat-bot/bot.conf（权限 600）。
    el('apiKey').value = '';
    el('apiKey').placeholder = state.apiKeySet
      ? '已设置（不可查看；留空=不改，填 - 清空）'
      : '还没设置，粘贴 sk-… 后保存';
    var roomKeyRooms = (state.apiRoomKeys || []).map(function (item) { return item.room; });
    el('apiRoomKeyText').value = '';
    if (window.__ROOM__) {
      // 单群页：这个文本框只管当前这一个群，别群的 key 在这里改不了
      el('apiRoomKeyText').placeholder = 'sk-xxxxxxxx（只填这个群的 key，不写群名）';
      el('apiKeyHint').textContent =
        '群主/群管理员能改本群的 Key；其余设置（白名单、分条、工作目录…）归管理员。' +
        (roomKeyRooms.indexOf(window.__ROOM__) >= 0 ? ' 本群已经单独配了 key（要换就重填，写 - 清空）。' : '');
    } else {
      el('apiRoomKeyText').placeholder = 'test = sk-xxxxxxxx（一行一个，只写不回显）';
      el('apiKeyHint').textContent = (state.brainType === 'api'
        ? '当前用 API 直连；工具（读写文件、跑命令、发文件）由机器人自己执行，范围就是上面的「工作目录」。'
        : '当前用本机 DSH；要跑在服务器上就切到 API 直连。') +
        (roomKeyRooms.length ? ' 已单独配了 key 的群：' + roomKeyRooms.join('、') + '（要改就重新写一行，写 - 清空）' : '');
      el('apiKeyHint').textContent += ' Key 只保存在服务器上的配置文件里（权限 600），界面不回显。';
    }
    el('maxChars').value = state.typing.maxChars;
    el('minChars').value = state.typing.minChars;
    el('minGap').value = state.typing.minGapMs;
    el('perChar').value = state.typing.perCharMs;
    el('maxGap').value = state.typing.maxGapMs;
    el('ack').value = state.ackText;
    el('log').textContent = (state.log && state.log.length) ? state.log.join('\n') : '（还没有日志）';
  }
  function load(keepMsg) {
    return api('api/state' + roomQuery()).then(function (data) {
      if (!data.ok) { setMsg(data.error || '读取失败', 'bad'); return; }
      state = data;
      dirty = false; el('save').disabled = true; el('reload').disabled = true;
      if (!keepMsg) setMsg('');
      render();
    }).catch(function (e) { setMsg('连不上机器人：' + e, 'bad'); });
  }
  el('refresh').onclick = function () { load(); };
  el('logout').onclick = function () {
    setMsg('正在退出…');
    api('api/logout', {}).then(function (result) {
      if (!result.ok) { setMsg(result.error || '退出失败', 'bad'); return; }
      location.href = '/bot/login';
    }).catch(function () { setMsg('退出失败，请重试', 'bad'); });
  };
  el('reload').onclick = function () { load(); };
  // 任何输入框 / 下拉框 / 开关一动就点亮"保存"。
  // 之前只有少数几个控件手写了 markDirty，**文本输入框一个都没绑** ——
  // 改了字按钮还是灰的，用户只会觉得"保存按钮坏了"（实测就卡在这）。
  document.querySelectorAll('input, textarea, select').forEach(function (node) {
    node.addEventListener('input', markDirty);
    node.addEventListener('change', markDirty);
  });
  document.querySelectorAll('#mode button').forEach(function (b) {
    b.onclick = function () { state.replyMode = b.dataset.m; render(); markDirty(); };
  });
  el('mentionOnly').onclick = function () {
    state.mentionOnly = !state.mentionOnly;
    el('mentionOnly').className = 'switch' + (state.mentionOnly ? ' on' : '');
    el('mentionOnly').setAttribute('aria-checked', state.mentionOnly ? 'true' : 'false');
    markDirty();
  };
  el('brainMode').onclick = function () {
    state.brainMode = (state.brainMode === 'local') ? 'chat' : 'local';
    el('brainMode').className = 'switch' + (state.brainMode === 'local' ? ' on' : '');
    el('brainMode').setAttribute('aria-checked', state.brainMode === 'local' ? 'true' : 'false');
    markDirty();
  };
  /** 群页的接口要带上 room，后端据此取/存这个群自己的设置。 */
  function roomQuery() {
    return window.__ROOM__ ? ('?room=' + encodeURIComponent(window.__ROOM__)) : '';
  }
  function collect() {
    var body = {
      rooms: state.rooms,
      mentionOnly: state.mentionOnly,
      aliases: state.aliases,
      ackText: el('ack').value,
      brainMode: state.brainMode,
      brainType: el('brainType').value,
      apiUrl: el('apiUrl').value.trim(),
      apiModel: (el('apiModel').value === '__custom__'
                 ? el('apiModelCustom').value.trim()
                 : el('apiModel').value.trim()),
      apiKey: el('apiKey').value.trim(),
      // 单群页：key 单独一个框，群名用地址里的那个，不让手写房间 ID
      apiRoomKeyText: window.__ROOM__
        ? (function () {
            var v = el('singleRoomKey').value.trim();
            if (!v) return '';                       // 留空 = 不改
            return window.__ROOM__ + ' = ' + v;      // 后端会再校验一次群名
          })()
        : el('apiRoomKeyText').value,
      // 单群页：告诉后端"这一页只管这个群"，后端据此只放行这个群的改动
      room: window.__ROOM__ || '',
      workDir: el('workDir').value,
      fileMaxMb: parseInt(el('fileMaxMb').value, 10),
      fileRoots: el('fileRoots').value.split(';').map(function (s) { return s.trim(); })
                   .filter(function (s) { return s.length > 0; }),
      maxChars: parseInt(el('maxChars').value, 10),
      minChars: parseInt(el('minChars').value, 10),
      minGapMs: parseInt(el('minGap').value, 10),
      perCharMs: parseInt(el('perChar').value, 10),
      maxGapMs: parseInt(el('maxGap').value, 10)
    };
    if (window.__ROOM__) {
      // 群页：名单是**这个群自己的**，用 roomReply* 提交，别动全局那份
      body.roomReplyMode = state.replyMode;
      body.roomReplyList = state.replyList;
      // 模型也一样：本群的选择走 roomModel（空串 = 跟随默认），别改全局默认模型
      body.roomModel = body.apiModel;
      delete body.apiModel;
    } else {
      body.replyMode = state.replyMode;
      body.replyList = state.replyList;
    }
    return body;
  }
  el('apiModel').onchange = function () {
    var custom = el('apiModel').value === '__custom__';
    el('apiModelCustom').style.display = custom ? 'block' : 'none';
    if (custom) el('apiModelCustom').focus();
    markDirty();
  };
  el('save').onclick = function () {
    el('save').disabled = true;
    setMsg('保存中…');
    api('api/config', collect()).then(function (data) {
      if (!data.ok) { setMsg('保存失败：' + data.error, 'bad'); el('save').disabled = false; return; }
      state = data.state;
      dirty = false; el('reload').disabled = true;
      render();
      setMsg('已保存，立刻生效', 'ok');
      setTimeout(function () { if (!dirty) setMsg(''); }, 2500);
    }).catch(function (e) { setMsg('保存失败：' + e, 'bad'); el('save').disabled = false; });
  };
  el('btnAddWho').onclick = function () {
    var v = el('addWho').value.trim(); if (!v) return;
    if (state.replyList.indexOf(v) < 0) state.replyList.push(v);
    el('addWho').value = ''; render(); markDirty();
  };
  el('btnAddAlias').onclick = function () {
    var v = el('addAlias').value.trim(); if (!v) return;
    v = v.replace(/^@/, '');
    if (state.aliases.indexOf(v) < 0) state.aliases.push(v);
    el('addAlias').value = ''; render(); markDirty();
  };
  el('btnSearch').onclick = function () {
    var q = el('searchQ').value.trim(); if (!q) return;
    setMsg('搜索中…');
    api('api/search', { q: q }).then(function (data) {
      setMsg('');
      var hits = el('hits'); hits.innerHTML = '';
      if (!data.ok) { setMsg('搜索失败：' + data.error, 'bad'); return; }
      if (!data.hits.length) { hits.innerHTML = '<span class="muted">（没搜到）</span>'; return; }
      data.hits.forEach(function (hit) {
        var b = document.createElement('button');
        b.textContent = hit.name + '（' + hit.members + ' 人）· 加入并接入';
        b.onclick = function () { joinRoom(hit.id, b); };
        hits.appendChild(b);
      });
    });
  };
  function joinRoom(id, btn) {
    if (btn) btn.disabled = true;
    setMsg('正在加入 ' + id + '…');
    api('api/join', { room: id }).then(function (data) {
      if (!data.ok) { setMsg('加入失败：' + data.error, 'bad'); if (btn) btn.disabled = false; return; }
      setMsg(data.note || '已加入并接入', 'ok');
      return load(true);
    });
  }
  el('btnAddRoom').onclick = function () {
    var v = el('addRoom').value.trim(); if (!v) return;
    joinRoom(v.toLowerCase(), el('btnAddRoom'));
    el('addRoom').value = '';
  };
  load();
})();
