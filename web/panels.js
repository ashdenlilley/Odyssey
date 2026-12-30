import { readinessLabel, readyCount, performanceGraphs, weaponInfo } from './systems.js';
import { pipAction } from './allocations.js';
import { power, powerState, withDemoPower } from './power.js';
export { withDemoPower };
import { compass, fuelPercent, universeClock, intensity } from './instruments.js';
import { charges } from './combat.js';
import { quick, commands, liveState } from './quick.js';
import { esc, icon, meter, faces, pct, damage } from './graphics.js';
import { actions, words } from './data.js';

const accessIds = ['doors', 'lock', 'ports'];
const accessActions = new Map(accessIds.map((id) => [actions[id], id]));
export const pages = [
  'Power Management',
  'Self Status',
  'Target Status',
  'Shields',
  'Weapon Config',
  'Configuration',
  'IFCS',
  'Diagnostics',
  'Communications',
  'Scanning',
  'Flight',
  'Quantum Travel',
  'Pilot Vitals',
  'Navigation',
  'Contract',
  'Performance',
  'QCK',
  'Controls',
  'LOG',
  'Off',
];

const config = {
  Vehicle: [
    ['gear', 'Landing gear'],
    ['vtol', 'VTOL'],
    ['lights', 'Exterior lights'],
    ...accessIds.map((id) => [id, commands[id][0]]),
  ],
  HUD: [
    ['advanced_hud_enabled_scm', 'Advanced HUD · SCM'],
    ['advanced_hud_enabled_nav', 'Advanced HUD · NAV'],
    ['advanced_hud_labels', 'Advanced labels'],
    ['course_prediction', 'Course prediction'],
    ['flight_light_amplification', 'Light amplification'],
  ],
  Gunnery: [
    ['precision_lines', 'Show precision lines'],
    ['use_lag_pips', 'Use lag pips'],
    ['use_fading_pips', 'Fade pips'],
    ['use_single_pips', 'Use single pips'],
    ['staggered_fire', 'Staggered fire'],
    ['gimbal', 'Gimbal lock'],
    ['magnified_ui', 'Magnified UI'],
    ['fallback_convergence_distance', 'Fallback convergence'],
  ],
};
const ifcs = [
  ['coupled', 'Coupled'],
  ['g_safe', 'G-safe'],
  ['esp', 'ESP'],
  ['cruise', 'Cruise control'],
  ['speed_limiter', 'Speed limiter'],
  ['gravity_compensation', 'Gravity compensation'],
  ['proximity_assist', 'Proximity assist'],
  ['wind_compensation', 'Wind compensation'],
  ['stability', 'Stability'],
  ['core', 'IFCS core'],
  ['command_behaviour', 'Command mode'],
  ['proximity_assist_landing', 'Landing proximity assist'],
  ['spacebreak_enables_boost', 'Spacebrake uses boost'],
  ['g_safe_disabled_by_boost', 'Disable G-safe on boost'],
];
const annunciatorSystems = {
  pwr: 'power',
  wpn: 'weapons',
  thr: 'engines',
  shld: 'shields',
  cool: 'coolers',
  radr: 'sensors',
};
// The SDK sends power toggles separately from the warning panel. A warning
// always wins. An ordinary lamp follows the corresponding physical switch.
function lamp(v, key) {
  const raw = v.annunciators[key];
  if (raw !== 'NOMINAL' && raw !== 'OFF') return raw;
  const on = powerState(v.power, annunciatorSystems[key]);
  return on == null ? raw : on ? 'NOMINAL' : 'OFF';
}
export const switches = {
  gear: ['flight.state.gear', 'DEPLOYED', 'RETRACTED'],
  vtol: ['flight.state.vtol', 'DEPLOYED', 'RETRACTED'],
  lights: ['lights_enabled'],
  doors: ['doors.open_state', 'OPENED', 'CLOSED'],
  lock: ['doors.lock_state', 'LOCKED', 'UNLOCKED'],
};
const choose = (a, b) => (a == null ? null : a === b);

