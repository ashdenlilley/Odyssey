import { esc, icon } from './graphics.js';
import { compass, fuelPercent } from './instruments.js';

const finite = Number.isFinite;
const formats = [0, 1, 2].map(
  (maximumFractionDigits) => new Intl.NumberFormat('en-US', { maximumFractionDigits }),
);
const num = (v, digits = 0) => (finite(v) ? formats[digits].format(v) : null);
export function duration(ms) {
  const n = Math.floor(ms / 1000);
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
    .map((v) => String(v).padStart(2, '0'))
    .join(':');
}
const net = (v) => (finite(v) ? (v > 0 ? '+' : '') + num(v) : null);
const rate = (v) => (v > 0 && v < 0.001 ? '<0.1' : num(v * 100, 1));
function value(label, v, unit = '') {
  return v == null ? '' : `<div><span>${label}</span><strong>${esc(v)}<small>${unit}</small></strong></div>`;
}

function overview(log) {
  const [scale, unit] = log.speed >= 1e6 ? [1e6, 'Mm/s'] : log.speed >= 1e4 ? [1000, 'km/s'] : [1, 'm/s'];
  return (
    value('At controls', log.flights.length ? duration(log.aboard) : null) +
    value('Peak speed', num(log.speed / scale, scale === 1 ? 0 : 1), unit) +
    value('Peak load', num(log.g, 1), 'G') +
    value('Net balance', net(log.net), 'aUEC')
  );
}

const events = (log, samples, compact = false) => {
  const items = compact ? log.events.slice(0, 4) : log.events;
  const start = samples?.[0]?.time,
    end = samples?.at(-1)?.time;
  return (
    items
      .map((e) => {
        const seek = e.time >= start && e.time <= end;
        const tag = seek ? 'button' : 'div';
        const mark = /^[a-z]+$/.test(e.kind) ? e.kind : 'contract';
        const label = duration(e.time - log.begin);
        return `<${tag} class="log-entry" data-mark="${esc(mark)}"${seek ? ` data-log="event" data-time="${Number(e.time)}" aria-label="Review ${esc(e.label)} at ${label}"` : ''}>
      ${icon(mark, 25)}<div><b>${esc(e.label)}</b>${e.detail ? `<span>${esc(e.detail)}</span>` : ''}</div>
      <time>${label}</time>${seek ? icon('right', 20) : ''}</${tag}>`;
      })
      .join('') || '<p>Waiting for session events</p>'
  );
};

export function logPanel(r, s) {
  return `<div class="log-mini">
    <div class="log-title">${icon('contract', 29)}${s.demo ? 'Demo' : 'Session'} log
      <button class="outline" data-open="log">Debrief &amp; replay ${icon('right', 25)}</button></div>
    <div class="log-stats">${overview(r.log)}</div>
    <div class="scroll log-events">${events(r.log, null, true)}</div>
  </div>`;
}

function usage(log) {
  return (
    value('H₂ used', finite(log.hydrogen) ? rate(log.hydrogen) : null, '%') +
    value('QT used', finite(log.quantum) ? rate(log.quantum) : null, '%') +
    value('Jumps', log.jumps || null) +
    value('Landings', log.landings || null) +
    value('Shield breaks', log.breaks) +
    value('Hull lost', finite(log.damage) ? rate(log.damage) : null, '%') +
    value('Decoys', log.DECOY) +
    value('Noise', log.NOISE) +
    value('Downed', log.ACTOR_DOWNED) +
    value('Deaths', log.ACTOR_DEAD) +
    value('Respawns', log.ACTOR_RESPAWN)
  );
}

const dateStamp = (t) =>
  new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
