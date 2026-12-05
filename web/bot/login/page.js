(function () {
  var go = document.getElementById('go');
  var msg = document.getElementById('msg');

  // 登录接口**必须用绝对路径**：这一页既可能是 /bot/，也可能是 /room/<群>/bot，
  // 相对写法在后者会解析成 /room/<群>/api/login（网关那边是 404 纯文本，
  // 前端 r.json() 直接抛 SyntaxError —— 就是那个 "Unexpected token 'o'"）。
  var LOGIN_URL = '/bot/api/login';

  function submit(nick, password, silent) {
    go.disabled = true;
    if (!silent) msg.textContent = '正在登录…';
    return fetch(LOGIN_URL, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Dchat-Bot': '1'},
      body: JSON.stringify({nick: nick, password: password})
    }).then(function (r) {
      // 网关出错时可能回纯文本（404/502），先按文本读再尝试解析，
      // 免得一个非 JSON 响应就把整页报成"连不上"。
      return r.text().then(function (body) {
        var data = null;
        try { data = JSON.parse(body); } catch (e) { data = null; }
        if (data === null) {
          throw new Error('服务器返回了非 JSON（HTTP ' + r.status + '）');
        }
        return data;
      });
    });
  }

  function afterLogin(data) {
    // 统一进总览页：总览里有"每个群的入口"，从那儿再点进单群。
    // 之前"只管理一个群就直接跳单群页"会让人找不到总览（用户实测就困在单群页里）。
    location.href = '/bot/';
  }

  document.getElementById('f').addEventListener('submit', function (e) {
    e.preventDefault();
    msg.textContent = '';
    submit(document.getElementById('nick').value.trim(), document.getElementById('pass').value, false)
      .then(function (data) {
        if (data.ok) { afterLogin(data); return; }
        msg.textContent = data.error || '登录失败';
        go.disabled = false;
      })
      .catch(function (err) {
        msg.textContent = '登录失败：' + err.message;
        go.disabled = false;
      });
  });

  // 只预填非敏感昵称，密码始终由用户输入。
  try {
    var last = JSON.parse(localStorage.getItem('dchat_last') || 'null');
    if (last && typeof last.user === 'string') document.getElementById('nick').value = last.user;
  } catch (e) { /* 隐私模式没有 localStorage，忽略 */ }
})();
