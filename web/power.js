import { pipBank, pipToolbar } from './pip-panel.js';
import { icon, esc } from './graphics.js';

// One column order for the two displays and Demo. Never use a column's
// position as a field identifier when a reading goes missing.
export const systems = [
  ['weapons', 'Weapons', 5],
  ['engines', 'Thrusters', 5],
  ['shields', 'Shield', 5],
  ['drive', 'Quantum', 4],
  ['sensors', 'Radar', 3],
  ['life_support', 'Life support', 3],
  ['coolers', 'Coolers', 4],
];
const powerIcon = (id) =>
  icon({ shields: 'shieldGroup', coolers: 'coolingGroup', sensors: 'radarGroup' }[id] || id, 37);
const powerFields = { power: 'powerplants', shields: 'shield_generators' };
export function powerState(power, id) {
  const value = power?.[powerFields[id] || id];
  return typeof value === 'boolean' ? value : null;
}
export function withDemoPower(s) {
  const { frame } = s,
    v = frame.vehicle?.state;
  if (!s.demo || !frame.pips || !v?.power) return s;
  const power = { ...v.power };
  let quantum_travel = v.quantum_travel;
  systems.forEach(([id], i) => {
    const on = frame.pips[i] > 0;
    if (id === 'drive')
      quantum_travel = { ...quantum_travel, state: on ? quantum_travel?.state || 'IDLE' : 'OFF' };
    else power[powerFields[id] || id] = on;
  });
  const state = {
    ...v,
    power,
    quantum_travel,
    annunciators: { ...v.annunciators, qdrv: quantum_travel.state === 'OFF' ? 'OFF' : 'NOMINAL' },
  };
  return { ...s, frame: { ...frame, vehicle: { ...frame.vehicle, state } } };
}

function sourceStrip(v, s) {
  const items = [
    ['power', 'Power plant'],
    ['gravity_generators', 'Gravity'],
    ['shield_emitters', 'Emitters'],
  ];
  const header = items
    .map(([id, name]) => {
      const on = powerState(v?.power, id);
      if (on == null) return '';
      return `<button class="source ${on ? 'on' : ''}" data-source="${id}" data-action="${id}" aria-pressed="${on}" ${s.available(id) ? '' : 'disabled'}>
     ${icon(id, 36)}<span>${name}<strong>${on ? 'Online' : 'Offline'}</strong></span></button>`;
    })
    .join('');
  const ready = s.available('flight_ready')
    ? '<button class="outline" data-action="flight_ready">Flight ready</button>'
    : '';
  return header || ready ? `<div class="sources">${header}${ready}</div>` : '';
}
// The SDK exposes a drive state separately from the nine power toggles.
// An engagement shortcut is not a drive power switch.
const driveStates = {
  OFF: 'Off',
  IDLE: 'Idle',
  ALIGNING: 'Aligning',
  TRAVELING: 'Travel',
  COOLDOWN: 'Cooling',
};
function driveColumn(v) {
  const state = v?.quantum_travel?.state;
  if (!Object.hasOwn(driveStates, state)) return '';
  const on = state === 'OFF' ? '' : 'on';
  return `<div class="column" data-system="drive">
  <div class="drive-state ${on}">${icon('drive', 46)}<strong>${driveStates[state]}</strong></div>
  <button class="subsystem ${on}" aria-label="Quantum drive status" disabled>${icon('drive', 37)}</button><span>Quantum</span>
 </div>`;
}
export function power(s) {
  const { frame } = s,
    v = frame.vehicle?.state;
  if (!v) return '';
  if (!s.demo) {
    const strip = sourceStrip(v, s);
    const columns = systems
      .map(([id, name]) => {
        if (id === 'drive') return driveColumn(v);
        const on = powerState(v.power, id);
        if (on == null) return '';
        const disabled = s.available(id) ? '' : 'disabled';
        const hybrid = s.pips?.showBanks && s.pips.available.includes(id);
        const control = hybrid
          ? pipBank(s, id)
          : `<button class="breaker ${on ? 'on' : ''}" data-toggle="${id}" role="switch" aria-checked="${on}" aria-label="${name}" ${disabled}><span>On</span><i></i><span>Off</span></button>`;
        return `<div class="column" data-system="${id}">
      ${control}
      <button class="subsystem ${on ? 'on' : ''}" data-action="${id}" aria-pressed="${on}" aria-label="${name}" ${disabled}>${powerIcon(id)}${hybrid ? '<b>' + (on ? 'On' : 'Off') + '</b>' : ''}</button>
      <span>${name}</span></div>`;
      })
      .join('');
    return (
      strip +
      (s.pips?.enabled ? pipToolbar(s) : '') +
      (columns ? `<div class="power-columns">${columns}</div>` : '')
    );
  }
  const pips = frame.pips,
    available = frame.capacity - pips.reduce((a, b) => a + b);
  return `<div class="signatures"><div class="budget"><span>Output</span><strong>${available} / ${frame.capacity}</strong></div>${['heat', 'em', 'cs'].map((id, i) => `<div><b>${icon(id, 35)}</b><strong>${esc(frame.signatures[i])}<small>${['Infrared', 'EM', 'Cross section'][i]}</small></strong></div>`).join('')}</div>
 <div class="power-columns">${systems
   .map(
     ([id, name, limit], i) => `<div class="column" data-system="${id}">
   <div class="pips">${Array.from({ length: limit }, (_, j) => `<button class="pip ${j < pips[i] ? 'charged' : ''}" data-pip="${i},${j + 1}" aria-pressed="${j < pips[i]}" aria-label="${name} ${j + 1}"></button>`).join('')}</div>
   <button class="subsystem ${pips[i] ? 'on' : ''}" data-power="${i}" aria-pressed="${pips[i] > 0}" aria-label="${name}" title="${name}">${powerIcon(id)}</button>
   <span>${name}</span></div>`,
   )
   .join('')}</div>`;
}
