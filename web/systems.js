import { esc, icon } from './graphics.js';
import weaponNames from './weapon-names.json' with { type: 'json' };

// WeaponState.name can be a display name or a class with a decimal entity ID.
// Keep model numbers, sizes and variant suffixes intact, even for new classes.
export function weaponInfo(value) {
  const raw = value?.trim() || 'Weapon';
  if (!raw.includes('_')) return { key: raw, name: raw };
  const base = raw.replace(/_\d{6,}$/, '');
  const key = base.toUpperCase();
  const entry = weaponNames[key];
  if (entry) return { key, name: entry[0], size: 'S' + entry[1] };
  const name = base
    .replaceAll('_', ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
  return { key, name: name || 'Weapon' };
}

function markerName(name) {
  // Keep the model number legible within the narrow hologram marker.
  const model = name.match(/^([A-Za-z]{3})[A-Za-z]+(-\d+[A-Z]?)\b/);
  if (model) return model[1].toUpperCase() + model[2];
  return (
    name.match(/^[A-Z]+-?\d+[A-Z]?\b/)?.[0] ||
    name.replace(/\s+(laser|ballistic|distortion|repeater|cannon|gatling|shotgun|scattergun)\b.*/i, '')
  );
}

const states = {
  ready: 'Ready',
  blocked: 'Not ready',
  off: 'Off',
};
export function readiness(weapon) {
  if (weapon.is_powered === false) return 'off';
  if (weapon.ready_to_fire === true) return 'ready';
  if (weapon.ready_to_fire === false) return 'blocked';
  return null;
}

export function readinessLabel(weapon) {
  const state = readiness(weapon);
  if (!state) return '';
  return `<b class="gun-state" data-state="${state}">${icon(state === 'ready' ? 'check' : state === 'off' ? 'power' : 'cross', 22)}${states[state]}</b>`;
}
export function readyCount(list) {
  const known = list.map(readiness).filter(Boolean);
  return known.length ? `${known.filter((k) => k === 'ready').length} / ${known.length} ready` : '';
}

export function weaponMarkers(frame) {
  if (!frame.vehicle?.state) return '';
  const groups = new Map();
  for (const gun of frame.weapons?.weapons || []) {
    const status = readiness(gun);
    if (!status) continue;
    // Group by class before abbreviating. Distinct variants can share a label.
    const { key, name } = weaponInfo(gun.name);
    if (!groups.has(key)) groups.set(key, { name, states: [] });
    groups.get(key).states.push(status);
  }
  const rows = [...groups.values()];
  if (rows.length > 4) {
    const rest = rows.splice(3);
    rows.push({ name: 'Other', states: rest.flatMap((group) => group.states) });
  }
  return rows
    .map(({ name, states }) => {
      const ready = states.filter((x) => x === 'ready').length;
      const state = ready === states.length ? 'ready' : states.every((s) => s === 'off') ? 'off' : 'blocked';
      return `<span class="weapon-mark" data-state="${state}" title="${esc(name)}">${icon('weapons', 19)}<span>${esc(markerName(name))}</span><b>${ready}/${states.length}</b></span>`;
    })
    .join('');
}

const nonnegative = (n) => (Number.isFinite(n) && n >= 0 ? n : null);
// Local display thresholds, not a rating published by the game. The highest
// severity of the currently reported server/network measurements wins.
const metrics = [
  { id: 'server', name: 'Server', unit: 'FPS', value: (d) => d.server?.fps, limits: [20, 10], floor: 30 },
  {
    id: 'ping',
    name: 'Latency',
    unit: 'ms',
    value: (d) => d.network?.ping_ms,
    limits: [100, 180],
    floor: 50,
  },
  {
    id: 'loss',
    name: 'Packet loss',
    unit: '%',
    value: (d) => d.network?.packet_loss_percent,
    limits: [1, 3],
    floor: 1,
  },
  { id: 'client', name: 'Client', unit: 'FPS', value: (d) => d.fps, floor: 60 },
];
const signs = ['Stable', 'Strained', 'Poor'];
function grade(metric, n) {
  if (n == null || !metric.limits) return null;
  const [a, b] = metric.limits;
  return a > b ? (n < b ? 2 : n < a ? 1 : 0) : n >= b ? 2 : n >= a ? 1 : 0;
}
function values(debug) {
  return metrics.map((m) => nonnegative(m.value(debug || {})));
}
export function serverHealth(debug) {
  const current = values(debug);
  const scores = metrics.map((m, i) => grade(m, current[i])).filter((x) => x != null);
  const severity = scores.length ? Math.max(...scores) : null;
  const label = severity == null ? 'No server data' : signs[severity];
  const topic =
    current[0] == null ? 'Network' : current[1] == null && current[2] == null ? 'Server' : 'Server & link';
  return { severity, label, topic };
}

function bars(severity) {
  return `<svg class="network-bars" width="28" height="26" viewBox="0 0 28 26" aria-hidden="true">${[
    0, 1, 2, 3,
  ]
    .map(
      (i) =>
        `<rect x="${1 + i * 7}" y="${17 - i * 5}" width="5" height="${6 + i * 5}" rx="1.5" fill="currentColor" opacity="${severity == null ? 0.42 : i < 4 - severity ? 1 : 0.23}"/>`,
    )
    .join('')}</svg>`;
}

function serverIcon(severity) {
  return `<svg width="30" height="30" viewBox="0 0 30 30" class="network-bars" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
    <rect x="2" y="3" width="26" height="10" rx="3" />
    <rect x="2" y="17" width="26" height="10" rx="3" />
    <path d="M7 8h6M7 22h6" stroke-linecap="round" />
    ${[8, 22].map((y, i) => `<circle cx="22" cy="${y}" r="1.8" fill="${severity == null || severity > i ? 'none' : 'currentColor'}" stroke-width="1.7" />`).join('')}
  </svg>`;
}

export function serverBadge(frame, expanded = false) {
  const { severity, label, topic } = serverHealth(frame.game?.debug);
  const title = severity == null ? label : topic + ' · ' + label;
  return `<button class="network-badge" data-level="${severity ?? 'none'}" data-open="performance" title="${esc(title)}" aria-label="Performance · ${esc(title)}">${serverIcon(severity)}${expanded ? 'Performance' : ''}</button>`;
}

// The SDK refreshes debug statistics about once a second. Store up to 60
// non-interpolated buckets, indexed by monotonic time, never by game time.
let session, shard, latest, previousFrame;
const samples = [];
export function observeSystems(s, now = performance.now()) {
  const d = s.frame.game?.debug;
  const key = s.demo ? 'demo' : s.connected ? s.session : null;
  const server = d?.shard_id || d?.shard_name;
  const time = Math.floor(now / 1000);
  if (previousFrame === s.frame && key === session) return;
  previousFrame = s.frame;
  if (key == null || key !== session || (server && shard && shard !== server) || time < latest) {
    samples.length = 0;
    shard = null;
  }
  session = key;
  if (server) shard = server;
  latest = time;
  if (key == null) return;
  // Only the isolated demo starts with a simulated 60-second trace. Never
  // use it to pad live data, even on the first packet after a reconnect.
  if (s.demo && d && !samples.length) {
    const current = values(d);
    for (let i = 59; i > 0; i--) {
      const spike = Math.exp(-(((i - 23) / 3) ** 2));
      const offsets = [
        -2 * Math.abs(Math.sin(i * 0.29)) - 9 * spike,
        4 * Math.sin(i * 0.32) + 2 * Math.cos(i * 1.7) + 39 * spike,
        i === 23 ? 1.4 : i === 24 || i === 12 ? 0.35 : 0,
        4 * Math.sin(i * 0.73) - 7 * Math.sin(i * 0.13) - 12 * spike,
      ];
      samples.push({
        time: time - i,
        values: current.map((n, k) => (n == null ? null : Math.max(0, n + offsets[k]))),
      });
    }
  }
  while (samples[0]?.time < time - 59) samples.shift();
  const reading = { time, values: values(d) };
  if (samples.at(-1)?.time === time) samples[samples.length - 1] = reading;
  else samples.push(reading);
}

function chart(metric, index, n) {
  const ceiling = Math.ceil(Math.max(metric.floor, n, ...samples.map((row) => row.values[index] ?? 0)));
  const coordinates = [];
  let previous;
  for (const row of samples) {
    const value = row.values[index];
    if (value == null) continue;
    const x = 300 - (latest - row.time) * 5;
    const y = Math.round(72 - (value / ceiling) * 65);
    const command = previous === row.time - 1 ? 'L' : 'M';
    coordinates.push(`${command}${x} ${y}${command === 'M' ? 'h.1' : ''}`);
    previous = row.time;
  }
  const metricValue = n.toLocaleString('en-US', { maximumFractionDigits: metric.id === 'loss' ? 2 : 1 });
  return `<div class="perf-chart" data-metric="${metric.id}" data-level="${grade(metric, n) ?? 'none'}">
    <div><span>${metric.name}</span><strong>${metricValue} <small>${metric.unit}</small></strong></div>
    <svg aria-hidden="true" viewBox="0 0 306 78" preserveAspectRatio="none">
      <path class="perf-grid" d="M5 7H300M5 39H300M5 72H300M5 7V72M80 7V72M155 7V72M230 7V72M300 7V72"/>
      <path class="perf-line" d="${coordinates.join(' ')}"/>
      <circle cx="300" cy="${Math.round(72 - (n / ceiling) * 65)}" r="4" fill="currentColor"/>
    </svg>
    <div class="perf-scale"><span>−60 s</span><span>0 – ${ceiling} ${metric.unit}</span><span>Now</span></div>
  </div>`;
}

export function performanceGraphs(frame, expanded = false) {
  const debug = frame.game?.debug;
  const current = values(debug);
  const charts = metrics.map((m, i) => (current[i] == null ? '' : chart(m, i, current[i]))).join('');
  if (!charts)
    return debug
      ? ''
      : '<p class="perf-guide">Enable Game Telemetry Debug Info in Star Citizen for live performance readings.</p>';
  const { severity, label, topic } = serverHealth(debug);
  const status = `<span class="perf-link" data-level="${severity ?? 'none'}">${bars(severity)}${esc(severity == null ? label : topic + ' · ' + label)}</span>`;
  const title = expanded
    ? `<div class="perf-heading">${status}<span>${session === 'demo' ? 'Demo · ' : ''}Last 60 seconds</span></div>`
    : `<button class="perf-heading" data-open="performance">${status}<span>${session === 'demo' ? 'Demo · ' : ''}Details ${icon('right', 22)}</span></button>`;
  const info =
    expanded && severity != null
      ? '<div class="perf-key"><span>Odyssey uses the worst current reading</span><span>Amber · &lt;20 FPS · ≥100 ms · ≥1% loss</span><span>Red · &lt;10 FPS · ≥180 ms · ≥3% loss</span></div>'
      : '';
  return `<div class="performance-trends">${title}<div class="perf-charts">${charts}</div>${info}</div>`;
}
