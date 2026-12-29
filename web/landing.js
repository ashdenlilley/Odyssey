import { icon, esc } from './graphics.js';
import { viewLabels } from './guidance.js';
import { approachDefaults, terrainRate, traceMs } from './approach.js';
import { compass } from './instruments.js';
const triggers = { gear: 'Gear auto', descent: 'Descent', manual: 'Manual' };
export const warnings = {
  gear: 'Check gear',
  sink: 'Sink rate',
  unstable: 'Unstable approach',
  clearance: 'Clearance falling',
  terrain: 'Terrain',
  pullup: 'Pull up',
  boost: 'Boost depleted',
};
export function views(mode) {
  return Object.entries(viewLabels)
    .map(
      ([id, label]) =>
        `<button data-view-id="${id}" aria-pressed="${mode === id}">${icon(id, 31)}${label}</button>`,
    )
    .join('');
}
const format = (x, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '');
function reading(x, unit) {
  return x !== '' && x != null ? `${esc(x)}<small>${unit}</small>` : '';
}
function height(radar) {
  return radar >= 10000
    ? reading(format(radar / 1000, 1), 'km')
    : reading(format(radar, radar < 100 ? 1 : 0), 'm');
}
function speed(value) {
  if (!Number.isFinite(value)) return '';
  const n = Math.abs(value);
  if (n >= 1e6) return reading(format(n / 1e6, 1), 'Mm/s');
  if (n >= 1e4) return reading(format(n / 1e3, 1), 'km/s');
  return reading(format(n, 1), 'm/s');
}

// Always use a five-second x-axis. Anchor new samples to the right and leave
// the rest empty on reacquisition instead of inventing a flat history.
function trace(samples) {
  if (samples.length < 2) return '';
  const last = samples.at(-1);
  let low = last.radar,
    high = last.radar;
  for (const { radar } of samples) {
    low = Math.min(low, radar);
    high = Math.max(high, radar);
  }
  const midpoint = (low + high) / 2;
  const span = Math.max(10, high - low);
  const x = (s) => (600 * (1 - (last.at - s.at) / traceMs)).toFixed(1);
  const y = (s) => (55 - (90 * (s.radar - midpoint)) / span).toFixed(1);
  const line = samples.map((s) => `${x(s)} ${y(s)}`).join(' L');
  const change = last.radar - samples[0].radar;
  const sign = Math.abs(change) < 0.05 ? '' : change < 0 ? '−' : '+';
  return `<div class="land-trace">
    <div><span>Radar history</span><span>Change &nbsp;${sign}${height(Math.abs(change))}</span></div>
    <svg viewBox="-8 -4 616 122" aria-hidden="true" preserveAspectRatio="none">
      <defs><linearGradient id="land-area" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="currentColor" stop-opacity=".35"/>
        <stop offset="1" stop-color="currentColor" stop-opacity=".04"/>
      </linearGradient></defs>
      <path d="M0 0H600M0 55H600M0 110H600M0 0V110M120 0V110M240 0V110M360 0V110M480 0V110M600 0V110"
        stroke="var(--glass-stroke)" stroke-dasharray="3 5" stroke-width="1.5" fill="none"/>
      <path d="M${line} L600 110 H${x(samples[0])}Z" fill="url(#land-area)"/>
      <path d="M${line}" stroke="currentColor" stroke-width="3.5" stroke-linejoin="round" fill="none"/>
      <circle cx="600" cy="${y(last)}" r="7" fill="currentColor"/>
    </svg>
    <div class="trace-time"><span>−5 s</span><span>−4</span><span>−3</span><span>−2</span><span>−1</span><span>Now</span></div>
  </div>`;
}

// The two markers show the ship's selected time limits. Alarm colours only
// appear for actual alerts so a slow flare does not look like a pull-up.
function estimate(a) {
  const { seconds, urgent, caution } = a;
  if (a.losingClearance) {
    const reason =
      a.vsi < 0
        ? 'Radar height is falling faster than the ship is descending.'
        : a.vsi > 0
          ? 'Radar height is falling while the ship climbs.'
          : 'Radar height is falling in level flight.';
    return `<div class="land-caution">${icon('warning', 34)}<p>${reason}</p></div>`;
  }
  // Speeds which round to zero should not make the scale flutter on hover.
  if (seconds == null || a.vsi > -0.05) return '';
  const armed = -a.vsi >= terrainRate;
  const max = 2 * caution,
    x = Math.min(100, (100 * seconds) / max);
  return `<div class="eta" data-armed="${armed}">
    <div><span>Est. time to ground<em>Steady descent over level ground</em></span>
    <b>${reading(seconds > 999 ? '>999' : format(seconds, 1), 's')}</b></div>
    <div class="time-scale" style="--u:${(50 * urgent) / caution}%;--x:${x}%"><div></div><i></i></div>
    <div class="land-limits"><span>${armed ? 'Urgent &nbsp;' + urgent : '0'} s</span><span>${armed ? 'Caution &nbsp;' : ''}${caution} s</span><span>${max}+ s</span></div>
  </div>`;
}

