import { charges } from './combat.js';
import defaults from './keys.json' with { type: 'json' };
import { esc, icon } from './graphics.js';
import { actions } from './data.js';

export const commands = {
  countermeasures: ['Decoy', 'decoy'],
  noise: ['Noise / Chaff', 'noise'],
  landing_request: ['Request ATC', 'atc'],
  star_map: ['Star map', 'map'],
  cruise: ['Cruise', 'cruise'],
  gear: ['Gear', 'landing'],
  vtol: ['VTOL', 'vtol'],
  lights: ['Lights', 'lights'],
  doors: ['All doors', 'doors'],
  lock: ['Door locks', 'lock'],
  ports: ['Item ports', 'ports'],
  ping: ['Ping', 'sensors'],
  flight_ready: ['Flight ready', 'power'],
  engines: ['Engines', 'engines'],
  weapons: ['Weapons', 'weapons'],
  shields: ['Shields', 'shields'],
};
const editable = { ...commands, master_mode: ['Master mode', 'cycle'] };
const ids = Object.keys(editable);
const quickIds = Object.keys(commands);

// A dedicated control stays available independently of the selected MFDs.
export function masterButton(s) {
  const current = s.frame.vehicle?.state?.master_mode;
  const mode = { NAVIGATION: 'NAV', SCM: 'SCM', STEALTH: 'Stealth' }[current?.mode];
  const switching = current?.spooled === false;
  const label = switching ? 'Switching' : 'Master mode';
  return `<button data-quick="master_mode" class="master-toggle" aria-label="Cycle master mode${mode ? ', ' + mode : ''}${switching ? ', switching' : ''}" ${switching ? 'disabled' : ''}>
   <span>${label}</span><strong>${mode ?? 'Cycle'}</strong>${icon('cycle', 24)}</button>`;
}
export function previewKeys() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem('odyssey.preview.keys'));
  } catch {}
  const bindings = Object.fromEntries(ids.map((id) => [id, saved?.bindings?.[id] ?? defaults[id]]));
  return { enabled: true, restore_focus: true, keys: [], ...saved, defaults, bindings };
}
function hint(s, id) {
  const chord = s.keyConfig.bindings[id];
  if (chord && s.keyConfig.enabled && (s.demo || s.keys.includes(id))) return chord.replaceAll('+', ' + ');
  if (s.api.some((a) => a.name === actions[id])) return 'SDK';
  return chord ? 'Keys off' : 'Set key';
}
export function liveState(s, id) {
  const v = s.frame.vehicle?.state;
  if (id === 'countermeasures' || id === 'noise') {
    const kind = id === 'noise' ? 'NOISE' : 'DECOY';
    return charges(s.frame.weapons, kind)?.amount;
  }
  if (!v) return;
  if (id === 'master_mode') return v.master_mode?.mode;
  if (id === 'gear' || id === 'vtol') return v.flight?.state?.[id];
  if (id === 'doors') return v.doors?.open_state;
  if (id === 'lock') return v.doors?.lock_state;
  if (id === 'ports') return; // No item-port status in the 5.0.5 SDK.
  if (id === 'lights') return v.lights_enabled;
  const f = v.flight?.settings;
  const flag =
    f?.['ifcs_' + (id === 'cruise' ? 'cruise_mode' : id)] ??
    f?.[id] ??
    s.frame.weapons?.settings?.[id === 'gimbal' ? 'gimbals_locked' : id];
  if (flag != null) return typeof flag === 'boolean' ? flag : flag.active;
  return v.power?.[{ shields: 'shield_generators', power: 'powerplants' }[id] || id];
}
export function quick(s, side) {
  const systems = side.bank === 'systems',
    pinned = side.bank === 'pinned';
  return `<div class="tabs quick-tabs">
    <button data-bank="flight" class="${!systems && !pinned ? 'selected' : ''}">Flight</button>
    <button data-bank="systems" class="${systems ? 'selected' : ''}">Systems</button>
    <button data-bank="pinned" class="${pinned ? 'selected' : ''}">Pinned</button><button data-open="keys" aria-label="Key bindings">${icon('gear', 26)} Keys</button>
    </div><div class="quick-grid ${systems ? 'systems' : pinned ? 'pinned' : ''}" >${(pinned
      ? s.layout.keys
      : systems
        ? quickIds.slice(12)
        : quickIds.slice(0, 12)
    )
      .map((id) => {
        const [label, glyph] = commands[id],
          value = liveState(s, id),
          key = hint(s, id);
        return `<button type="button" class="quick-key ${[true, 'DEPLOYED', 'OPENED', 'LOCKED'].includes(value) ? 'lit' : ''}" data-quick="${id}" title="${esc(label)} · ${esc(key)}">
        ${typeof value === 'number' ? `<b>${value}</b>` : typeof value === 'string' && value !== 'UNSPECIFIED' ? `<b class="state-label">${esc(value)}</b>` : ''}
        ${icon(glyph, 36)}
        <strong>${label}</strong><span class="${key.length > 14 ? 'compact' : ''}">${esc(key)}</span>
      </button>`;
      })
      .join('')}</div>`;
}

