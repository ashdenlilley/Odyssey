import { allocationProfiles } from './allocations.js';
import { commands } from './quick.js';
import { pages } from './panels.js';
import { esc, icon } from './graphics.js';
import { slug, words } from './data.js';

const contexts = {
  COMBAT: ['Weapon Config', 'Shields'],
  MISSILE: ['Weapon Config', 'QCK'],
  SCANNING: ['Scanning', 'Navigation'],
  QUANTUM_NAVIGATION: ['Quantum Travel', 'Navigation'],
  MINING: ['Scanning', 'Power Management'],
  SALVAGE: ['Power Management', 'Diagnostics'],
  REFUEL: ['Flight', 'QCK'],
};
const baseKeys = ['countermeasures', 'noise', 'landing_request', 'gear', 'lights', 'ping'];
const basePages = ['Power Management', 'Configuration', 'Flight', 'QCK', 'Self Status', 'LOG'];
const qualityLevels = ['eco', 'standard', 'high'];
const only = (v, set, base, n) =>
  Array.isArray(v) ? [...new Set(v.filter((k) => set.includes(k)))].slice(0, n) : [...base];
// Keep existing toggle slots and unrelated pins in place. A second legacy
// command for the same toggle frees up one position for a default shortcut.
const previousPins = new Map([
  ['open_doors', 'doors'],
  ['close_doors', 'doors'],
  ['lock_doors', 'lock'],
  ['unlock_doors', 'lock'],
  ['open_ports', 'ports'],
  ['close_ports', 'ports'],
]);
function pinnedKeys(saved) {
  if (!Array.isArray(saved) || saved.length !== 6) return [...baseKeys];
  const used = new Set();
  const slots = saved.map((id) => {
    const key = previousPins.get(id) || id;
    if (!Object.hasOwn(commands, key) || used.has(key) || (key !== id && saved.includes(key))) return null;
    used.add(key);
    return key;
  });
  const fresh = baseKeys.filter((key) => !used.has(key));
  return slots.map((key) => key ?? fresh.shift());
}
export function cockpitOptions(raw = {}) {
  const layouts = Object.create(null);
  for (const [id, item] of Object.entries(raw?.layouts ?? {}).slice(-256)) {
    if (
      !/^[a-z0-9]{1,96}$/.test(id) ||
      !item ||
      !Array.isArray(item.sides) ||
      item.sides.length !== 2 ||
      !item.sides.every((side) => pages.includes(side?.page))
    )
      continue;
    const pose =
      item.pose &&
      ['tilt', 'yaw', 'roll', 'zoom', 'landYaw', 'landTilt'].every((k) => Number.isFinite(item.pose[k]))
        ? item.pose
        : null;
    layouts[id] = {
      sides: item.sides.map((v) => ({
        page: v.page,
        tab: ['Vehicle', 'HUD', 'Gunnery'].includes(v.tab) ? v.tab : 'Gunnery',
        bank: ['systems', 'pinned'].includes(v.bank) ? v.bank : 'flight',
        pinned: !!v.pinned,
      })),
      keys: pinnedKeys(item.keys),
      pages: only(
        item.pages,
        pages.filter((p) => p !== 'Off'),
        basePages,
        12,
      ),
      pose,
    };
  }
  return {
    autoQuantum: raw?.autoQuantum !== false,
    night: !!raw?.night,
    brightness: [40, 55, 70, 85].includes(raw?.brightness) ? raw.brightness : 55,
    quality: qualityLevels.includes(raw?.quality) ? raw.quality : 'standard',
    reduceMotion: raw?.reduceMotion === true,
    reduceEffects: raw?.reduceEffects === true,
    context: ['auto', 'suggest', 'off'].includes(raw?.context) ? raw.context : 'suggest',
    allocations: allocationProfiles(raw?.allocations),
    layouts,
  };
}
function snapshot(s) {
  return {
    sides: s.sides.map(({ page, bank, tab, pinned }) => ({
      page,
      bank: bank || 'flight',
      tab,
      pinned: !!pinned,
    })),
    keys: [...baseKeys],
    pages: [...basePages],
    pose: null,
  };
}
export function remember(s, side) {
  if (!s.layoutId) return;
  const i = s.sides.indexOf(side);
  if (i !== -1) s.layout.sides[i] = snapshot(s).sides[i];
  const map = s.options.layouts;
  delete map[s.layoutId];
  map[s.layoutId] = s.layout;
  if (Object.keys(map).length > 256) delete map[Object.keys(map)[0]];
}
export function useLayout(s, vehicle, reset) {
  const ship = slug((s.demo && s.manual) || vehicle?.class_name || vehicle?.name).slice(0, 64);
  const seat = slug(s.frame.actor?.state?.seat_name).slice(0, 27);
  const key = vehicle && ship ? ship + (seat ? 'seat' + seat : '') : '';
  const op = s.frame.actor?.state?.operator_mode;
  if (key !== s.layoutId) {
    reset();
    s.temporary = false;
    const old = s.layout;
    // Temporary suggestions never become defaults on a new ship.
    if (old) s.sides = old.sides.map((side) => ({ ...side }));
    s.layoutId = key;
    s.layout = s.options.layouts[key] ?? snapshot(s);
    if (!s.options.layouts[key])
      s.layout.sides.forEach((side) => {
        side.pinned = false;
      });
    s.sides = s.layout.sides.map((side) => ({ ...side }));
    s.restoreCamera = true;
    s.operator = null;
    s.suggestion = null;
  }
  if (s.operator !== op || s.contextSetting !== s.options.context) {
    const modeChanged = s.operator != null;
    s.operator = op;
    s.contextSetting = s.options.context;
    s.suggestion = null;
    if (!key) return;
    if (modeChanged && s.temporary) {
      reset();
      s.sides = s.layout.sides.map((side) => ({ ...side }));
      s.temporary = false;
    }
    const pair = contexts[op];
    if (
      pair &&
      s.options.context !== 'off' &&
      pair.some((p, i) => !s.sides[i].pinned && s.sides[i].page !== p)
    ) {
      s.suggestion = pair;
      if (s.options.context === 'auto') {
        reset();
        applyLayout(s);
      } else if (!modeChanged) s.suggestion = null;
    }
  }
}
export function applyLayout(s) {
  if (!s.suggestion) return;
  s.sides.forEach((side, i) => {
    if (!side.pinned) Object.assign(side, { page: s.suggestion[i], menu: false });
  });
  s.suggestion = null;
  s.temporary = true;
}
const btn = (key, name, on) =>
  `<button data-choice="${key}" aria-pressed="${on}" class="${on ? 'selected' : ''}">${name}</button>`;
