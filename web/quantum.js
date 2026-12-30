import { esc } from './graphics.js';
import { fuelPercent } from './instruments.js';

const travel = (state) => state === 'TRAVELING';
const active = (state) => travel(state) || state === 'ALIGNING';
const valid = (n) => Number.isFinite(n) && n >= 0;
const ratio = (n) => valid(n) && n <= 1;
export function duration(n) {
  if (!valid(n)) return null;
  const t = Math.ceil(n);
  return [...(t >= 3600 ? [Math.floor(t / 3600)] : []), Math.floor(t / 60) % 60, t % 60]
    .map((v) => String(v).padStart(2, '0'))
    .join(':');
}
export function distance(n) {
  if (!valid(n)) return null;
  const [scale, unit] = n >= 1e9 ? [1e9, 'Gm'] : n >= 1e6 ? [1e6, 'Mm'] : n >= 1000 ? [1000, 'km'] : [1, 'm'];
  return (n / scale).toLocaleString('en-GB', { maximumFractionDigits: scale === 1 ? 0 : 2 }) + ' ' + unit;
}
export class Transit {
  reset(scope) {
    this.scope = scope;
    this.override = null;
    this.previous = null;
    this.origin = null;
    this.dest = null;
    this.calls = new Set();
    this.hold = false;
    this.reason = '';
  }
  read(q, scope, auto, land, now) {
    if (this.scope !== scope || !q || (this.previous && now - this.at > 2500)) this.reset(scope);
    const prev = this.previous,
      state = q?.state,
      events = [];
    const call = (id) => {
      if (!this.calls.has(id)) {
        events.push(id);
        this.calls.add(id);
      }
    };
    const dest = q?.destination?.id || q?.destination?.display_name;
    const changed = dest && this.dest && dest !== this.dest;
    if (!q || (!active(state) && state !== 'COOLDOWN')) {
      if (this.hold || active(prev?.state)) this.override = null;
      this.hold = false;
      this.origin = null;
      this.dest = null;
      this.calls.clear();
    }
    if (active(state)) {
      if (changed || !active(prev?.state)) {
        this.calls.clear();
        this.origin = null;
        this.reason = '';
        if (changed || prev?.state === 'COOLDOWN') this.override = null;
      }
      this.hold = true;
      if (dest) this.dest = dest;
      if (state === 'ALIGNING' && prev?.state === 'ALIGNING' && !changed) {
        for (const [k, id] of [
          ['spool_ratio', 'qtready'],
          ['calibration_ratio', 'calibrated'],
        ]) {
          if (q[k] === 1 && ratio(prev[k]) && prev[k] < 1) call(id);
        }
      }
      if (travel(state)) {
        if (valid(q.remaining_distance_m) && (this.origin == null || q.remaining_distance_m > this.origin))
          this.origin = q.remaining_distance_m;
        if (
          !changed &&
          travel(prev?.state) &&
          prev.eta_seconds > 30 &&
          valid(q.eta_seconds) &&
          q.eta_seconds <= 30 &&
          q.eta_seconds > 25
        )
          call('arrival');
      }
    }
    if (['COOLDOWN', 'IDLE', 'OFF'].includes(state) && travel(prev?.state) && !changed) {
      const early =
        valid(prev.eta_seconds) && prev.eta_seconds > 8 && prev.eta_seconds - (now - this.at) / 1000 > 7;
      this.reason = early ? 'Early exit · estimated' : '';
      if (early) call('interrupted');
      else if (state === 'COOLDOWN') call('cooldown');
    }
    if (!q || (!travel(prev?.state) && state !== 'COOLDOWN')) this.reason = '';
    this.previous = q ? { ...q } : null;
    this.at = now;
    return {
      visible: !!q && !land && (this.override ?? (auto && this.hold)),
      events,
      progress:
        travel(state) && this.origin > 0 && valid(q.remaining_distance_m)
          ? 1 - q.remaining_distance_m / this.origin
          : null,
      reason: this.reason,
    };
  }
}
function bar(label, value) {
  if (!ratio(value)) return '';
  return `<div class="qt-gauge"><span>${label}</span><b>${esc(fuelPercent(value))}</b><div><i style="width:${value * 100}%"></i></div></div>`;
}
function stat(label, value, large = false) {
  return value == null || value === ''
    ? ''
    : `<div class="qt-stat ${large ? 'big' : ''}"><span>${label}</span><strong>${esc(value)}</strong></div>`;
}
export function transitPanels(s) {
  const v = s.frame.vehicle.state,
    q = v.quantum_travel,
    mode = v.master_mode,
    actor = s.frame.actor?.state,
    route = q.destination?.display_name,
    moving = travel(q.state),
    timer = duration(q.eta_seconds),
    remaining = distance(q.remaining_distance_m);
  const destinationMark =
    moving && route
      ? `<svg viewBox="0 0 580 210" class="nav-projection" aria-hidden="true">
 <g stroke="currentColor" fill="none" stroke-width="1.25">
 <path d="M14 106h552M140 62h300M140 150h300" opacity=".34" stroke-dasharray="2 6"/>
 <g transform="translate(290 105) rotate(-18)">
 <ellipse rx="204" ry="53" stroke-dasharray="6 4" opacity=".5"/><ellipse rx="180" ry="42" opacity=".72"/>
 <circle r="84" fill="currentColor" fill-opacity=".044"/>
 <g opacity=".52"><ellipse rx="37" ry="84"/><ellipse rx="65" ry="84"/><ellipse rx="84" ry="27"/><ellipse rx="84" ry="56"/><path d="M0 -84V84M-84 0H84"/></g>
 <circle r="5" cx="180" fill="currentColor"/>
 </g><path stroke-width="3" d="M32 98v16M548 98v16M43 102v8M537 102v8"/>
 </g></svg>`
      : '';
  const left = `<div class="qt-card"><h2>Quantum drive</h2>${destinationMark}
 ${stat('Destination', route, true)}${stat('Master mode', mode?.mode)}${stat('Mode transition', mode?.spooled == null ? null : mode.spooled ? 'Complete' : 'In progress')}
 ${!moving ? bar('Spool', q.spool_ratio) + bar('Calibration', q.calibration_ratio) : ''}</div>`;
  const right = `<div class="qt-card"><h2>Journey</h2>${moving ? stat('Time remaining', timer, true) + stat('Distance remaining', remaining) : ''}
 ${bar('Quantum fuel', v.flight?.instruments?.quantum_fuel)}
 ${stat('Current objective', actor?.tracked_contract?.details?.current_objective?.text)}
 <button data-open="log">Flight log</button></div>`;
  const state =
    { TRAVELING: 'In transit', ALIGNING: 'Aligning', IDLE: 'Idle', OFF: 'Offline', COOLDOWN: 'Cooling down' }[
      q.state
    ] || 'Waiting for drive';
  return {
    left,
    right,
    strip: `<div class="qt-footer"><strong>${state}</strong>${bar('Observed leg', s.trip.progress) || esc(s.trip.reason)}</div>`,
  };
}
export function demoTrip(v, t) {
  const q = v.quantum_travel;
  v.master_mode = { mode: 'NAVIGATION', spooled: t >= 1 };
  v.flight.state.gear = 'RETRACTED';
  v.flight.instruments.atmospheric_density = 0;
  v.flight.instruments.vertical_speed_indicator = 0;
  q.state = t < 8 ? 'ALIGNING' : t < 46 ? 'TRAVELING' : t < 50 ? 'COOLDOWN' : 'IDLE';
  q.spool_ratio = t < 46 ? Math.min(t / 4, 1) : 0;
  q.calibration_ratio = t < 46 ? Math.max(0, Math.min(1, (t - 2) / 4.5)) : 0;
  if (t < 46) q.destination = { display_name: 'microTech' };
  else delete q.destination;
  if (travel(q.state)) {
    q.eta_seconds = 46 - t;
    q.remaining_distance_m = q.eta_seconds * 124692000;
    v.flight.instruments.quantum_fuel = 0.72 - (t - 8) * 0.002;
  } else {
    delete q.eta_seconds;
    delete q.remaining_distance_m;
  }
  return t < 50;
}
// Two composited planes of streaks behind the hull. No route bearing is inferred.
export function tunnel(el, moving) {
  if (
    moving !== el.classList.contains('moving') &&
    !el.closest('[data-motion="reduced"],[data-effects="reduced"]') &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    el.animate(
      [{ filter: 'brightness(1)' }, { filter: 'brightness(2.8)', offset: 0.28 }, { filter: 'brightness(1)' }],
      { duration: 730 },
    );
  }
  if (!el.childElementCount) {
    const ring = document.createElement('div');
    for (let j = 0; j < 145; j++) {
      const ray = document.createElement('i');
      ray.style.cssText = `transform: rotate(${j * 137.508}deg) translateX(${140 + ((j * 79) % 381)}px);width:${30 + ((j * 23) % 176)}px;opacity:${0.14 + ((j * 53) % 70) / 100}`;
      ring.append(ray);
    }
    el.append(ring, ring.cloneNode(true));
  }
  el.classList.toggle('moving', moving);
}
