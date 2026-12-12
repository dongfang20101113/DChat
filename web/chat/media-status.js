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
  const transferNotice = (text) => /^(?:已放入附件|正在上传 |文件已上传|🎤 语音已发出|正在从服务器取 |开始接收 |接收 .+ \d+%|✅ 已保存|下载完成)/.test(clean(text));
  const uploadFailure = (text) => /(?:上传失败|上传内容解码失败|网关写不了临时文件|文件超过网页版上传上限|网页版单文件上限|文件太大|附件上传失败)/.test(clean(text));
  const retryableUploadFailure = (text) => uploadFailure(text) &&
    !/(?:上限|太大|超过|格式|不允许)/.test(clean(text));
  window.DChatMediaStatus = {clean, failedId, fetchingId, transferNotice,
    uploadFailure, retryableUploadFailure};
})();
