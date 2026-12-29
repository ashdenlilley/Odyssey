import { icon } from './graphics.js';
import { thresholds } from './ship-classes.js';
import { approachDefaults } from './approach.js';
import { ranges } from './survival.js';
const classes = { small: 'Small', medium: 'Medium', large: 'Large', xl: 'XL' };
export const viewLabels = {
  side: 'Side',
  perspective: '3D',
  top: 'Top',
  dual: 'Dual',
};
const valid = (value, min, max, base) =>
  Number.isFinite(value) && value >= min && value <= max ? value : base;
const choice = (v, all, base) => (Object.hasOwn(all, v) ? v : base);
const bool = (v, def) => (typeof v === 'boolean' ? v : def);
export const soundGroups = {
  altitude: 'Height calls',
  terrain: 'Terrain',
  systems: 'Ship alerts',
  survival: 'Survival',
  flight: 'Flight & fuel',
  quantum: 'Quantum',
};
export function preferences(obj) {
  const cfg = obj || {};
  const data = {
    checklist: Array.isArray(cfg.checklist)
      ? ['gear', 'lights', 'vtol', 'coupled'].filter((k) => cfg.checklist.includes(k))
      : [...approachDefaults.checklist],
    autoGear: bool(cfg.autoGear, approachDefaults.autoGear),
    autoDescent: bool(cfg.autoDescent, approachDefaults.autoDescent),
    altitude: Math.round(valid(cfg.altitude, 50, 3000, 500)),
    shipClass: choice(cfg.shipClass, classes, 'auto'),
    view: choice(cfg.view, viewLabels, 'perspective'),
    thresholds: {},
    limits: {},
    disabled: Object.keys(ranges).filter((k) => cfg.disabled?.includes?.(k)),
    silent: Object.keys(soundGroups).filter((k) => cfg.silent?.includes?.(k)),
  };
  for (const [key, base] of Object.entries(thresholds)) {
    const t = cfg.thresholds?.[key];
    const c = Math.round(valid(t?.caution, 2, 60, base.caution)),
      u = Math.round(valid(t?.urgent, 1, 59, base.urgent));
    data.thresholds[key] = u < c ? { caution: c, urgent: u } : { ...base };
  }
  for (const [id, [, initial, min, max]] of Object.entries(ranges)) {
    if (initial != null) data.limits[id] = valid(cfg.limits?.[id], min, max, initial);
  }
  return data;
}
function stepper(key, name, value, unit, min, max) {
  const adjust = (n, glyph, limit) =>
    `<button data-adjust-pref="${key}" data-by="${n}" aria-label="${n < 0 ? 'Decrease' : 'Increase'} ${name}" ${limit ? 'disabled' : ''}>${icon(glyph, 22)}</button>`;
  return `<div class="fine-tune">${adjust(-1, 'minus', value <= min)}<output>${value} <small>${unit}</small></output>${adjust(1, 'plus', value >= max)}</div>`;
}
function toggle(key, label, on) {
  return `<button data-pref="${key}" role="switch" aria-checked="${on}"><span>${label}</span><b>${on ? 'On' : 'Off'}</b></button>`;
}
function landingPanel(a) {
  return `<div class="prefs-row">${toggle('autoGear', 'Gear deployed', a.autoGear)}${toggle('autoDescent', 'Sustained descent', a.autoDescent)}
 <div class="limit-row"><span>Below</span>${stepper('altitude', 'Descent altitude', a.altitude, 'm', 50, 3000)}</div></div>
 <div class="toolbar">${Object.entries({ auto: 'Auto class', ...classes })
   .map(
     ([id, label]) =>
       `<button data-class-id="${id}" class="${a.shipClass === id ? 'selected' : ''}">${label}</button>`,
   )
   .join('')}</div>
 <div class="class-times">${Object.entries(classes)
   .map(([id, title]) => {
     const t = a.thresholds[id];
     return `<div class="class-time"><b>${title}</b><span>Caution</span>${stepper(id + '.caution', id + ' caution', t.caution, 's', t.urgent + 1, 60)}<span>Urgent</span>${stepper(id + '.urgent', id + ' urgent', t.urgent, 's', 1, t.caution - 1)}</div>`;
   })
   .join('')}</div>
 <p>LAND is always available in the cockpit. Both automatic triggers can be turned off. Time to ground assumes a steady descent over level ground. The radar only measures below the ship.</p>`;
}
function pilotPanel(a) {
  return `<div class="survival-grid">${Object.entries(ranges)
    .map(
      ([id, [title, initial, min, max, , unit]]) =>
        `<div class="limit-row">${toggle(id, title, !a.disabled.includes(id))}${initial == null ? '' : stepper(id, title, a.limits[id], unit, min, max)}</div>`,
    )
    .join('')}</div>
 <p>On foot and EVA only. Radiation uses the raw game reading. The atmosphere warning means unsafe air outside the suit.</p>`;
}
export function guidancePanel(a, tab) {
  const voice = () => `<div class="voice-list">${Object.entries(soundGroups)
    .map(
      ([id, label]) =>
        `<div class="limit-row">${toggle(id, label, !a.silent.includes(id))}<button data-say="${id}">${icon('sound', 24)} Test</button></div>`,
    )
    .join('')}</div>
 <p>British English · Callouts follow the Audio alerts volume. Urgent warnings can interrupt routine altitude calls. Test plays the example once.</p><div class="toolbar"><button data-open="audio">Audio alerts</button></div>`;
  return `<div class="toolbar">${Object.entries({
    landing: 'Landing',
    survival: 'Pilot survival',
    voice: 'Callouts',
  })
    .map(
      ([id, name]) =>
        `<button data-prefs-tab="${id}" class="${tab === id ? 'selected' : ''}">${name}</button>`,
    )
    .join('')}</div>${tab === 'landing' ? landingPanel(a) : tab === 'voice' ? voice() : pilotPanel(a)}`;
}
export function adjustPref(a, d) {
  if (d.classId) a.shipClass = d.classId;
  if (d.pref) {
    const id = d.pref;
    if (['autoGear', 'autoDescent'].includes(id)) a[id] = !a[id];
    else {
      const list = Object.hasOwn(soundGroups, id) ? 'silent' : 'disabled';
      a[list] = a[list].includes(id) ? a[list].filter((k) => k !== id) : [...a[list], id];
    }
  }
  if (d.adjustPref) {
    const [id, level] = d.adjustPref.split('.');
    const dir = Number(d.by);
    if (level) a.thresholds[id][level] += dir;
    else if (id === 'altitude') a.altitude += dir * 50;
    else a.limits[id] = Number((a.limits[id] + dir * ranges[id][4]).toFixed(2));
  }
  return preferences(a);
}