function property(v, key) {
  return key.split('.').reduce((o, k) => o?.[k], v);
}
function headline(text) {
  return `<div class="headline">${esc(text)}</div>`;
}
function empty(text, extra = '') {
  return `<div class="empty"><span>${esc(text)}</span>${extra}</div>`;
}
function stats(rows, scroll = true) {
  const list = rows.filter(([_, v]) => v != null && v !== '');
  if (!list.length) return '';
  return `<div class="${scroll ? 'scroll ' : ''}stats">${list
    .map(
      ([label, value, unit]) =>
        `<div class="stat"><span>${esc(label)}</span><strong>${esc(words(value))} ${unit ? `<small>${esc(unit)}</small>` : ''}</strong></div>`,
    )
    .join('')}</div>`;
}
function fmt(v, n = 0) {
  return Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: n }) : null;
}
function percent(v) {
  return v == null ? null : pct(v);
}
function rule(v) {
  return v == null ? null : v ? 'On' : 'Off';
}
function actionButton(id, label, s) {
  if (!s.available(id)) return '';
  return `<button class="outline" data-action="${esc(id)}">${esc(label)}</button>`;
}
function settings(s, side) {
  const v = s.frame.vehicle?.state,
    f = v?.flight?.settings,
    g = s.frame.weapons?.settings;
  const tabs = side.page === 'IFCS' ? ['IFCS'] : Object.keys(config);
  const rowsFor = (tab) =>
    (config[tab] || ifcs)
      .map(([id, name]) => {
        let state,
          detail = '',
          readOnly = false;
        if (tab === 'Vehicle') {
          // Missing readings must never look like a closed door or a locked port.
          if (
            accessIds.includes(id) &&
            !['OPENED', 'CLOSED', 'LOCKED', 'UNLOCKED'].includes(liveState(s, id))
          ) {
            return s.demo || s.available(id)
              ? `<button class="switch-row" data-toggle="${id}">${icon('arrow', 21)}<span>${name}</span><small class="toggle-action">Toggle</small></button>`
              : '';
          }
          const [key, on] = switches[id];
          const value = property(v, key);
          if (value === 'UNSPECIFIED') return '';
          if (on && value != null) detail = words(value);
          const moving = ['DEPLOYING', 'RETRACTING'].includes(value);
          readOnly = moving;
          state = moving ? 'mixed' : on ? choose(value, on) : value;
        } else if (tab === 'Gunnery') state = g?.[id === 'gimbal' ? 'gimbals_locked' : id];
        else if (tab === 'IFCS') {
          const flag = f?.['ifcs_' + (id === 'cruise' ? 'cruise_mode' : id)];
          readOnly = flag?.enabled === false;
          state = typeof flag === 'boolean' ? flag : flag?.active;
        } else state = f?.[id];
        if (typeof state !== 'boolean' && state !== 'mixed') return '';
        return `<button class="switch-row" data-toggle="${id}" role="switch" aria-checked="${state}" ${readOnly || (!s.demo && !s.available(id)) ? 'disabled' : ''}>
      ${icon('arrow', 21)}<span>${name} ${detail ? `<small>${esc(detail)}</small>` : ''}</span><i></i></button>`;
      })
      .join('');
  const valid = tabs.filter((t) => rowsFor(t));
  if (!valid.length) return '';
  const tab = valid.includes(side.tab) ? side.tab : valid[0];
  return (
    (valid.length > 1
      ? `<div class="tabs">${valid.map((t) => `<button class="${t === tab ? 'selected' : ''}" data-tab="${t}">${t}</button>`).join('')}</div>`
      : side.page === tab
        ? ''
        : headline(tab)) + `<div class="scroll options" data-scroll="${tab}">${rowsFor(tab)}</div>`
  );
}
export function demoToggle(frame, key) {
  const v = frame.vehicle.state;
  if (switches[key]) {
    const [path, on, off] = switches[key],
      k = path.split('.').pop(),
      obj = path.includes('.') ? property(v, path.slice(0, -k.length - 1)) : v;
    obj[k] = on ? (obj[k] === on ? off : on) : !obj[k];
  } else {
    const f = v.flight.settings,
      g = frame.weapons.settings;
    const setting = f['ifcs_' + (key === 'cruise' ? 'cruise_mode' : key)];
    if (typeof setting === 'boolean') f['ifcs_' + (key === 'cruise' ? 'cruise_mode' : key)] = !setting;
    else if (setting) setting.active = !setting.active;
    else if (key in f) f[key] = !f[key];
    else {
      const id = key === 'gimbal' ? 'gimbals_locked' : key;
      g[id] = !g[id];
    }
  }
}

