// Render a still field at display resolution. Only its transform moves between resizes.
(() => {
  const canvas = document.getElementById('sky');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  function paint() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const light = document.documentElement.dataset.theme === 'light';
    const ratio = Math.min(devicePixelRatio || 1, 2, 2900 / w);
    canvas.width = Math.ceil(w * ratio);
    canvas.height = Math.ceil(h * ratio);
    ctx.scale(ratio, ratio);
    let seed = 3248;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    function dot(x, y, r, color, opacity) {
      ctx.globalAlpha = opacity;
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    const dust = light ? '#4e549c' : '#cbd7ff';
    for (let n = 0; n < Math.min(1250, w * .85); n++) {
      const x = w * rand(), y = h * rand();
      const fade = Math.min(1, y / 120, (h-y) / 160, .25 + Math.abs(x / w - .5) * 2);
      dot(x,y,.25 + rand() ** 4 * .95, dust, fade * (.1 + rand() * .55) * (light ? .65 : 1));
    }
    const compact = w < 700;
    const height = compact ? 165 : Math.min(340, h * .355);
    const span = w * (compact ? .44 : .565);
    for (const side of [0,1]) {
      ctx.save();
      if (side) {ctx.translate(w,0); ctx.scale(-1,1);}
      const hue = side ? 253 : 225;
      const intensity = (light ? .66 : 1) * (compact ? .68 : 1);
      const base = h * (compact ? .57 : .614);
      const yAt = (u, v) => {
        const edge = 1 - u;
        const swell = Math.sin((u * 2.6 + v * .49 + (side ? .17 : -.09)) * Math.PI);
        const fold = Math.cos((u * 4.8 - v * .77 + (side ? .42 : .15)) * Math.PI);
        return base + height * (edge * (-.15 - .5 * swell + .16 * fold + (v - .48) * .63)
          + .08 * Math.sin(u * 7 + v * 3.8 + side * 2));
      };
      for (let i = 0; i < 8; i++) {
        const u = i / 10;
        const x = span * u, y = yAt(u,.45), radius = height * .57;
        const g = ctx.createRadialGradient(x,y,0,x,y,radius);
        g.addColorStop(0,'hsla(' + hue + ',95%,65%,.48)');
        g.addColorStop(1,'hsla(' + hue + ',90%,55%,0)');
        ctx.globalAlpha = .32 * (1 - u) * intensity;
        ctx.fillStyle = g; ctx.fillRect(x-radius,y-radius,radius*2,radius*2);
      }
      ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
      const lines = compact ? 64 : 108;
      for (let i = 0; i < lines; i++) {
        const v = i / lines;
        const color = 'hsl(' + (hue + 12 * v) + ',90%,' + (light ? 53 : 71 + 14*v) + '%)';
        const gradient = ctx.createLinearGradient(0,0,span,0);
        gradient.addColorStop(0,color); gradient.addColorStop(.28,color);
        gradient.addColorStop(1,'transparent');
        ctx.strokeStyle = gradient;
        ctx.lineWidth = i % 13 ? .65 : 1.05;
        ctx.globalAlpha = intensity * (.06 + .19 * Math.sin(v * Math.PI) ** 2 + (i % 13 ? 0 : .19));
        ctx.beginPath();
        for (let x = 0; x <= span; x += 3) ctx.lineTo(x, yAt(x / span, v));
        ctx.stroke();
      }
      for (let i = 0; i < (compact ? 2000 : 6500); i++) {
        const u = rand() * .91, v = rand();
        const x = span * u, y = yAt(u,v) + (rand()-.5) * (rand() ** 4 * height * .7 + 6);
        dot(x,y,.2 + rand() ** 4 * .95, dust, (.13 + rand() * .73) * (1-u) ** 2 * intensity);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  let timer;
  new ResizeObserver(() => {clearTimeout(timer); timer = setTimeout(paint, 100);}).observe(canvas);
  window.addEventListener('dchat-theme-applied', paint);
  paint();
})();
