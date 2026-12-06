// One pending browser message at a time. A server echo confirms delivery;
// a timeout leaves the draft intact because the result may be uncertain.
(() => {
  function create(onChange, schedule = setTimeout, cancel = clearTimeout) {
    let pending = null;
    let timer = null;
    let sequence = 0;
    const finish = (id, state, reason = '') => {
      if (!pending || pending.id !== id) return null;
      const finished = pending;
      pending = null;
      cancel(timer);
      timer = null;
      onChange(state, finished, reason);
      return finished;
    };
    return {
      begin(room, mode, raw) {
        if (pending) return null;
        const id = Date.now().toString(36) + (++sequence).toString(36);
        pending = {id, room, mode, raw};
        timer = schedule(() => finish(id, 'failed', '发送结果未确认，请检查聊天记录后重试'), 15000);
        onChange('sending', pending);
        return pending;
      },
      ack(id) { return finish(id, 'sent'); },
      fail(id, reason) { return finish(id, 'failed', reason); },
      disconnect() { return pending && finish(pending.id, 'failed', '连接中断，发送结果未确认，请检查聊天记录后重试'); },
      current() { return pending; }
    };
  }
  window.DChatSendState = {create};
})();
