import { fuelPercent } from './instruments.js';
const icons = {
  boost: 'M3 14 12 4l9 10M5 20l7-8 7 8',
  height: 'M3 3h18M3 21h18M12 5v14M8 9l4-4 4 4M8 15l4 4 4-4',
  side: 'M2 13h19l-9-4H6l-4-3zM2 18h20',
  perspective: 'M2 14l10-6 10 6-10 6zM4 10l8-5 8 5',
  top: 'M2 16 10 8l2-6 2 6 8 8v2l-10-3-10 3zM12 16v6',
  dual: 'M2 5h20v14H2zM12 5v14',
  mouse: 'M5 9a7 7 0 1 1 14 0v6a7 7 0 0 1-14 0zM12 2v7M5 10h14',
  pilot: 'M4 13V9a8 8 0 0 1 16 0v5l-3 6H7zM5 8h14M8 8v5l3 2h2l3-2V8M10 19h4',
  credits: 'M21 7l-9-5-9 5v10l9 5 9-5zM16 8h-8v8h8m-9-4h7',
  contract: 'M9 4H4v17h16V4h-5M9 2h6v5H9zM8 11h8m-8 5h6',
  health: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z',
  lungs: 'M12 2v8m0 0-4 4m4-4 4 4M9 7C5 7 1 16 2 19q2 4 7-1zM15 7c4 0 8 9 7 12q-2 4-7-1z',
  drop: 'M12 2C9 8 5 10 5 15a7 7 0 0 0 14 0c0-5-4-7-7-13ZM8 15q0 3 3 3',
  food: 'M4 2v6q0 3 3 3t3-3V2M7 2v20m12 0V2q-5 5-5 12h5',
  med: 'M4 13 13 4C18-1 25 6 20 11L11 20C6 25-1 18 4 13zM8 9l7 7',
  pressure: 'M5 19a10 10 0 1 1 14 0zM5 12h2m5-7v3m-1 5 6-5-4 7z',
  radiation:
    'M10 12a2 2 0 1 1 4 0 2 2 0 1 1-4 0M2 12a10 10 0 0 1 5-8l3 5-2 3zM22 12a10 10 0 0 0-5-8l-3 5 2 3zM7 21l3-6h4l3 6a10 10 0 0 1-10 0z',

  display: 'M2 4h20v13H2zM12 17v4M7 21h10',
  sound: 'M3 9h4l5-4v14l-5-4H3z M15 8q4 4 0 8M18 5q7 7 0 14',
  keyboard: 'M2 5h20v14H2zM5 9h2m2 0h2m2 0h2m2 0h2M5 12h2m2 0h2m2 0h2m2 0h2M7 15h10',
  decoy: 'M4 20 12 12M3 12 8 7M12 21l5-5m-3-8 1-6 2 4 5 1-4 2-1 5zM3 4h5M5.5 1.5v5',
  noise: 'M2 10v4m4-8v12m4-16v20m4-14v8m4-12v16m4-10v4',
  atc: 'M6 21h12M9 21l2-9-3-3h8l-3 3 2 9M7 4Q3 7 7 10M17 4q4 3 0 6M4 1Q-2 7 4 13M20 1q6 6 0 12',
  map: 'M3 18 1 6l7-3 8 3 6-3 1 15-7 3-8-3-5 2z M8 3v15 M16 6v15',
  cruise: 'M4 18a10 10 0 1 1 16 0M12 14l5-7M10 14a2 2 0 1 1 4 0 2 2 0 0 1-4 0M4 12h3m5-8v3m5 5h3M8 21h8',
  landing: 'M2 3h20M7 3l5 9 5-9M12 12v3M9 18a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
  vtol: 'M2 11h6l4-7 4 7h6m-17 2v7l-3-3m3 3 3-3m11-4v7l-3-3m3 3 3-3',
  lights: 'M13 4q12 0 9 12-2 4-9 4Q9 12 13 4ZM8 6 1 9m7 2-7 3m7 2-7 3',
  doors: 'M3 21V4h18v17M12 4v17M5 12h4m6 0h4',
  ports: 'M4 8h16v9H4zM8 8V2M16 8V2M12 17v5M8 12h8',
  open: 'M5 4H2v16h3m14-16h3v16h-3M11 12H5l3-3m-3 3 3 3m5-3h6l-3-3m3 3-3 3',
  closeDoors: 'M5 4H2v16h3m14-16h3v16h-3M4 12h6L7 9m3 3-3 3m13-3h-6l3-3m-3 3 3 3',
  unlock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0M12 14v3',
  openPort: 'M3 13h18v6H3zM12 10V2m-4 4 4-4 4 4M8 16h8',
  closePort: 'M3 13h18v6H3zM12 2v8m-4-4 4 4 4-4M8 16h8',
  left: 'M15 5 8 12l7 7',
  right: 'm9 5 7 7-7 7',
  down: 'm5 9 7 7 7-7',
  close: 'M5 5l14 14M5 19 19 5',
  menu: 'M3 5h18M3 12h18M3 19h18',
  gear: 'M10 2h4l.7 3 1.8.9 3-1 2 3.6-2.3 2v3l2.3 2-2 3.6-3-1-1.8.9-.7 3h-4l-.7-3-1.8-.9-3 1-2-3.6 2.3-2v-3l-2.3-2 2-3.6 3 1 1.8-.9z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0',
  link: 'M3 20v-3M9 20v-8M15 20V8M21 20V3',
  heat: 'M5 21C10 14 0 11 5 3M12 21c5-7-5-10 0-18M19 21c5-7-5-10 0-18',
  em: 'M13 1 5 14h6l-1 9 9-14h-7z',
  cs: 'm1 12 11-7 11 7-11 7z M9 12l3-2 3 2-3 2z',
  output: 'M2 8v8M22 8v8M5 5h14v14H5z M13 8l-3 4h4l-3 4',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  weapons: 'M2 16V7L4 3l2 4v9z M10 16V7l2-4 2 4v9z M18 16V7l2-4 2 4v9z M2 20h4m4 0h4m4 0h4',
  engines: 'M2 5l6 7-6 7 4-7z M9 5l6 7-6 7 4-7z M16 5l6 7-6 7 4-7z',
  shields: 'M12 3 4 6v5q0 7 8 11 8-4 8-11V6z M12 7 8 8.5v3q0 3 4 5.5z',
  coolers:
    'M12 2v20M3.34 7l17.32 10M3.34 17l17.32-10M9 4l3 3 3-3M9 20l3-3 3 3M3.7 11l4-1-1-4M20.3 13l-4 1 1 4M6.7 18l1-4-4-1M17.3 6l-1 4 4 1',
  sensors: 'M12 12 20 4 M15 3a9.4 9.4 0 1 0 6 6 M12 7a5 5 0 1 0 5 5',
  life_support: 'M5 15C-3 7 6-1 12 6c6-7 15 1 7 9l-7 7-5-5M1 12h6l2-4 3 8 3-6 2 2h6',
  shieldGroup:
    'M3 11A9 9 0 0 1 11 3M13 3a9 9 0 0 1 8 8m0 2a9 9 0 0 1-8 8m-2 0a9 9 0 0 1-8-8M12 6 6.8 8v3.2q0 4.4 5.2 7.3 5.2-2.9 5.2-7.3V8z M12 6v12',
  radarGroup:
    'M3 2a19 19 0 0 1 19 19M3 7a14 14 0 0 1 14 14M3 12a9 9 0 0 1 9 9M3 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  coolingGroup:
    'M2 12a10 10 0 1 1 20 0 10 10 0 1 1-20 0M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M11 10Q6 5 13 5L12 9M14 11Q17 5 19 12L15 12M13 14Q20 15 14 19L12.5 15M11 14Q11 21 6 16L9 13M10 11Q3 14 6 8L10 10',
  drive:
    'M2 12a10 4 0 1 0 20 0 10 4 0 1 0-20 0M7 3a10 4 60 1 0 10 18A10 4 60 1 0 7 3M7 21A10 4 120 1 0 17 3 10 4 120 1 0 7 21M11 12h2',
  shield_emitters: 'M3 16a9 9 0 0 1 18 0M7 16a5 5 0 0 1 10 0M12 15v6m-4 0h8',
  gravity_generators: 'M3 9l9 4 9-4-9-5zM3 13l9 4 9-4M3 17l9 4 9-4',
  hull: 'M12 2 3 19l9-4 9 4zM12 7v8M8 20l4-2 4 2',
  hydrogen: 'M4 20V4h12v16M2 20h16M7 8h6m3 1 3 3v5a2 2 0 0 0 4 0V8l-4-4',
  quantum: 'M12 2 4 12l8 10 8-10zM2 12h20M12 8v8',
  arrow: 'M6 3l11 9L6 21z',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  radio: 'M9 9q-3 3 0 6M6 6q-6 6 0 12M15 9q3 3 0 6M18 6q6 6 0 12M12 12v10',
  cross: 'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M2 12h5m10 0h5M12 2v5m0 10v5',
  warning: 'M12 3 1 21h22zM12 9v5m0 3v.5',
  full: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  reset: 'M3 10a9 9 0 1 1 1 7 M3 3v7h7',
  check: 'M4 12l5 5L20 6',
  power: 'M12 2v10M7 5a9 9 0 1 0 10 0',
};
export function icon(id, size = 30) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${['arrow', 'weapons', 'em', 'engines'].includes(id) ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${id === 'link' ? 3 : 1.9}" stroke-linejoin="round"><path d="${icons[id] || icons.output}"/></svg>`;
}