function flights(log) {
  const single = log.flights.length === 1;
  return log.flights
    .map((leg) => {
      const path =
        leg.origin && leg.lastPlace !== leg.origin ? leg.origin + ' → ' + leg.lastPlace : leg.origin;
      const details = [
        path,
        !single && finite(leg.speed) && num(leg.speed) + ' m/s',
        !single && finite(leg.g) && num(leg.g, 1) + ' G',
        !single && leg.landings && num(leg.landings) + ' landed',
      ]
        .filter(Boolean)
        .join(' · ');
      return `<div class="log-ship">
      <strong>${esc(leg.name)}</strong>${single ? '' : '<time>' + duration(leg.aboard) + '</time>'}
      ${details ? '<div>' + esc(details) + '</div>' : ''}</div>`;
    })
    .join('');
}

function summary(r, s, log) {
  const saved = r.archive.filter((x) => x.started !== r.log.started);
  const chosen = r.selected;
  const history = r.history
    ? `<div class="scroll log-history">
    <button class="${!chosen ? 'selected' : ''}" data-log="session">Current session</button>
    ${saved.map((x) => `<button class="${chosen === x ? 'selected' : ''}" data-log="session" data-time="${Number(x.started)}">${dateStamp(x.started)} <span>${esc(x.flights[0]?.name || 'On foot')}</span></button>`).join('') || '<p>No earlier sessions saved on this device</p>'}</div>`
    : `<div class="scroll log-overview">
        <div class="log-stats">${overview(log)}${chosen ? '' : value('H₂ burn', r.burnRate) + value('H₂ estimate', r.endurance)}${usage(log)}</div>
        ${chosen ? '' : flights(log)}
      </div>`;
  return `<div class="log-block">
    <div class="log-title">${chosen ? dateStamp(log.started) : s.demo ? 'Demo session' : 'Session'}
      <button data-log="history" class="${r.history ? 'selected' : ''}">${r.history ? 'Summary' : 'History'} ${icon('right', 21)}</button></div>
    ${history}
    <p>${r.storageError ? 'Could not update local storage' : r.persist ? 'Saves up to 12 live summaries locally' : 'Session only · Replay stays in memory'}</p>
    <div class="log-storage">
      <button data-log="store" aria-pressed="${r.persist}" class="${r.persist ? 'selected' : ''}">${r.persist ? 'Saving on' : 'Save locally'}</button>
      ${r.archive.length ? `<button data-log="erase">${r.confirm ? 'Confirm clear' : 'Clear saved'}</button>` : ''}
    </div>
  </div>`;
}

const metrics = [
  ['velocity', 'Speed', 'm/s', (v) => num(v, 0)],
  ['g', 'Load', 'G', (v) => num(v, 1)],
  ['agl', 'Height', 'm', (v) => num(v, 1)],
  ['vertical', 'VSI', 'm/s', (v) => num(v, 1)],
  ['shield', 'Shields', '', fuelPercent],
  ['hull', 'Hull', '', fuelPercent],
  ['hydrogen', 'Hydrogen', '', fuelPercent],
  ['quantum', 'Quantum', '', fuelPercent],
  ['heading', 'Heading', '°', compass],
  ['health', 'Health', '', fuelPercent],
  ['fps', 'Client', 'FPS', (v) => num(v)],
  ['ping', 'Latency', 'ms', (v) => num(v)],
  ['server', 'Server', 'FPS', (v) => num(v, 1)],
  ['loss', 'Loss', '%', (v) => num(v, 2)],
];

