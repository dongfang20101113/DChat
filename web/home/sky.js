// Cache the stars, then animate two independent ribbons in the foreground.
(() => {
  const canvas = document.getElementById('sky');
  const ctx = canvas.getContext('2d');
  const stars = document.createElement('canvas');
  const field = stars.getContext('2d');
  if (!ctx || !field) return;
  canvas.before(stars);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = true, frame = 0, last = 0, time = 0;
  let paint = () => {};
  function setup() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const light = document.documentElement.dataset.theme === 'light';
    const ratio = Math.min(devicePixelRatio || 1, 2, 2200 / w, Math.sqrt(2800000 / (w*h)));
    stars.width = canvas.width = Math.ceil(w * ratio);
    stars.height = canvas.height = Math.ceil(h * ratio);
    ctx.scale(ratio, ratio);
    field.scale(ratio, ratio);
    let seed = 3248;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const dust = light ? '#4e549c' : '#cbd7ff';
    field.fillStyle = dust;
    for (let n = 0; n < Math.min(1250, w * .85); n++) {
      const x = w * rand(), y = h * rand();
      const fade = Math.min(1, y / 120, (h-y) / 160, .25 + Math.abs(x / w - .5) * 2);
      const radius = .25 + rand() ** 4 * .95;
      field.globalAlpha = fade * (.1 + rand() * .55) * (light ? .65 : 1);
      field.beginPath(); field.arc(x,y,radius,0,Math.PI*2); field.fill();
    }
    const compact = w < 700;
    const height = compact ? 165 : Math.min(340, h * .355);
    const span = w * (compact ? .44 : .565);
    const lines = compact ? 42 : 72;
    const steps = compact ? 48 : 96;
    function ribbon(side) {
      const hue = side ? 253 : 225;
      const intensity = (light ? .66 : 1) * (compact ? .68 : 1);
      const base = h * (compact ? .57 : .614);
      const strands = Array.from({length:lines}, (_, i) => {
        const v = i / lines;
        const color = 'hsl(' + (hue + 12*v) + ',90%,' + (light ? 53 : 71 + 14*v) + '%)';
        const gradient = ctx.createLinearGradient(0,0,span,0);
        gradient.addColorStop(0,color); gradient.addColorStop(.28,color);
        gradient.addColorStop(1,'transparent');
        return {v, gradient, opacity:intensity * (.08 + .23 * Math.sin(v*Math.PI) ** 2 + (i % 9 ? 0 : .23))};
      });
      const particles = Array.from({length:compact ? 340 : 1100}, () => ({
        u:rand(), v:rand(), speed:.035 + rand()*.068, size:.6 + rand() ** 3 * 1.7,
        offset:(rand()-.5) * (rand() ** 4 * height * .6 + 5)
      }));
      let phase, twist, flow;
      const yAt = (u, v) => {
        const edge = 1 - u;
        const swell = Math.sin((u * 2.6 + v * .49 + (side ? .17 : -.09)) * Math.PI + phase);
        const fold = Math.cos((u * 4.8 - v * .77 + (side ? .42 : .15)) * Math.PI + twist);
        return base + height * (edge * (-.15 - .5 * swell + .16 * fold + (v - .48) * .63)
          + .1 * Math.sin(u * 7 + v * 3.8 + side * 2 - flow));
      };
      return t => {
        ctx.save();
        if (side) {ctx.translate(w,0); ctx.scale(-1,1);}
        flow = t * (side ? .94 : 1.08);
        phase = .72 * Math.sin(t * (side ? .76 : -.68));
        twist = .93 * Math.sin(flow + side * Math.PI);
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
        for (let i = 0; i < lines; i++) {
          const {v, gradient, opacity} = strands[i];
          ctx.strokeStyle = gradient;
          ctx.lineWidth = i % 9 ? .75 : 1.1;
          ctx.globalAlpha = opacity * (.9 + .2 * Math.cos(v*10 - flow*2));
          ctx.beginPath();
          for (let j = 0; j <= steps; j++) ctx.lineTo(span*j/steps, yAt(j/steps, v));
          ctx.stroke();
        }
        ctx.fillStyle = dust;
        for (const p of particles) {
          const u = (p.u + t*p.speed) % 1;
          ctx.globalAlpha = intensity * (1-u) ** 2 * (.66 + .32*Math.sin(flow*2 + p.v*32));
          ctx.fillRect(span*u, yAt(u,p.v) + p.offset, p.size, p.size);
        }
        ctx.restore();
      };
    }
    const left = ribbon(0), right = ribbon(1);
    paint = () => {
      ctx.clearRect(0,0,w+1,h+1);
      left(time); right(time);
    };
    paint();
  }
  function tick(now) {
    // Advance by elapsed visible time, with a 30 fps ceiling on high-refresh displays.
    const delta = now - last;
    if (delta >= 1000/30 - 1) {
      time += Math.min(delta, 80) / 1000;
      last = now;
      paint();
    }
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    if (reduced.matches || document.hidden || !visible) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  let timer;
  new ResizeObserver(() => {clearTimeout(timer); timer = setTimeout(setup, 100);}).observe(canvas);
  new IntersectionObserver(([entry]) => {visible = entry.isIntersecting; sync();}).observe(canvas);
  reduced.addEventListener('change',sync);
  document.addEventListener('visibilitychange',sync);
  window.addEventListener('dchat-theme-applied', setup);
  setup();
  sync();
})();