const toggleButton = (key, name, on) =>
  btn(key, `${name}<span aria-hidden="true">${on ? 'On' : 'Off'}</span>`, on);
export function layoutMenu(s) {
  const o = s.options,
    l = s.layout;
  const tabs = { deck: 'Display', keys: 'Pinned QCK', pages: 'Swipe pages' };
  let body = '';
  if (s.layoutTab === 'deck') {
    body = `<div class="display-options">
 <div class="layout-line"><strong>Display</strong>${toggleButton('night', 'Night mode', o.night)}<button data-choice="brightness">Night brightness · ${o.brightness}%</button>${toggleButton('autoQuantum', 'Auto quantum', o.autoQuantum)}</div>
 <div class="layout-line" role="group" aria-label="Render quality"><strong>Render quality</strong>${qualityLevels.map((k) => btn('quality.' + k, k, o.quality === k)).join('')}</div>
 <div class="layout-line"><strong>Accessibility</strong>${toggleButton('reduceMotion', 'Reduce motion', o.reduceMotion)}${toggleButton('reduceEffects', 'Reduce effects', o.reduceEffects)}</div>
 <div class="layout-line"><strong>Operator layouts</strong>${['off', 'suggest', 'auto'].map((k) => btn('context.' + k, k, o.context === k)).join('')}</div>
 <div class="layout-line"><strong>Landing checks</strong>${Object.entries({
   gear: 'Gear',
   lights: 'Lights',
   vtol: 'VTOL',
   coupled: 'Coupled',
 })
   .map(([k, name]) => btn('check.' + k, name, s.assist.checklist.includes(k)))
   .join('')}</div>
 ${s.layoutId ? `<div class="layout-line"><strong>Pin display</strong>${s.sides.map((v, i) => btn('pin.' + i, (i ? 'Right' : 'Left') + ' · ' + v.page, v.pinned)).join('')}</div>` : ''}
 </div>
 <p>When operator mode changes, Suggest offers a layout above the model. Auto switches unpinned pages. LAND takes priority.<br>Drag the model to orbit, twist to roll, pinch to zoom or double-tap to reset.</p>`;
  } else if (!s.layoutId) body = '<p>Take a pilot seat to customise this ship.</p>';
  else if (s.layoutTab === 'keys') {
    body = `<p>Choose a position and a command. Selecting a command already pinned swaps positions.</p><div class="layout-slots">${l.keys.map((k, i) => btn('slot.' + i, i + 1 + ' · ' + commands[k][0], i === s.slot)).join('')}</div>
 <div class="layout-choices">${Object.entries(commands)
   .map(([k, [label, glyph]]) => btn('key.' + k, icon(glyph, 21) + label, l.keys[s.slot] === k))
   .join('')}</div>`;
  } else
    body = `<p>Swipe across either display to cycle through this list. Tap a page to remove or append it. Select up to twelve.</p><div class="layout-choices">${pages
      .filter((p) => p !== 'Off')
      .map((p) =>
        btn(
          'page.' + p,
          (l.pages.includes(p) ? l.pages.indexOf(p) + 1 + ' · ' : '') + p,
          l.pages.includes(p),
        ),
      )
      .join('')}</div>`;
  return `<div class="toolbar">${Object.entries(tabs)
    .map(([k, name]) => btn('tab.' + k, name, s.layoutTab === k))
    .join(
      '',
    )}<span>${esc(s.layoutId ? words((s.demo && s.manual) || s.frame.vehicle?.state?.name || s.layoutId) : 'Odyssey')}</span></div>${body}`;
}
export function layoutChoice(s, value, notice) {
  const [key, val] = value.split('.'),
    l = s.layout,
    i = Number(val);
  const toggle = (list, item) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  if (key === 'tab') s.layoutTab = val;
  else if (key === 'brightness')
    s.options.brightness = s.options.brightness >= 85 ? 40 : s.options.brightness + 15;
  else if (key === 'quality' && qualityLevels.includes(val)) s.options.quality = val;
  else if (key === 'context') s.options.context = val;
  else if (key === 'check') s.assist.checklist = toggle(s.assist.checklist, val);
  else if (['night', 'autoQuantum', 'reduceMotion', 'reduceEffects'].includes(key))
    s.options[key] = !s.options[key];
  else if (s.layoutId) {
    if (key === 'pin') {
      s.sides[i].pinned = !s.sides[i].pinned;
      remember(s, s.sides[i]);
    }
    if (key === 'slot') s.slot = i;
    if (key === 'key') {
      const j = l.keys.indexOf(val);
      if (j >= 0) l.keys[j] = l.keys[s.slot];
      l.keys[s.slot] = val;
      remember(s);
    }
    if (key === 'page') {
      const next = toggle(l.pages, val);
      if (next.length > 12) return notice('Select up to twelve pages');
      l.pages = next;
      remember(s);
    }
  }
}
