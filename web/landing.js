import { icon, esc } from './graphics.js';
import { viewLabels } from './guidance.js';
import { compass } from './instruments.js';
const triggers = { gear: 'Gear down', descent: 'Descent', manual: 'Manual' };
export const warnings = {
  gear: 'Check gear',
  sink: 'Sink rate',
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
// Linear time scale preserves both warning boundaries for custom profiles.
function scale(a) {
  const max = 2 * a.caution,
    x = Math.min(100, (100 * a.seconds) / max);
  return `<div class="time-scale" style="--u:${(50 * a.urgent) / a.caution}%;--x:${x}%"><div></div><i></i><span>0</span><span>${a.caution} s</span><span>${max}+</span></div>`;
}
function guidance(a, auto) {
  const { radar, vsi, seconds, warning, landed } = a;
  const metres =
    radar >= 10000
      ? reading(format(radar / 1000, 1), 'km')
      : reading(format(radar, radar < 100 ? 1 : 0), 'm');
  const rate = vsi == null ? '' : reading(format(Math.abs(vsi), 1), 'm/s');
  const status = landed
    ? 'Landed'
    : radar == null
      ? 'No surface reading'
      : vsi == null
        ? 'Vertical rate unavailable'
        : vsi < 0
          ? 'Descending'
          : vsi > 0
            ? 'Climbing'
            : 'Level';
  const cls = auto && !a.known ? 'Default · Medium' : a.shipClass;
  const label = warning ? warnings[warning] : status;
  return `<div class="zone-head"><h2>Approach</h2><span>${triggers[a.source]} &nbsp; / &nbsp; ${cls}</span></div>
 <div class="land-data" data-alert="${warning || ''}">
 <div class="height-block"><span>${icon('height', 26)} Radar altitude</span>
 ${metres ? `<strong>${metres}</strong>` : '<p>Awaiting ground clearance</p>'}</div>
 <div class="vertical"><span>${vsi < 0 ? 'Descent' : vsi > 0 ? 'Climb' : 'Vertical speed'}</span><b>${rate || 'Unavailable'}</b></div>
 <div class="eta"><div>${seconds != null ? `<span>Est. time to ground</span><b>${reading(seconds > 999 ? '>999' : format(seconds, 1), 's')}</b>` : '<span>Time to ground</span>'}</div>
 ${seconds != null ? scale(a) : '<p>Requires radar height and a downward vertical rate.</p>'}</div>
 <div class="land-status">${label}</div>
 </div>`;
}
function controls(s) {
  const v = s.frame.vehicle.state,
    f = v.flight?.state,
    i = v.flight?.instruments;
  const tile = (id, glyph, label, value) => {
    const bind = !s.demo && !s.available(id);
    const up = value === false || value === 'RETRACTED',
      on = value === true || value === 'DEPLOYED';
    const state = on
      ? value === true || id === 'vtol'
        ? 'On'
        : 'Down'
      : up
        ? value === false || id === 'vtol'
          ? 'Off'
          : 'Up'
        : ['DEPLOYING', 'RETRACTING'].includes(value)
          ? value.toLowerCase()
          : null;
    const desc = bind ? 'Assign key' : id === 'landing_request' ? 'Request landing' : state || 'Toggle';
    return `<button data-quick="${id}" data-active="${on}">${icon(glyph, 41)}<b>${label}</b><span>${esc(desc)}${bind && state ? ' · ' + esc(state) : ''}</span></button>`;
  };
  const stat = (name, n, unit) =>
    n !== '' && n != null ? `<div><span>${name}</span><b>${reading(n, unit)}</b></div>` : '';
  return `<div class="zone-head"><h2>Landing controls</h2><span>${s.demo ? 'Demo' : s.approach.landed ? 'Landed' : 'Flight'}</span></div>
 <div class="land-pads">
 ${tile('gear', 'landing', 'Gear', f?.gear)}${tile('vtol', 'vtol', 'VTOL', f?.vtol)}
 ${tile('lights', 'lights', 'Lights', v.lights_enabled)}${tile('landing_request', 'atc', 'ATC')}
 </div>
 <div class="land-stats">${stat('Speed', format(i?.speed, 1), 'm/s')}${stat('Heading', compass(i?.heading), '°')}${stat('Boost', Number.isFinite(i?.boost?.reserves) ? format(i.boost.reserves * 100) : '', '%')}</div>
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
