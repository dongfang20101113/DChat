/* Runs in <head> before paint. Never stores credentials. */
(function () {
  function read(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  function luminance(rgb) {
    var c = rgb.map(function(v) { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); });
    return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
  }
  function contrast(a,b) { var x=luminance(a), y=luminance(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); }
  function hex(rgb) { return '#' + rgb.map(function(v){ return Math.round(v).toString(16).padStart(2,'0'); }).join(''); }
  function setAccent(color, save) {
    if (!/^#[0-9a-f]{6}$/i.test(color || '')) return null;
    var rgb = [1,3,5].map(function(i){ return parseInt(color.slice(i,i+2),16); });
    var light = document.documentElement.dataset.theme === 'light';
    var surface = light ? [255,255,255] : [17,21,29];
    var target = light ? 0 : 255;
    for (var step=0; step<11 && contrast(rgb,surface)<3; step++) {
      rgb = rgb.map(function(v){ return Math.round(v * .85 + target * .15); });
    }
    var adjusted = hex(rgb);
    document.documentElement.style.setProperty('--accent', adjusted);
    document.documentElement.style.setProperty('--accent-text',
      contrast(rgb,[0,0,0]) >= 4.5 ? '#000' : '#fff');
    if (save) { try { localStorage.setItem('dchat_accent', adjusted); } catch (_) {} }
    return adjusted;
  }
  function apply() {
    var mode = read('dchat_theme');
    if (mode !== 'light' && mode !== 'system') mode = 'dark';
    var light = mode === 'light' || (mode === 'system' && matchMedia('(prefers-color-scheme:light)').matches);
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    document.documentElement.style.removeProperty('--accent');
    document.documentElement.style.removeProperty('--accent-text');
    setAccent(read('dchat_accent'), false);
    window.dispatchEvent(new CustomEvent('dchat-theme-applied', {detail:{mode:mode}}));
  }
  window.DChatTheme = {apply:apply, setAccent:setAccent};
  apply();
  document.addEventListener('DOMContentLoaded', function () {
    var selectors = document.querySelectorAll('[data-dchat-theme-select]');
    if (!selectors.length) return;
    function sync() {
      var mode = read('dchat_theme');
      if (mode !== 'light' && mode !== 'system') mode = 'dark';
      selectors.forEach(function (select) { select.value = mode; });
    }
    selectors.forEach(function (select) {
      select.addEventListener('change', function () {
        try { localStorage.setItem('dchat_theme', select.value); } catch (_) {}
        apply();
        sync();
      });
    });
    window.addEventListener('dchat-theme-applied', sync);
    sync();
  });
  window.addEventListener('storage', function(event) {
    if (event.key === 'dchat_theme' || event.key === 'dchat_accent') apply();
  });
  var query = matchMedia('(prefers-color-scheme:light)');
  if (query.addEventListener) query.addEventListener('change', apply);
})();
