import { icon, esc } from './graphics.js';
import { pipGroups, pipMoves, maxPips, switchState } from './allocations.js';

const stepNames = { up: '+', down: '−', max: 'Max', min: 'Min' };
function stepKey(s, id, move, enabled) {
  const name = id + '_' + move;
  const key = s.keys.includes(name) ? s.keyConfig.bindings[name] : '';
  return `<button data-allocate="${name}" aria-label="${pipGroups[id]} · ${pipMoves[move]}" title="${esc(key || 'Assign shortcut')}" class="${key ? '' : 'unassigned'}" ${!enabled ? 'disabled' : ''}>${stepNames[move]}</button>`;
}

export function pipToolbar(s) {
  const { pending, configured, label } = s.pips;
  const canReset = s.keys.includes('power_reset');
  const lock = pending ? 'disabled' : '';
  const resetLock =
    lock ||
    (s.pips.vehicle.power?.powerplants === false || s.canSend === false || s.frame.game?.menu_open
      ? 'disabled'
      : '');
  return `<div class="pip-toolbar">
    <div><strong>Power pips</strong> <span>${label}</span></div>
    <button data-pip-sync ${lock}>${icon('cycle', 23)} Sync</button>
    ${configured ? `<button data-pip-reset ${resetLock} class="${canReset ? '' : 'unassigned'}">Reset</button>` : ''}
    <button data-pip-keys ${lock} aria-label="Power key bindings">${icon('keyboard', 25)} ${configured ? 'Keys' : 'Set up keys'}</button>
  </div>`;
}

export function pipBank(s, id) {
  const { vehicle, pending } = s.pips;
  const { min, current, max, source } = s.pips.row(id);
  const known = source !== 'unknown';
  const up = switchState(vehicle, id);
  const disabled =
    !!pending ||
    s.frame.game?.menu_open ||
    s.canSend === false ||
    !up ||
    vehicle.power?.powerplants === false;
  const control = (move) => stepKey(s, id, move, !disabled);
  const prefix = source === 'live' ? 'Live' : source === 'estimate' ? 'Est.' : 'Sync';
  const text = known ? `${current}<small> / ${max}</small>` : '—';
  const title = known ? `${prefix} ${current} of ${max}, minimum ${min}` : 'Unknown pips';
  return `<div class="pip-bank" data-source-kind="${source}" data-off="${!up}">
    <div>${control('up')}${control('max')}</div>
    <button class="pip-level" data-pip-sync ${pending ? 'disabled' : ''} aria-label="${pipGroups[id]} · ${title} · Sync">
      <b>${prefix}</b>
      <div class="pip-lamps">${known ? Array.from({ length: max }, (_, n) => `<i class="${n < current ? 'lit' : ''}"></i>`).join('') : icon('cycle', 26)}</div>
      <strong>${text}</strong>
    </button>
    <div>${control('down')}${control('min')}</div>
  </div>`;
}

// Sync edits a private, touch-only draft. No command is sent on save.
export function editPips(draft, command) {
  const [id, field, delta] = command.split('.');
  const row = draft[id];
  if (!row || !['min', 'max', 'current'].includes(field)) return;
  const { min, max, current } = row;
  const step = Number(delta);
  const value = current ?? min;
  if (field === 'min') row.min = Math.min(max - 1, Math.max(0, min + step));
  if (field === 'max') row.max = Math.min(maxPips, Math.max(min + 1, max + step));
  if (field === 'current' || current !== null)
    row.current = Math.min(row.max, Math.max(row.min, value + (field === 'current' ? step : 0)));
}
function counter(id, field, value, low, high, locked) {
  const button = (d, txt, disabled) =>
    `<button aria-label="${pipGroups[id]} ${field} ${d === 1 ? 'increase' : 'decrease'}" data-adjust-pip="${id}.${field}.${d}" ${disabled || locked ? 'disabled' : ''}>${txt}</button>`;
  return `<div class="pip-count" data-field="${field}">${button(-1, '−', value !== null && value <= low)}<strong>${value ?? '—'}</strong>${button(1, '+', value !== null && value >= high)}</div>`;
}
export function syncPanel(pips, draft) {
  const name = pips.vehicle.name || pips.vehicle.class_name;
  let missing = false;
  const rows = pips.available
    .map((id) => {
      const source = pips.row(id);
      const locked = source.source === 'live';
      const { min, current, max } = locked ? source : draft[id];
      if (current == null) missing = true;
      return `<div class="pip-sync-row" data-channel="${id}">
      <div>${icon(id, 32)} ${pipGroups[id]}${locked ? ' · Live' : ''}</div>
      ${counter(id, 'min', min, 0, max - 1, locked)}
      ${counter(id, 'current', current, min, max, locked)}
      ${counter(id, 'max', max, min + 1, maxPips, locked)}
    </div>`;
    })
    .join('');
  return `<div class="pip-help"><strong>${esc(name)}</strong><span>Match the counts and limits on your ship’s Power MFD. Changes stay in Odyssey.</span></div>
    <div class="pip-sync-row pip-head"><div>System</div><b>Minimum</b><b>Current</b><b>Maximum</b></div>
    ${rows}
    <div class="pip-confirm"><span>${missing ? 'Enter each current count. Tap − to start at minimum.' : 'Estimates are saved for this ship variant.'}</span>
    <button class="outline" data-close>Cancel</button><button data-save-pips ${missing ? 'disabled' : ''}>Save estimates</button></div>`;
}

export function resetPanel(s) {
  return `<div class="pip-help"><strong>${esc(s.pips.vehicle.name || s.pips.vehicle.class_name)}</strong>
  <span>Send ${esc(s.keyConfig.bindings.power_reset)} to reset power in Star Citizen? Sync the new counts afterwards. Your saved limits will be kept.</span></div>
  <div class="pip-confirm"><button class="outline" data-close>Cancel</button>
  <button data-allocate="power_reset">Reset in game</button></div>`;
}