function weaponConfig(s) {
  const w = s.frame.weapons;
  if (!w) return '';
  const list = w.weapons || [];
  const preset = w.preset_name || (w.preset_index != null ? 'Preset ' + (w.preset_index + 1) : 'Weapons');
  const summary = `<div class="weapon-heading">${icon('weapons', 32)}<strong>${esc(preset)}</strong><span>${readyCount(list)}</span></div>`;
  if (!list.length) return summary + empty('No weapons');
  return (
    summary +
    `<div class="scroll weapons">${list
      .map((gun, i) => {
        const { name, size } = weaponInfo(gun.name);
        const groups =
          s.demo && gun.groups?.length
            ? `<div class="gun-groups">${gun.groups.map((on, j) => `<button class="${on ? 'checked selected' : ''}" data-group="${i},${j}" aria-label="Group ${j + 1}" aria-pressed="${on}">${j + 1}</button>`).join('')}</div>`
            : '';
        const member = gun.contained_in_preset;
        const details = [
          size,
          gun.is_powered == null ? '' : gun.is_powered ? 'Powered' : 'Unpowered',
          groups || member == null ? '' : member ? 'In preset' : 'Outside preset',
          s.demo && Number.isFinite(gun.ammo) ? gun.ammo + ' rounds' : '',
        ]
          .filter(Boolean)
          .join(' · ');
        return `<div class="weapon-row">
      <span class="gun-index">${String(i + 1).padStart(2, '0')}</span>
      <div class="gun-name"><strong>${esc(name)}</strong>${details ? `<small>${details}</small>` : ''}</div>
      ${readinessLabel(gun)}${groups}
      </div>`;
      })
      .join('')}</div>`
  );
}
function status(s, shield) {
  const v = s.frame.vehicle?.state,
    w = s.frame.weapons;
  if (!v) return '';
  const cm = ['DECOY', 'NOISE']
    .map((type) => [type, charges(w, type)?.amount])
    .filter(([, n]) => n != null)
    .map(([type, n]) => type + ' ' + n)
    .join('　');
  const captions = shield
    ? [
        ['Shields', percent(v.shields?.level)],
        ['Hull', percent(v.health)],
      ]
    : [
        [
          'Gimbal',
          w?.settings?.gimbals_locked == null ? null : w.settings.gimbals_locked ? 'Locked' : 'Manual',
        ],
        ['Group', w?.preset_name],
      ];
  return `<div class="self">
    ${faces(v.shields, !shield)}
    <canvas class="echo" width="840" height="538"></canvas>
    ${captions.map(([label, x], i) => (x != null ? `<div class="caption c${i}"><span>${label}</span>${esc(x)}</div>` : '')).join('')}
    ${shield ? '' : `<div class="cm">${cm}</div>`}
    </div>`;
}
function content(s, side) {
  const f = s.frame,
    v = f.vehicle?.state,
    a = f.actor?.state,
    i = v?.flight?.instruments,
    q = v?.quantum_travel,
    t = f.actor?.vitals,
    d = f.game?.debug;
  switch (side.page) {
    case 'Power Management':
      return power(s);
    case 'Configuration':
    case 'IFCS':
      return settings(s, side);
    case 'Weapon Config':
      return weaponConfig(s);
    case 'Self Status':
      return status(s, false);
    case 'Shields':
      return v?.shields ? status(s, true) : '';
    case 'Target Status':
      return empty(
        s.demo ? 'No target' : 'Target data unavailable',
        actionButton('target_next', 'Next target', s),
      );
    case 'Scanning':
      return empty(
        s.demo
          ? 'Ready to scan'
          : a?.operator_mode === 'SCANNING'
            ? 'Scanning mode'
            : 'Scan results unavailable',
        actionButton('scan', 'Scan mode', s) + actionButton('ping', 'Ping', s),
      );
    case 'Communications': {
      if (!s.demo)
        return empty(
          'Contacts unavailable',
          actionButton('landing_request', 'Request landing', s) + actionButton('hail', 'Hail target', s),
        );
      return `<div class="scroll contacts">${[
        'Port Tressler ATC',
        'Nightfall',
        'Kepler_7',
        'Peregrine',
        'Vega',
      ]
        .map(
          (name, i) =>
            `<div class="stat"><span>${icon('arrow', 21)} ${name}</span><button class="outline" data-hail="${i}">${icon('radio')}${f.call === i ? 'End' : 'Hail'}</button></div>`,
        )
        .join('')}</div>`;
    }
    case 'Diagnostics': {
      const parts = {
        pwr: 'Power plant',
        wpn: 'Weapons',
        thr: 'Thrusters',
        shld: 'Shields',
        cool: 'Cooling',
        radr: 'Radar',
        qdrv: 'Quantum drive',
        prox: 'Proximity',
        misl: 'Missile',
        hit: 'Incoming fire',
      };
      return stats([
        ['Vehicle health', percent(v?.health)],
        ...Object.entries(parts).map(([key, name]) => {
          const raw = v?.annunciators?.[key];
          const reported = s.demo && raw ? lamp(v, key) : raw;
          const on = powerState(v?.power, annunciatorSystems[key]);
          return on == null
            ? [name, reported]
            : [name, 'Switch ' + rule(on), reported ? 'Panel ' + words(reported) : ''];
        }),
      ]);
    }
    case 'Flight':
      return stats([
        ['Master mode', v?.master_mode?.mode],
        ['Mode ready', rule(v?.master_mode?.spooled)],
        ['G-safe', rule(v?.flight?.settings?.ifcs_g_safe?.active)],
        ['Operator', a?.operator_mode],
        ['Speed', fmt(i?.speed, 1), 'm/s'],
        ['Heading', compass(i?.heading), '°'],
        ['Altitude', fmt(i?.altitude), 'm'],
        ['Radar altitude', fmt(s.approach?.radar), 'm'],
        ['Vertical speed', fmt(i?.vertical_speed_indicator, 1), 'm/s'],
        ['Boost', percent(i?.boost?.reserves)],
        ['Boost active', rule(i?.boost?.engaged)],
        ['Boost critical', rule(i?.boost?.critical)],
        ['Transformation', v?.flight?.state?.transformation],
        ['G-force', fmt(i?.g_meter?.current, 1), 'G'],
        ['Peak', fmt(i?.g_meter?.max, 1), 'G'],
        ['Hydrogen', fuelPercent(i?.hydrogen_fuel)],
        ['H₂ endurance', s.recorder?.endurance],
        ['H₂ burn', s.recorder?.burnRate],
        ['Quantum fuel', fuelPercent(i?.quantum_fuel)],
        ['Atmosphere', fmt(i?.atmospheric_density, 4), 'kg/m³'],
        ['Density trend', s.densityTrend],
      ]);
    case 'Quantum Travel':
      return (
        (q ? '<button class="expand-qt" data-transit>Expand quantum view</button>' : '') +
        stats([
          ['Quantum fuel', fuelPercent(i?.quantum_fuel)],
          ['Drive', q?.state],
          ['Destination', q?.destination?.display_name],
          ['Spool', percent(q?.spool_ratio)],
          ['Calibration', percent(q?.calibration_ratio)],
          ['Remaining', q?.remaining_distance_m == null ? null : fmt(q.remaining_distance_m / 1000, 1), 'km'],
          ['ETA', fmt(q?.eta_seconds), 's'],
        ])
      );
    case 'Pilot Vitals':
      return stats([
        ['Heart rate', fmt(t?.heart_rate), 'bpm'],
        ...['health', 'oxygen', 'hunger', 'thirst'].map((k) => [
          { oxygen: 'Blood oxygen', hunger: 'Nutrition', thirst: 'Hydration' }[k] || words(k),
          t?.[k]?.max > 0 && Number.isFinite(t[k].current) ? pct(t[k].current / t[k].max) : null,
        ]),
        ['Core temperature', fmt(t?.body_temperature?.current, 1), '°C'],
        ['Gravity', fmt(t?.gravity, 2), 'G'],
        ['Pressure', fmt(t?.pressure, 2), 'atm'],
        ['Outside', fmt(f.actor?.environment?.external_temperature, 1), '°C'],
        [
          'Breathable',
          f.actor?.environment?.breathable_atmosphere == null
            ? null
            : f.actor.environment.breathable_atmosphere
              ? 'Yes'
              : 'No',
        ],
      ]);
    case 'Navigation':
      return stats([
        ...(a?.location?.hierarchy || []).map((l, i) => [i ? 'Region' : 'System', l.display_name]),
        ['Jurisdiction', a?.location?.jurisdiction?.display_name],
        ['Armistice', rule(a?.location?.armistice_zone)],
        ['CrimeStat', a?.crime_stat],
        ['Crew role', a?.crew_role],
        ['Seat', a?.seat_name],
        ['Movement', a?.locomotion],
      ]);
    case 'Contract': {
      const c = a?.tracked_contract?.details;
      return c
        ? stats([
            ['Mission', c.title],
            ['Client', c.giver_name],
            ['Objective', c.current_objective?.text],
            [
              'Progress',
              c.objectives_total > 0 && Number.isFinite(c.objectives_completed)
                ? c.objectives_completed + ' / ' + c.objectives_total
                : null,
            ],
            ['Expires', c.ends_at_unix_ms ? new Date(Number(c.ends_at_unix_ms)).toLocaleString() : null],
            ['Balance', fmt(a?.uec_balance), 'aUEC'],
          ])
        : empty('No tracked contract');
    }
    case 'Performance':
      return (
        '<div class="scroll performance-screen">' +
        performanceGraphs(f) +
        stats(
          [
            ['Analysis', s.recorder?.diagnosis],
            ['Universe time', universeClock(f)],
            ['Stick shaker', intensity(f.force_feedback?.stick_shaker)],
            ['Gun recoil', intensity(f.force_feedback?.gunfire)],
            ['Game state', f.game?.state],
            ['Game mode', f.game?.game_mode],
            ['Frame time', fmt(d?.frame_time_ms, 2), 'ms'],
            ['GPU', fmt(d?.gpu_ms, 2), 'ms'],
            ['VRAM used', fmt(d?.vram?.used_mb), 'MiB'],
            ['Server hitches', fmt(d?.server?.hitch_count)],
            ['Shard', d?.shard_name || d?.shard_id],
          ],
          false,
        ) +
        '</div>'
      );
    case 'LOG':
      return s.recorder.panel(s);
    case 'QCK':
      return quick(s, side);
    case 'Controls': {
      if (s.demo) return empty('Demo · Inputs isolated');
      // Collapse the keyboard and SDK routes for each access toggle. As on
      // QCK, a configured keyboard binding takes priority.
      // Allocation commands need ship-scoped feedback and the reset confirmation.
      const buttons = s.keys.filter((key) => !pipAction(key)).map((key) => [key, 'Key', key]);
      const keyboardCount = buttons.length;
      const shown = new Set(s.keys);
      for (const { name, category } of s.api) {
        const id = accessActions.get(name);
        if (id && shown.has(id)) continue;
        if (id) shown.add(id);
        buttons.push([name, category, id]);
      }
      return buttons.length
        ? `<div class="scroll stats">${buttons
            .map(([name, label, id], i) => {
              const access = accessIds.includes(id);
              const state = access && liveState(s, id);
              const status = state && state !== 'UNSPECIFIED' ? ' · ' + words(state) : '';
              return `<button class="stat" ${i < keyboardCount ? 'data-key' : 'data-api'}="${esc(name)}"><span>${esc(words(label))}</span><strong>${esc(access ? commands[id][0] + status : words(name))}</strong></button>`;
            })
            .join('')}</div>`
        : empty('No controls reported');
    }
  }
}
export function panel(s, side, index) {
  if (side.page === 'Off' && !side.menu)
    return '<button class="wake" data-menu aria-label="Wake display">' + icon('power', 42) + '</button>';
  s = withDemoPower(s);
  const v = s.frame.vehicle?.state;
  const flags = v?.annunciators;
  const legends = (
    index ? ['qdrv', 'radr', 'misl', 'cool', 'hit'] : ['pwr', 'wpn', 'thr', 'shld', 'prox']
  ).filter((k) => flags?.[k]);
  const bar = legends.length
    ? `<div class="annunciators">${legends.map((k) => `<button class="${esc(lamp(v, k))}" data-lamp="${k}" data-page="Diagnostics">${k === 'qdrv' ? 'QTM' : k}</button>`).join('')}</div>`
    : '';
  const choices = s.frame.actor?.vitals
    ? '<button class="outline" data-page="Pilot Vitals">Pilot vitals</button>'
    : '';
  const body = side.menu
    ? `<div class="page-list">${pages.map((p) => `<button class="${p === side.page ? 'selected' : ''}" data-page="${p}">${p}</button>`).join('')}</div>`
    : content(s, side) ||
      empty(s.connected ? 'No data in this seat' : s.demo ? 'No data' : 'Waiting for telemetry', choices);
  return (
    bar +
    `<div class="body" data-screen="${side.menu ? 'menu' : side.page}">${body}</div>
  <footer><button data-step="-1" aria-label="Previous page">${icon('left', 32)}</button>
    <button data-menu data-position="${String(pages.indexOf(side.page) + 1).padStart(2, '0')} / ${pages.length}">${side.menu ? 'Select display' : side.page}${icon(side.menu ? 'close' : 'menu', 24)}</button>
    <button data-step="1" aria-label="Next page">${icon('right', 32)}</button></footer>`
  );
}