function guidance(a, auto) {
  const { radar, vsi, closure, warning, landed } = a;
  const rate = (name, value) =>
    Number.isFinite(value) ? `<div><span>${name}</span><b>${speed(value)}</b></div>` : '';
  const cls = auto && !a.known ? 'Default · Medium' : a.shipClass;
  const trend = trace(a.trace);
  const eta = estimate(a);
  return `<div class="zone-head">${icon('height', 29)}<h2>Approach</h2><span>${triggers[a.source]} &nbsp; / &nbsp; ${cls}</span></div>
    <div class="land-data" data-alert="${warning || ''}">
      <div class="land-now">
        <div class="height-block"><span>Radar altitude</span>
          ${landed ? '<p>Landed</p>' : radar == null ? '<p>Awaiting surface reading</p>' : `<strong>${height(radar)}</strong>`}
        </div>
        <div class="land-rates">
          ${rate(vsi <= -0.05 ? 'Descent' : vsi >= 0.05 ? 'Climb' : 'Vertical speed', vsi)}
          ${rate(closure <= -0.05 ? 'Opening' : 'Closure', closure)}
        </div>
      </div>
      ${trend}
      ${eta}
    </div>`;
}

function prox(lamp) {
  if (!lamp) return '';
  const code = lamp.split('_')[0];
  return `<span class="land-prox" data-prox="${lamp}" title="Ship proximity · ${lamp.replace('_', ' ').toLowerCase()}">${icon('sensors', 23)} Ship PROX &nbsp;${code}</span>`;
}

const names = { gear: 'Gear', lights: 'Lights', vtol: 'VTOL', coupled: 'Coupled' };
function checklist(keys, states) {
  const active = Object.keys(names).filter((k) => keys.includes(k));
  if (!active.length) return '';
  let done = 0;
  const items = active.map((k) => {
    const state = states[k];
    const mark = state === true || state === 'DEPLOYED' ? 'done' : state == null ? 'unknown' : 'pending';
    if (mark === 'done') done++;
    return `<span data-check="${k}" data-state="${mark}" aria-label="${names[k]} ${mark}">${icon(mark === 'done' ? 'check' : mark === 'unknown' ? 'minus' : 'warning', 22)}${names[k]}</span>`;
  });
  return `<button class="land-checks" data-open="cockpit" title="Configure landing checklist">
    <span>Checklist<span>${done} / ${active.length} ${icon('right', 22)}</span></span>
    <span>${items.join('')}</span>
  </button>`;
}

function controls(s) {
  const v = s.frame.vehicle.state,
    f = v.flight?.state,
    i = v.flight?.instruments;
  const states = {
    gear: f?.gear,
    vtol: f?.vtol,
    lights: v.lights_enabled,
    coupled: v.flight?.settings?.ifcs_coupled?.active,
  };
  const tile = (id, glyph) => {
    const bind = !s.demo && !s.available(id);
    const value = states[id];
    const on = value === true || value === 'DEPLOYED';
    const moving = value === 'DEPLOYING' || value === 'RETRACTING';
    let state = null;
    if (moving) state = value.toLowerCase();
    else if (value === 'DEPLOYED' || value === 'RETRACTED' || typeof value === 'boolean') {
      if (id === 'gear') state = on ? 'Down' : 'Up';
      else state = on ? 'On' : 'Off';
    }
    const desc = id === 'landing_request' ? 'Request landing' : state || 'Toggle';
    return `<button data-quick="${id}" data-active="${on}" data-moving="${moving}">${icon(glyph, 40)}<b>${names[id] || 'ATC'}</b>
      <span>${bind && !state ? 'Assign key' : esc(desc)}</span>${bind && state ? '<em>Assign key</em>' : ''}</button>`;
  };
  const stat = (name, n) => (n ? `<div><span>${name}</span><b>${n}</b></div>` : '');
  const stats =
    stat('Speed', speed(i?.speed)) +
    stat('Heading', reading(compass(i?.heading), '°')) +
    stat('Boost', reading(Number.isFinite(i?.boost?.reserves) ? format(i.boost.reserves * 100) : '', '%'));
  return `<div class="zone-head"><h2>Landing controls</h2>${prox(s.approach.prox)}</div>
    <div class="land-pads">
      ${tile('gear', 'landing')}${tile('vtol', 'vtol')}
      ${tile('lights', 'lights')}${tile('landing_request', 'atc')}
    </div>
    ${checklist(s.assist.checklist ?? approachDefaults.checklist, states)}
    ${stats ? `<div class="land-stats">${stats}</div>` : ''}
    <div class="land-tools"><button data-open="guidance">${icon('gear', 24)} Guidance</button>${s.demo ? '<button data-example="landing">' + (s.flying && !s.fastDemo ? 'Restart' : 'Fly') + ' approach</button><button data-example="landing" data-fast>Fast descent</button>' : ''}</div>`;
}
export function landing(s) {
  return {
    left: guidance(s.approach, s.assist.shipClass === 'auto'),
    right: controls(s),
  };
}

// A smooth example maintains 22 seconds of projected clearance until the
// vertical rate reaches 3.5 m/s. Fast descent demonstrates alert escalation.
export function demoDescent(v, elapsed, fast = false) {
  let height, sink;
  if (fast) {
    const t = Math.max(0, 1 - elapsed / 40);
    height = 530 * t * t;
    sink = 26.5 * t;
  } else {
    const crossover = 22 * Math.log(530 / 77);
    if (elapsed < crossover) {
      height = 530 * Math.exp(-elapsed / 22);
      sink = height / 22;
    } else if (elapsed < crossover + 20) {
      sink = 3.5;
      height = 77 - (elapsed - crossover) * sink;
    } else {
      const t = Math.max(0, 1 - (elapsed - crossover - 20) / 4);
      height = 7 * t * t;
      sink = 3.5 * t;
    }
  }
  Object.assign(v.flight.instruments, {
    altitude: 428 + height,
    radar_altitude: height,
    vertical_speed_indicator: -sink,
    speed: 1.2 * sink,
  });
  v.flight.state.is_landed = height === 0;
  return height > 0;
}
