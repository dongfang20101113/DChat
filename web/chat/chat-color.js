// Inline ChatColor grammar. No HTML or user-defined CSS is evaluated.
window.DChatColor = (() => {
  const digits = '0123456789abcdef';
  const colors = ['#000000','#0000aa','#00aa00','#00aaaa','#aa0000','#aa00aa','#aa5500','#aaaaaa',
                  '#555555','#5555ff','#55ff55','#55ffff','#ff5555','#ff55ff','#ffff55','#ffffff'];
  const hex = /^#[a-fA-F0-9]{6}$/;
  const tag = /<gradient:((?:#[\da-fA-F]{6}:){1,7}#[\da-fA-F]{6})>([^<\r\n]+)<\/gradient>/y;
  const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;

  function blend(stops, t) {
    const position = t * (stops.length - 1);
    const left = Math.floor(position);
    const right = Math.min(left + 1, stops.length - 1);
    return '#' + [1,3,5].map(i => {
      const a = parseInt(stops[left].slice(i,i+2),16);
      const b = parseInt(stops[right].slice(i,i+2),16);
      return Math.round(a + (b-a) * (position-left)).toString(16).padStart(2,'0');
    }).join('');
  }

  function split(text, budget = 64) {
    const out = [];
    let color = '', pending = '';
    function flush() {
      if (pending) out.push({text:pending,color});
      pending = '';
    }
    for (let i = 0; i < text.length;) {
      if (text[i] === '<') {
        tag.lastIndex = i;
        const match = tag.exec(text);
        if (match) {
          i = tag.lastIndex;
          const body = match[2];
          if (budget <= 0) { pending += body; continue; }
          flush();
          const stops = match[1].split(':');
          const chars = graphemes ? Array.from(graphemes.segment(body), g => g.segment) : Array.from(body);
          const size = chars.length;
          const steps = Math.min(size, budget, 64);
          for (let j = 0; j < steps; j++) {
            const part = chars.slice(Math.floor(j*size/steps), Math.floor((j+1)*size/steps)).join('');
            out.push({text:part,color:blend(stops,j/Math.max(1,steps-1))});
          }
          budget -= steps;
          continue;
        }
      }
      if (text[i] === '&' && i+1 < text.length) {
        const next = text[i+1];
        if (next === '&') { pending += '&'; i += 2; continue; }
        const value = next === '#' ? text.slice(i+1,i+8) : colors[digits.indexOf(next.toLowerCase())];
        if (value && hex.test(value)) {
          if (budget > 0) { flush(); color = value.toLowerCase(); budget--; }
          i += next === '#' ? 8 : 2;
          continue;
        }
      }
      pending += text[i++];
    }
    flush();
    return out;
  }

  // Match only whole local commands. They never travel as chat or administration messages.
  function command(raw) {
    const m = /^\/(?:chatcolor|charcolor|chatcolour)(?:[ \t]+(\S+)(?:[ \t]+([^\r\n]*))?)?$/i.exec(raw);
    if (!m) return null;
    const action = (m[1] || 'help').toLowerCase();
    const words = (m[2] || '').trimStart();
    if (action === 'gradient') {
      const args = /^((?:#[0-9a-f]{6}[ \t]+){1,7}#[0-9a-f]{6})(?:[ \t]+(.*))?$/i.exec(words);
      if (args) return {action,stops:args[1].toLowerCase().split(/\s+/),text:args[2] || ''};
      if (!words.startsWith('#')) return {action,text:words};
    }
    if (!words && ['help','choose','on','off','0','1'].includes(action)) return {action};
    return {action:'invalid'};
  }
  return {split, command, colors, digits, hex, blend};
})();
