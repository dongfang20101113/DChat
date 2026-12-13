// The bot has its own HttpOnly session. Never pass the chat password or ticket.
window.DChatRoomBot = (() => {
  const get = id => document.getElementById(id);
  const mount = get('rcBotMount');
  const shadow = mount.attachShadow({mode:'open'});
  const auth = get('rcBotAuth');
  const password = get('rcBotPass');
  const nick = get('rcBotNick');
  const retry = get('rcBotRetry');
  const exit = get('rcBotExit');
  let room = '', controller, dirty;

  function gate(message, login = false, swap = false) {
    mount.hidden = true;
    shadow.replaceChildren();
    dirty = null;
    get('rcBotGate').hidden = false;
    get('rcBotStatus').textContent = message;
    auth.hidden = !login;
    exit.hidden = !swap;
    password.value = '';
  }
  function reset() {
    controller?.abort();
    room = '';
    gate('');
    nick.value = '';
  }
  function login() {
    const secure = window.isSecureContext;
    gate(secure ? '机器人使用独立登录。请用服务器管理员、群主或群管理员账号验证。' :
      '请通过 HTTPS 打开房间中心后再验证。',secure);
    nick.value = window.__MINE__ || '';
  }
  async function request(path, data) {
    const response = await fetch('/bot/api/' + path, {
      signal:controller.signal, cache:'no-store', redirect:'error',
      method:data ? 'POST' : 'GET',
      headers:{'X-Dchat-Bot':'1', ...(data ? {'Content-Type':'application/json'} : {})},
      body:data ? JSON.stringify(data) : undefined
    });
    if (response.status === 401) return null;
    if (!response.headers.get('content-type')?.includes('application/json'))
      throw new Error('机器人暂时不可用，请稍后重试。');
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || '操作失败，请重试。');
    return result;
  }
  async function show(page = 'manage') {
    if (!room || (dirty?.() && !confirm('放弃未保存的机器人设置？'))) return;
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    gate('正在检查管理权限…');
    retry.hidden = true;
    try {
      const state = await request('state?room=' + encodeURIComponent(room));
      if (signal.aborted) return;
      if (!state) { login(); return; }
      if (!state.canManageAll && !state.opRooms?.includes(room)) {
        gate('当前账号没有此房间的机器人管理权限。',false,true);
        return;
      }
      const template = get('rcBotTemplate').content.cloneNode(true);
      const shell = template.querySelector('.bot-shell');
      shell.classList.toggle('room-manage',page === 'manage');
      shell.classList.toggle('room-admin',!!state.canManageAll);
      shadow.replaceChildren(template);
      const switchTo = (id, next) => shadow.getElementById(id).onclick = event => {
        event.preventDefault();
        show(next);
      };
      switchTo('toApiKey','apikey');
      switchTo('backAll','manage');
      dirty = window.DChatMountBot(shadow,room,page,{
        state,signal,expired:() => { if (!signal.aborted) login(); }
      });
      shadow.getElementById('logout').textContent = '退出机器人管理';
      get('rcBotGate').hidden = true;
      mount.hidden = false;
    } catch (error) {
      if (!signal.aborted) gate(error.message || '机器人暂时不可用，请稍后重试。');
    } finally {
      if (!signal.aborted) retry.hidden = !mount.hidden;
    }
  }
  auth.addEventListener('submit', async event => {
    event.preventDefault();
    if (!room || !window.isSecureContext || !nick.value.trim() || !password.value) return;
    const button = auth.querySelector('button');
    const signal = controller.signal;
    button.disabled = true;
    retry.hidden = true;
    get('rcBotStatus').textContent = '正在验证…';
    try {
      const result = await request('login',{nick:nick.value.trim(),password:password.value});
      if (!signal.aborted && result) await show();
    } catch (error) {
      if (!signal.aborted) get('rcBotStatus').textContent = error.message;
    } finally {
      password.value = '';
      button.disabled = false;
      if (!signal.aborted) retry.hidden = false;
    }
  });
  retry.onclick = () => show();
  exit.onclick = async () => {
    const signal = controller.signal;
    try {
      await request('logout',{});
      if (!signal.aborted) login();
    } catch (error) {
      if (!signal.aborted) gate(error.message,false,true);
    }
  };
  return {
    reset,
    open(id,name,kind) {
      reset();
      get('rcBotRoom').textContent = name;
      if (kind === 'dm') {
        gate('私聊没有群机器人设置。请选择大厅或群组。');
        retry.hidden = true;
        return;
      }
      room = id;
      show();
    },
    async signOut() {
      reset();
      try {
        await fetch('/bot/api/logout',{method:'POST',headers:{'X-Dchat-Bot':'1','Content-Type':'application/json'},
          body:'{}',keepalive:true,signal:AbortSignal.timeout(3000)});
      } catch { /* The chat session is already closed. */ }
    }
  };
})();
