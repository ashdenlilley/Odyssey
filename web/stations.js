import { serverBadge, readinessLabel, readyCount, performanceGraphs, weaponInfo } from './systems.js';
import { universeClock, intensity } from './instruments.js';
import { linkBadge } from './link.js';
import { esc, icon } from './graphics.js';
import { masterButton } from './quick.js';
import { sample, words } from './data.js';

// Seat role matters: crew can occupy a seat without controlling a vehicle.
export function station(f) {
  const state = f.actor?.state;
  if (['FRONT_END', 'LOADING'].includes(f.game?.state)) return 'standby';
  if (f.turret || state?.crew_role === 'GUNNER' || state?.operator_mode === 'TURRET') return 'gunner';
  if (f.vehicle?.state) return 'ship';
  if (f.actor) return 'pilot';
  return 'standby';
}
export function preview(mode) {
  const f = sample();
  if (mode === 'ship') return f;
  delete f.vehicle;
  const state = f.actor.state;
  const eva = mode === 'eva';
  const gunner = mode === 'gunner';
  state.locomotion = gunner ? 'SEATED' : eva ? 'EVA' : 'ON_FOOT';
  state.crew_role = gunner ? 'GUNNER' : null;
  state.seat_name = gunner ? 'Dorsal turret' : null;
  state.operator_mode = gunner ? 'TURRET' : null;
  state.location.hierarchy.push({ display_name: eva || gunner ? 'Port Tressler' : 'New Babbage' });
  state.location.armistice_zone = !eva && !gunner;
  state.tracked_contract.details.current_objective.text = 'Investigate the signal near Port Tressler';
  state.tracked_contract.details.ends_at_unix_ms = Date.now() + 2565000;
  f.actor.environment = {
    breathable_atmosphere: !eva,
    external_temperature: eva ? -78 : 18.7,
    ambient_radiation_rate: eva ? 0.02 : 0,
  };
  Object.assign(f.actor.vitals, { gravity: eva ? 0 : 1, pressure: eva ? 0 : 1, intoxication_level: 0 });
  if (gunner) {
    f.turret = { light_amplification: true };
    f.weapons.weapons = f.weapons.weapons
      .slice(0, 4)
      .map((w, i) => ({ ...w, ready_to_fire: i !== 2, is_powered: true, contained_in_preset: i !== 3 }));
  } else delete f.weapons;
  return f;
}

const numeric = (n, sig = 0) =>
  Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: sig }) : null;
const pct = (g) => (g?.max > 0 && Number.isFinite(g.current) ? Math.round((g.current / g.max) * 100) : null);
function value(label, x, unit = '', glyph = '', cls = '') {
  if (x == null || x === '') return '';
  return `<div class="reading ${cls}"><span>${glyph ? icon(glyph, 24) : ''}${label}</span><strong>${esc(x)}${unit ? `<small>${unit}</small>` : ''}</strong></div>`;
}
function band(label, n, mark) {
  if (n == null) return '';
  const status = n <= 15 ? 'critical' : n <= 30 ? 'caution' : '';
  return `<div data-vital="${mark}" class="vital ${status}">${value(label, n, '%', mark)}<i style="--level:${Math.max(0, Math.min(100, n))}%"></i></div>`;
}
function head(title, mark, detail = '') {
  return `<div class="zone-head">${icon(mark, 29)}<h2>${title}</h2>${detail ? `<span>${esc(detail)}</span>` : ''}</div>`;
}
const locator = `<svg class="planet" aria-hidden="true" viewBox="-90 -90 180 180" stroke="currentColor" fill="none" stroke-width="1.35">
  <g transform="rotate(-26)">
    <circle r="72" stroke-dasharray="1 5" opacity=".7"/>
    <circle r="55" fill="currentColor" fill-opacity=".085"/>
    <ellipse rx="26" ry="55"/><ellipse rx="46" ry="55"/>
    <path d="M-55 0h110M0-55V55M-49-25H49M-49 25H49M-34-43H34M-34 43H34" opacity=".72"/>
    <path d="M-55-12a84 17 0 1 0 110 0" stroke-width="2.6"/><circle cx="71" cy="9" r="5" fill="currentColor"/>
  </g>
</svg>`;
function environment(f) {
  const v = f.actor?.vitals,
    a = f.actor?.state,
    e = f.actor?.environment,
    loc = a?.location;
  const places = (loc?.hierarchy || []).map((l) => l.display_name).filter(Boolean);
  const here = places.pop();
  const breathable = e?.breathable_atmosphere;
  const atmosphere =
    breathable == null
      ? ''
      : `<div class="atmos ${breathable ? 'safe' : 'caution'}">${icon(breathable ? 'check' : 'warning', 27)}${breathable ? 'Breathable atmosphere' : 'Unbreathable atmosphere'}</div>`;
  const readings =
    value('External temp', numeric(e?.external_temperature, 1), '°C', 'heat') +
    value('Pressure', numeric(v?.pressure, 3), 'atm', 'pressure') +
    value('Gravity', numeric(v?.gravity, 3), 'G', 'gravity_generators') +
    value('Radiation rate', numeric(e?.ambient_radiation_rate, 5), '', 'radiation');
  return (
    head('Environment', 'map') +
    (here
      ? `<div class="where ${here.length > 19 || places.join('/').length > 44 ? 'compact' : ''}">${locator}<div><span>${places.map(esc).join('　/　')}</span><strong>${esc(here)}</strong></div></div>`
      : '') +
    atmosphere +
    (readings ? `<div class="field-grid">${readings}</div>` : '') +
    (!here && !readings && !atmosphere ? '<p class="vacant">Awaiting local conditions</p>' : '')
  );
}

