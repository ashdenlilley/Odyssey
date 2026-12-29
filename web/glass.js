// Cache an optical pass in display pixels. Refract the fixed instrument
// backplate under a rounded glass lip, never distort controls or text.
// No readback from the WebGL scene or per-frame blur.
const cache = new Map();
function lens(width, height, r) {
  const key = [width, height, r].join('-');
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const bitmap = ctx.createImageData(width, height),
    pixels = bitmap.data;
  const grid = (n) => Math.max(0, 1 - Math.abs(n - 36 * Math.round(n / 36)) * 0.88);
  const highlight = (t) => Math.pow(Math.max(t, 0), 8);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const x = i + 0.5 - width / 2,
        y = j + 0.5 - height / 2;
      const dx = Math.abs(x) - width / 2 + r,
        dy = Math.abs(y) - height / 2 + r;
      if (dx < -1 && dy < -1) {
        i = width - r - 2;
        continue;
      }
      const ax = Math.max(dx, 0),
        ay = Math.max(dy, 0),
        rad = Math.sqrt(ax * ax + ay * ay);
      const dist = r - rad;
      if (dist >= 18 || dist < 0) continue;
      const nx = (ax / rad) * Math.sign(x),
        ny = (ay / rad) * Math.sign(y);
      const sin = (1 - dist / 18) ** 2,
        cos = Math.sqrt(1 - sin * sin);
      // Air to glass, n=1.48. Tilt the transmitted ray toward the normal.
      const sinR = sin / 1.48,
        bend = sin * Math.sqrt(1 - sinR * sinR) - cos * sinR;
      const shift = (25 * bend) / Math.sqrt(1 - bend * bend);
      const tx = i + shift * nx,
        ty = j + shift * ny;
      const light = -0.62 * nx - 0.785 * ny;
      const fresnel = 0.038 + 0.962 * (1 - cos) ** 5;
      const caustic = Math.exp(-((dist - 3.8) ** 2) / 5) * (0.34 + 0.24 * Math.sin((tx + ty) * 0.011));
      const spec = highlight(light) * 0.58 + highlight(-light) * 0.37 + highlight(-ny) * 0.13;
      const reflection =
        (dist < 1.25 ? 0.54 : dist < 2.4 ? 0.16 : 0) *
        (0.84 + light * 0.23 + Math.sin((tx - ty) * 0.021) * 0.21);
      const a = reflection + (0.11 + spec) * fresnel + caustic * 0.31 + (grid(tx) + grid(ty)) * 0.115 * sin;
      const k = 4 * (i + j * width);
      pixels[k] = 175 + 90 * spec + 45 * Math.sin(ty * 0.013);
      pixels[k + 1] = 222 + 38 * light;
      pixels[k + 2] = 255;
      pixels[k + 3] = Math.min(0.79, a) * 255;
    }
  }
  ctx.putImageData(bitmap, 0, 0);
  const url = 'url(' + canvas.toDataURL() + ')';
  if (cache.size >= 10) cache.delete(cache.keys().next().value);
  cache.set(key, url);
  return url;
}
export function installGlass() {
  const refresh = (entries) => {
    for (const { target } of entries) {
      const { clientWidth: w, clientHeight: h } = target;
      if (w === 0 || h === 0) continue;
      const r = parseFloat(getComputedStyle(target).borderTopLeftRadius) - 1;
      (target.closest('.mfd') || target).style.setProperty('--optics', lens(w, h, r));
    }
  };
  const obs = new ResizeObserver(refresh);
  new MutationObserver(() =>
    refresh([...document.querySelectorAll('.zone,.body')].map((target) => ({ target }))),
  ).observe(document.getElementById('deck'), { attributes: true, attributeFilter: ['data-theme'] });
  // The two cockpit pages keep their .body across normal telemetry updates.
  for (const panel of document.querySelectorAll('.zone,.mfd')) {
    if (panel.classList.contains('zone')) obs.observe(panel);
    else {
      let current;
      const sync = () => {
        const next = panel.querySelector('.body');
        if (current !== next) {
          if (current) obs.unobserve(current);
          current = next;
          if (current) obs.observe(current);
        }
      };
      new MutationObserver(sync).observe(panel, { childList: true });
      sync();
    }
  }
}
