// Identify background image-transfer notices without hiding user-initiated downloads.
(() => {
  const clean = (text) => String(text || '').replace(/\x1b\[[0-9;]*m/g, '');
  const failedId = (text) => {
    const match = /(?:附件下载失败|下载超时)[:：]\s*([A-Za-z0-9_-]+)/.exec(clean(text));
    return match ? match[1] : '';
  };
  const fetchingId = (text) => {
    const match = /正在从服务器取 ([A-Za-z0-9_-]+)/.exec(clean(text));
    return match ? match[1] : '';
  };
  window.DChatMediaStatus = {clean, failedId, fetchingId};
})();