export function vitals(v) {
  if (!v) return '';
  const left =
    band('Health', pct(v.health), 'health') +
    band('Blood oxygen', pct(v.oxygen), 'lungs') +
    value('Heart rate', numeric(v.heart_rate), 'BPM', 'life_support') +
    value('Core temp', numeric(v.body_temperature?.current, 1), '°C', 'heat');
  const right =
    band('Hydration', pct(v.thirst), 'drop') +
    band('Nutrition', pct(v.hunger), 'food') +
    value(
      'Intoxication',
      ['Sober', 'Mild', 'Intoxicated', 'Overdose'][v.intoxication_level],
      '',
      'med',
      v.intoxication_level > 1 ? 'caution intox' : '',
    );
  return `<div>${left}</div><div>${right}</div>`;
}
function countdown(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return parts.map((s) => String(s).padStart(2, '0')).join(':');
}
function mission(f) {
  const a = f.actor?.state,
    loc = a?.location;
  const d = a?.tracked_contract?.details;
  const timer = d?.ends_at_unix_ms
    ? countdown(Number(d.ends_at_unix_ms) - (Number(f.header?.game_time_unix_ms) || Date.now()))
    : '';
  const stats =
    value('Balance', numeric(a?.uec_balance), 'aUEC', 'credits') +
    value('CrimeStat', numeric(a?.crime_stat), '', 'shields', a?.crime_stat > 0 ? 'caution' : '') +
    value(
      'Jurisdiction',
      loc?.jurisdiction?.display_name,
      '',
      'cs',
      loc?.jurisdiction?.display_name?.length > 15 ? 'compact' : '',
    ) +
    value(
      'Armistice',
      loc?.armistice_zone == null ? null : loc.armistice_zone ? 'Active' : 'Outside',
      '',
      'lock',
      loc?.armistice_zone ? 'safe' : '',
    );
  const progress =
    d?.objectives_total > 0
      ? `<div class="progress"><span>Objectives</span><progress max="${Number(d.objectives_total)}" value="${Number(d.objectives_completed) || 0}"></progress><b>${esc(d.objectives_completed)} / ${esc(d.objectives_total)}</b></div>`
      : '';
  return (
    head('Tracked contract', 'contract', timer) +
    (d
      ? `<div class="scroll contract-info ${d.title?.length > 32 || d.current_objective?.text?.length > 83 ? 'compact' : ''}">${d.giver_name ? `<span>${esc(d.giver_name)}</span>` : ''}<strong>${esc(d.title)}</strong>${d.current_objective?.text ? `<p>${icon('quantum', 25)}${esc(d.current_objective.text)}</p>` : ''}</div>${progress}`
      : `<p class="vacant">${a?.tracked_contract ? 'Loading contract details' : 'No tracked contract'}</p>`) +
    (stats ? `<div class="field-grid law">${stats}</div>` : '')
  );
}
function loadout(f) {
  const w = f.weapons;
  const list = w?.weapons || [];
  const ready = readyCount(list);
  return (
    head('Turret weapons', 'weapons', ready) +
    (w?.preset_name ? `<div class="preset">${esc(w.preset_name)}</div>` : '') +
    (list.length
      ? `<div class="scroll mounts">${list
          .map((gun, i) => {
            const { name, size } = weaponInfo(gun.name);
            const details = [size, gun.contained_in_preset && 'In preset'].filter(Boolean).join(' · ');
            return `<div><span>${String(i + 1).padStart(2, '0')}</span><strong>${esc(name)}${details ? `<small>${details}</small>` : ''}</strong>${readinessLabel(gun)}</div>`;
          })
          .join('')}</div>`
      : '<p class="vacant">No weapon telemetry</p>') +
    `<div class="field-grid">${(w?.countermeasures || []).map((c) => value(esc(c.type), numeric(c.amount), '', c.type === 'NOISE' ? 'noise' : 'decoy')).join('')}</div>`
  );
}
function turret(f) {
  const a = f.actor?.state,
    settings = f.weapons?.settings;
  const on = (b) => (b == null ? null : b ? 'On' : 'Off');
  const readings =
    value('Light amp', on(f.turret?.light_amplification), '', 'lights') +
    value('Gimbal lock', on(settings?.gimbals_locked), '', 'lock') +
    value('Staggered fire', on(settings?.staggered_fire), '', 'weapons') +
    value('Magnified UI', on(settings?.magnified_ui), '', 'cross') +
    value(
      'Operator',
      a?.operator_mode && a.operator_mode !== 'TURRET' ? words(a.operator_mode) : null,
      '',
      'sensors',
    ) +
    value(
      'Firing solution',
      settings?.use_lag_pips == null ? null : settings.use_lag_pips ? 'Lag' : 'Lead',
      '',
      'cs',
    ) +
    value(
      'Vehicle health',
      f.vehicle?.state?.health == null ? null : Math.round(f.vehicle.state.health * 100),
      '%',
      'hull',
    ) +
    value(
      'Shield',
      f.vehicle?.state?.shields?.level == null ? null : Math.round(f.vehicle.state.shields.level * 100),
      '%',
      'shields',
    );
  return (
    head('Gunner station', 'cross') +
    (a?.seat_name ? `<div class="preset">${esc(a.seat_name)}</div>` : '') +
    (readings
      ? `<div class="field-grid turret-info">${readings}</div>`
      : '<p class="vacant">Awaiting station readings</p>')
  );
}
export function away(s) {
  const f = s.frame;
  const a = f.actor?.state,
    gunner = s.station === 'gunner';
  const role = gunner ? 'Gunner' : a?.locomotion ? words(a.locomotion) : 'Pilot';
  return {
    toolbar: `<button data-open="link" class="${s.demo ? 'caution' : s.connected ? 'online' : ''}">${linkBadge(s)}</button>
    <div class="identity">${icon(gunner ? 'cross' : 'pilot', 30)}<b>${esc(a?.player_name || (gunner ? 'Crew' : 'Pilot'))}</b><span>${esc(role)}</span></div>
    <div class="field-actions">${gunner ? masterButton(s) : ''}${serverBadge(f, true)}<button data-industry aria-label="Industry">IND</button><button data-open="log">LOG</button><button data-open="shortcuts">${icon('keyboard')} QCK</button><button data-open="settings" aria-label="Settings">${icon('gear')}</button></div>`,
    left: gunner ? loadout(f) : environment(f),
    center: vitals(f.actor?.vitals),
    right: gunner ? turret(f) : mission(f),
  };
}

