const list = document.getElementById('list');
const releaseInfo = document.getElementById('releaseInfo');

function sizeLabel(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '大小未标注';
  return bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + ' MB' :
    Math.ceil(bytes / 1024) + ' KB';
}

function itemCard(item) {
  const card = document.createElement('article');
  card.className = 'card';
  const heading = document.createElement('h2');
  heading.textContent = item.platform + ' · ' + item.arch;
  const meta = document.createElement('p');
  meta.className = 'meta';
  meta.textContent = [item.name, sizeLabel(item.size), item.date || '日期未标注'].join(' · ');
  const link = document.createElement('a');
  link.className = 'btn';
  link.href = '/dl/' + encodeURIComponent(item.name);
  link.textContent = '下载 ' + item.name;
  const sum = document.createElement('p');
  sum.className = 'sum';
  sum.append('SHA-256 ');
  const code = document.createElement('code');
  code.textContent = item.sha256;
  sum.append(code);
  card.append(heading, meta, link, sum);
  return card;
}

(async function () {
  try {
    const response = await fetch('/download/manifest.json', {cache:'no-store'});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const release = await response.json();
    releaseInfo.textContent = '版本：' + (release.version || '未标注') +
      ' · 修订：' + (release.revision || '未标注');
    const files = Array.isArray(release.files) ? release.files : [];
    const valid = files.filter(item => item && /^[A-Za-z0-9._-]+$/.test(item.name) &&
      /^[0-9a-f]{64}$/i.test(item.sha256) && !item.name.includes('..'));
    if (!valid.length) {
      list.textContent = '暂无可校验的发布文件。';
      return;
    }
    for (const item of valid) list.appendChild(itemCard(item));
  } catch (_) {
    list.textContent = '发布清单暂时不可用，请稍后重试。';
  }
})();