const letters = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
const choices = [
  ...letters,
  ...'0123456789',
  ...Array.from({ length: 12 }, (_, i) => 'F' + (i + 1)),
  'Space',
  'Tab',
  'Enter',
  'Backspace',
  'Up',
  'Down',
  'Left',
  'Right',
  'Insert',
  'Delete',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  ...Array.from({ length: 10 }, (_, i) => 'Num' + i),
  'NumAdd',
  'NumSubtract',
  'NumMultiply',
  'NumDivide',
  'NumDecimal',
  'Semicolon',
  'Equal',
  'Comma',
  'Minus',
  'Period',
  'Slash',
  'Backquote',
  'BracketLeft',
  'Backslash',
  'BracketRight',
  'Quote',
];
const modifiers = ['Ctrl', 'Alt', 'Shift'];
function fromCode(code) {
  const key = code.replace(/^(Digit|Key|Arrow)/, '').replace(/^Numpad/, 'Num');
  return choices.includes(key) ? key : null;
}
function keyList(current, draft) {
  return ids
    .map(
      (id) => `<button data-edit="${id}" class="${id === current ? 'selected' : ''}">
      ${icon(editable[id][1], 26)}<span>${editable[id][0]}</span><b>${esc(draft.bindings[id] || '—')}</b></button>`,
    )
    .join('');
}
export function keyEditor(parent, s, commit, initial = 'countermeasures') {
  let current = initial;
  const draft = {
    enabled: s.keyConfig.enabled,
    restore_focus: s.keyConfig.restore_focus,
    bindings: { ...s.keyConfig.bindings },
  };
  parent.innerHTML = `<div class="key-tools">
      <button data-option="enabled">Keyboard shortcuts <span></span></button>
      <button data-option="restore_focus">Keep game focused <span></span></button>
      <button data-defaults>Restore defaults</button>
      <button class="selected" data-save>Save changes</button>
    </div>
    <div class="key-body">
      <div class="scroll key-list">${keyList(current, draft)}</div>
      <div class="editor"></div>
    </div>
    <p id="key-status">${esc(s.configError || (s.focusAvailable === false ? 'Touch focus protection unavailable. Restart Odyssey before flying.' : '') || 'Match keys to your in-game profile. Use Alt+Tab to focus Odyssey before recording a shortcut.')}</p>`;
  const editor = parent.querySelector('.editor'),
    list = parent.querySelector('.key-list'),
    status = parent.querySelector('#key-status');
  const save = parent.querySelector('[data-save]');
  const keyButton = () => list.querySelector('[data-edit="' + current + '"]');
  const option = (value, text, selected) =>
    `<option value="${esc(value)}" ${selected ? 'selected' : ''}>${esc(text)}</option>`;
  function refresh() {
    for (const button of parent.querySelectorAll('[data-option]')) {
      const unavailable = button.dataset.option === 'restore_focus' && s.focusAvailable === false;
      const on = !unavailable && draft[button.dataset.option];
      button.disabled = unavailable;
      button.setAttribute('aria-pressed', String(on));
      button.querySelector('span').textContent = on ? 'On' : 'Off';
    }
    const chord = draft.bindings[current] || '',
      parts = chord.split('+'),
      key = parts.pop();
    const name = editable[current][0];
    const refs = ids.filter(
      (x) => x !== current && chord && draft.bindings[x]?.toLowerCase() === chord.toLowerCase(),
    );
    editor.innerHTML = `<div class="editing">${icon(editable[current][1], 34)} ${name}</div>
      <button data-record aria-label="Record shortcut">${esc(chord || 'Unbound')} ${icon('keyboard', 31)}</button>
      <div class="chord">${modifiers
        .map(
          (mod) => `<select aria-label="${mod}" data-mod>
        ${option('', mod, false)}${['L', 'R']
          .map((side) =>
            option(
              side + mod,
              side + ' ' + mod,
              parts.some(
                (part) =>
                  part.toLowerCase() === (side + mod).toLowerCase() ||
                  (side === 'L' && part.toLowerCase() === mod.toLowerCase()),
              ),
            ),
          )
          .join('')}</select>`,
        )
        .join('')}
        <select aria-label="Main key" data-main>${option('', 'Key', !key)}${choices.map((k) => option(k, k, k.toLowerCase() === key.toLowerCase())).join('')}</select>
      </div>
      <p class="${refs.length ? 'caution' : ''}">${refs.length ? 'Also assigned to ' + refs.map((id) => editable[id][0]).join(', ') : current === 'master_mode' ? 'Match Cycle Master Mode (Short Press) in Star Citizen. The default long press uses a separate binding.' : 'Tap the shortcut and press a key combination, or use the selectors above.'}</p>
      <div class="toolbar"><button data-clear>Clear</button><button data-revert>Default · ${esc(defaults[current] || '—')}</button></div>`;
    keyButton().querySelector('b').textContent = chord || '—';
  }
  function bind(chord) {
    draft.bindings[current] = chord;
    refresh();
  }
  parent.onchange = (e) => {
    if (!e.target.matches('select')) return;
    const key = editor.querySelector('[data-main]').value;
    if (!key && e.target.matches('[data-mod]')) return;
    bind(
      key
        ? [...editor.querySelectorAll('select')]
            .map((el) => el.value)
            .filter(Boolean)
            .join('+')
        : '',
    );
  };
  parent.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.edit) {
      keyButton().classList.remove('selected');
      current = d.edit;
      keyButton().classList.add('selected');
      refresh();
    }
    if (d.option) {
      draft[d.option] = !draft[d.option];
      refresh();
    }
    if ('defaults' in d) {
      Object.assign(draft.bindings, defaults);
      list.innerHTML = keyList(current, draft);
      refresh();
    }
    if ('clear' in d) bind('');
    if ('revert' in d) bind(defaults[current] || '');
    if ('record' in d) {
      b.focus();
      const old = b.innerHTML;
      b.textContent = 'Press shortcut · Esc cancels';
      const held = new Set();
      b.onblur = () => {
        b.onkeydown = b.onkeyup = null;
        b.innerHTML = old;
      };
      b.onkeydown = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.code === 'Escape') {
          refresh();
          return;
        }
        const match = /^(Control|Alt|Shift)(Left|Right)$/.exec(ev.code);
        if (match) {
          held.add(match[2][0] + match[1].replace('Control', 'Ctrl'));
          return;
        }
        const key = fromCode(ev.code);
        if (!key || ev.metaKey) {
          b.textContent = 'Unsupported · Try again';
          return;
        }
        const mods = modifiers
          .filter((k) => ev[k.toLowerCase() + 'Key'])
          .map((k) => (held.has('R' + k) ? 'R' + k : 'L' + k));
        b.onblur = null;
        bind([...mods, key].join('+'));
      };
      b.onkeyup = (e) => {
        if (e.code.endsWith('Right')) held.delete('R' + e.code.slice(0, -5).replace('Control', 'Ctrl'));
      };
    }
    if ('save' in d) {
      status.textContent = 'Saving…';
      save.disabled = true;
      commit(draft);
    }
  };
  refresh();
  keyButton().scrollIntoView({ block: 'nearest' });
}
