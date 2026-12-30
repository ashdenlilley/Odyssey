// Static optical surfaces are rasterised once per size and housing profile.
// The display stays in the DOM so legends, type and pointer targets remain sharp.
const cache = new Map();
function bitmap(w, h, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  paint(canvas.getContext('2d'));
  return 'url(' + canvas.toDataURL() + ')';
}
function grain() {
  return bitmap(96, 96, (ctx) => {
    const img = ctx.createImageData(96, 96);
    let n = 143;
    for (let i = 0; i < img.data.length; i += 4) {
      n = (n * 48271) % 2147483647;
      const v = n % 2 ? 255 : 0;
      img.data.set([v, v, v, Math.floor(n % 10)], i);
    }
    ctx.putImageData(img, 0, 0);
  });
}
function lens(w, h, cut, family, high) {
  const key = [w, h, cut, family, high].join('-');
  if (cache.has(key)) return cache.get(key);
  const url = bitmap(w, h, (ctx) => {
    const rim = (inset) => {
      const x = inset,
        y = inset,
        r = w - x,
        b = h - y;
      const c = Math.max(0, cut - inset * 0.58);
      const k = family === 'swept' ? 0 : c;
      ctx.beginPath();
      ctx.moveTo(x + c, y);
      ctx.lineTo(r - k, y);
      ctx.lineTo(r, y + k);
      ctx.lineTo(r, b - c);
      ctx.lineTo(r - c, b);
      ctx.lineTo(x + k, b);
      ctx.lineTo(x, b - k);
      ctx.lineTo(x, y + c);
      ctx.closePath();
    };
    const reflection = ctx.createLinearGradient(0, 0, w, h);
    for (const [t, c] of [
      [0, '#dce6ef9b'],
      [0.22, '#adbec449'],
      [0.48, '#5575865c'],
      [0.63, '#0e121ac9'],
      [0.89, '#6e92ac54'],
      [1, '#cedeeb89'],
    ])
      reflection.addColorStop(t, c);
    for (const [inset, style] of [
      [0.5, reflection],
      [1.5, '#020405de'],
      [2.5, '#020405c9'],
      [3.5, '#9ecce328'],
      [5.5, '#0a101578'],
    ]) {
      rim(inset);
      ctx.strokeStyle = style;
      ctx.stroke();
    }
    rim(3);
    ctx.clip();
    // The outer glass returns light at grazing angles. A narrow bright line
    // beyond the first reflection marks the second optical boundary.
    for (let i = 0; i < 17; i++) {
      const fall = Math.exp(-i * 0.24);
      const caustic = Math.exp(-(((i - 4) / 1.6) ** 2));
      rim(i + 3.5);
      ctx.strokeStyle = 'rgba(0,0,0,' + fall * 0.53 + ')';
      ctx.stroke();
      ctx.globalAlpha = fall * 0.62 + caustic * 0.18;
      ctx.strokeStyle = reflection;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (high) {
      const streak = ctx.createLinearGradient(0, 0, w * 0.83, h * 0.45);
      for (const [x, a] of [
        [0, 0.035],
        [0.21, 0.006],
        [0.33, 0],
        [0.342, 0.022],
        [0.395, 0.006],
        [0.52, 0],
        [1, 0],
      ])
        streak.addColorStop(x, 'rgba(213,235,255,' + a + ')');
      ctx.fillStyle = streak;
      ctx.fillRect(0, 0, w, h);
    }
  });
  if (cache.size >= 14) cache.delete(cache.keys().next().value);
  cache.set(key, url);
  return url;
}

export function paintGlass(deck, target) {
  const host = target.closest('.mfd') || target;
  if (deck.dataset.effects === 'reduced' || deck.dataset.quality === 'eco') {
    host.style.removeProperty('--optics');
    return;
  }
  const { offsetWidth: w, offsetHeight: h } = target;
  if (!w || !h) return;
  const cut = parseFloat(getComputedStyle(deck).getPropertyValue('--cut'));
  if (!Number.isFinite(cut)) return;
  const next = lens(w, h, cut, deck.dataset.family, deck.dataset.quality === 'high');
  if (host.style.getPropertyValue('--optics') !== next) host.style.setProperty('--optics', next);
}
export function installGlass() {
  const deck = document.getElementById('deck');
  deck.style.setProperty('--grain', grain());
  const paint = (target) => paintGlass(deck, target);
  const panels = [...document.querySelectorAll('.zone,.mfd')];
  const watched = new Set();
  const observer = new ResizeObserver((entries) => entries.forEach((e) => paint(e.target)));
  function watch(next) {
    if (next) {
      watched.add(next);
      observer.observe(next);
    }
  }
  for (const panel of panels) {
    if (panel.classList.contains('zone')) watch(panel);
    else {
      let current;
      const sync = () => {
        const next = panel.querySelector('.body');
        if (current === next) return;
        if (current) {
          watched.delete(current);
          observer.unobserve(current);
        }
        watch(next);
        current = next;
      };
      new MutationObserver(sync).observe(panel, { childList: true });
      sync();
    }
  }
  new MutationObserver(() => watched.forEach(paint)).observe(deck, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-effects', 'data-quality'],
  });
}