function chart(points, metric, position) {
  const [key, label, unit, format] = metric;
  let top = -Infinity,
    bottom = Infinity;
  for (const p of points)
    if (finite(p[key])) {
      top = Math.max(top, p[key]);
      bottom = Math.min(bottom, p[key]);
    }
  if (top === -Infinity) return '';
  if (top === bottom) bottom = Math.min(top, 0);
  const width = 900,
    height = 126;
  const start = points[0].time,
    span = points.at(-1).time - start;
  const x = (ms) => (((ms - start) * width) / (span || 1)).toFixed(1);
  const y = (v) => (((top - v) * height) / (top - bottom || 1)).toFixed(1);
  let line = '',
    prev;
  for (const p of points) {
    if (!finite(p[key])) {
      prev = null;
      continue;
    }
    const gap = !prev || p.seat !== prev.seat || p.time - prev.time > 3000;
    line += (gap ? 'M' : 'L') + x(p.time) + ' ' + y(p[key]);
    prev = p;
  }
  return `<div class="log-chart"><div><span>${esc(format(top))}</span><b>${label}${unit ? ' · ' + unit : ''}</b><span>${esc(format(bottom))}</span></div>
    <svg viewBox="-9 -9 918 144" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 0H900M0 63H900M0 126H900M225 0V126M450 0V126M675 0V126" stroke="var(--dull)" stroke-dasharray="5 6"/>
      <path d="${line}" stroke="var(--ice)" fill="none" stroke-width="3" stroke-linejoin="round" class="log-trace"/>
      <path d="M${x(position.time)} 0V126" stroke="var(--white)" stroke-width="2"/>
      ${finite(position[key]) ? `<circle cx="${x(position.time)}" cy="${y(position[key])}" r="6" fill="var(--white)" stroke="var(--ice)" stroke-width="2"/>` : ''}
    </svg></div>`;
}

function replay(r, s) {
  const points = r.clip || r.samples;
  if (!points.length) return '<div class="log-block log-empty">Waiting for telemetry</div>';
  const start = points[0].time,
    end = points.at(-1).time;
  const pos = r.clip ? r.cursor : end;
  let i = points.length - 1;
  while (i > 0 && points[i].time > pos) i--;
  const sample = points[i];
  const available = metrics.filter(([key]) => finite(sample[key]));
  const metric = available.find((m) => m[0] === r.channel) || available[0];
  const state = r.clip ? (r.timer ? 'Replay' : 'Paused') : s.demo ? 'Demo' : 'Live';
  return `<div class="log-block log-monitor">
    <div class="log-title"><b class="log-mode" data-state="${state}">${state}</b><span>${esc([sample.seat, sample.place].filter(Boolean).join(' · '))}</span>
      <time>${duration(sample.time - r.log.begin)}</time></div>
    ${metric ? chart(points, metric, sample) : '<p>No numeric signals</p>'}
    <div class="log-measures scroll">${available
      .map(
        ([key, label, unit, format]) =>
          `<button data-log="channel" data-channel="${key}" class="${metric[0] === key ? 'selected' : ''}">${value(label, format(sample[key]), unit)}</button>`,
      )
      .join('')}</div>
    <div class="log-transport">
      <button data-log="play" ${end === start ? 'disabled' : ''}>${r.timer ? 'Pause' : 'Play'}</button>
      <input type="range" min="0" max="${Math.round(end - start)}" value="${Math.round(pos - start)}" id="log-position" aria-label="Seek through recorded telemetry" ${end === start ? 'disabled' : ''}>
      <time>${pos < end ? '−' : ''}${((end - pos) / 1000).toFixed(1)} s</time>
      <button data-log="live" ${!r.clip ? 'disabled' : ''}>Latest</button>
    </div>
  </div>`;
}

export function logModal(r, s) {
  const log = r.selected || r.log;
  const list = r.clipEvents ? { ...log, events: r.clipEvents } : log;
  const archived = r.selected
    ? `<div class="log-block">
    <div class="log-title">Saved summary<button data-log="session">Current session ${icon('right', 22)}</button></div>
    <p>Only session summaries are saved. Replay is available during the current session.</p>
    <div class="scroll">${flights(log) || '<p>No flights in this session</p>'}</div></div>`
    : null;
  const span = r.samples.length ? Math.round((r.samples.at(-1).time - r.samples[0].time) / 1000) : 0;
  return (
    summary(r, s, log) +
    (archived || replay(r, s)) +
    `<div class="log-block">
    <div class="log-title">${icon('contract', 28)}Event log<small>${r.selected ? 'Saved' : r.clip ? 'Read-only replay' : 'Replay · ' + span + ' s'}</small></div>
    <div class="scroll log-events">${events(list, r.selected ? null : r.clip || r.samples)}</div></div>`
  );
}