export function performancePanel(f, diagnosis) {
  const d = f.game?.debug,
    n = d?.network,
    v = d?.vram,
    t = d?.server;
  const values = [
    ['Analysis', diagnosis],
    ['Universe time', universeClock(f)],
    ['Stick shaker', intensity(f.force_feedback?.stick_shaker)],
    ['Gun recoil', intensity(f.force_feedback?.gunfire)],
    ['Session', f.game?.game_mode],
    ['VRAM used', numeric(v?.used_mb), 'MiB'],
    ['VRAM budget', numeric(v?.budget_mb), 'MiB'],
    ['Frame', numeric(d?.frame_time_ms, 2), 'ms'],
    ['Main thread', numeric(d?.main_thread_ms, 2), 'ms'],
    ['GPU', numeric(d?.gpu_ms, 2), 'ms'],
    ['Render', numeric(d?.render_thread_ms, 2), 'ms'],
    ['Server hitches', numeric(t?.hitch_count)],
    ['Server min', numeric(t?.min_frame_time_ms, 2), 'ms'],
    ['Server max', numeric(t?.max_frame_time_ms, 2), 'ms'],
    ['Inbound', numeric(n?.bits_per_second_in), 'bit/s'],
    ['Outbound', numeric(n?.bits_per_second_out), 'bit/s'],
    ['Shard', d?.shard_name || d?.shard_id],
  ];
  return (
    performanceGraphs(f, true) + `<div class="field-grid">${values.map((v) => value(...v)).join('')}</div>`
  );
}

// Action names are offered only when the current game session advertises them.
export function shortcuts(s) {
  const list = [
    ['star_map', 'Star map', 'map'],
    ['mobiglas', 'mobiGlas', 'display'],
    ['toggle_flashlight', 'Flashlight', 'lights'],
    ['visor_wipe', 'Wipe visor', 'pilot'],
  ];
  if (s.station === 'gunner')
    list.push(
      ['gimbal', 'Gimbal lock', 'lock'],
      ['staggered_fire', 'Staggered fire', 'weapons'],
      ['flight_light_amplification', 'Light amp', 'sensors'],
      ['magnified_ui', 'Magnified UI', 'cross'],
    );
  const shown = list.filter(([action]) => s.demo || s.available(action));
  return (
    (shown.length
      ? `<div class="away-pad">${shown.map(([id, label, glyph]) => `<button data-action="${id}">${icon(glyph, 30)}${label}</button>`).join('')}</div>`
      : '<p>No matching shortcuts in this session.</p>') +
    (s.demo
      ? '<p>Demo · Game inputs disabled</p>'
      : s.enabled
        ? ''
        : '<p>Enable SDK actions in Telemetry to send the available direct commands.</p><div class="toolbar"><button data-open="link">Telemetry</button></div>')
  );
}