export const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const pct = (x) => Math.round(x * 100) + '%';
export const damage = (x) => (x == null || x >= 0.85 ? '' : x > 0.5 ? 'caution' : 'critical');
export function meter(label, value, glyph) {
  if (!Number.isFinite(value)) return '';
  const text = glyph === 'quantum' ? fuelPercent(value) : pct(value);
  if (text == null) return '';
  const width = Math.round(Math.max(0, Math.min(1, value)) * 100000) / 1000;
  return `<div class="meter ${damage(value)}" data-meter="${glyph}">${icon(glyph, 31)}<span>${label}</span><strong>${esc(text)}</strong><div class="track"><i style="width:${width}%"></i></div></div>`;
}
export function reticle() {
  const ticks = Array.from(
    { length: 120 },
    (_, i) =>
      `<path transform="rotate(${i * 3})" d="M0 -236v${i % 5 ? 4 : 10}" opacity="${i % 5 ? 0.43 : 0.86}"/>`,
  ).join('');
  return `<svg viewBox="-420 -269 840 538" fill="none" stroke="currentColor">
    <defs>
      <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
        <path d="M0 32V0H32" opacity=".20"/><path d="M0 4V0H4" opacity=".7"/>
      </pattern>
      <radialGradient id="spot"><stop offset="44%" stop-color="white"/><stop offset="100%"/></radialGradient>
      <mask id="fade"><ellipse rx="410" ry="275" fill="url(#spot)" stroke="none"/></mask>
    </defs>
    <path fill="url(#grid)" mask="url(#fade)" d="M-420-269h840v538h-840z" stroke="none"/>
    <g transform="scale(1.31 1)" opacity=".7">
      <circle r="234" stroke-width=".7"/><circle r="219" stroke-dasharray="3 7" opacity=".6"/>
      <circle r="165" opacity=".44"/><circle r="146" stroke-dasharray="1 8"/>
      ${ticks}
    </g>
    <path stroke-dasharray="6 8" d="M-399 0h798M0 -240v480" opacity=".5"/>
    ${[-1, 1]
      .map(
        (s) => `<g transform="scale(${s} 1)">
      <path d="M314 0h12m-6-6V6M384-76h10V76h-10M320-166h-21l-18 18M320 166h-21l-18-18"/>
      <path d="M-23-243h72m5 0h5m5 0h5M-23 243h72m5 0h5m5 0h5" stroke-width="2"/>
    </g>`,
      )
      .join('')}
  </svg>`;
}

// Glass is rendered in the 3D scene. Numeric labels stay legible independently
// of zoom and remain available even without a matching local ship model.
export function faces(shields, mini = false) {
  if (!shields || mini) return '';
  const values = shields.faces?.length ? shields.faces : [shields.level];
  const labels = values.length === 1 ? ['ALL'] : ['FWD', 'AFT', 'PORT', 'STBD'];
  const positions = [
    [0, -218],
    [0, 233],
    [-346, 7],
    [346, 7],
  ];
  return `<svg class="sectors" viewBox="-420 -269 840 538" fill="none">
  ${values
    .map((value, i) => {
      if (!Number.isFinite(value) || !positions[i]) return '';
      const [x, y] = positions[i];
      return `<g class="sector ${damage(value)}" data-index="${i}"><text x="${x}" y="${y}" text-anchor="middle"><tspan>${labels[i]} </tspan>${pct(value)}</text></g>`;
    })
    .join('')}</svg>`;
}

export function connectionIcon(protectedTouch) {
  return protectedTouch
    ? '<span class="safe touch-guard" role="img" aria-label="Touch guard active" title="Touch guard active">' +
        icon('shields', 23) +
        '</span>'
    : icon('link', 22);
}
