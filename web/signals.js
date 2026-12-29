import { intensity } from './instruments.js';
import { esc } from './graphics.js';
import { identify } from './data.js';

// A live comparison view without saving telemetry, recording inputs, or
// exposing the connection secret. Keep the manufacturer's warning separate.
export function signals(s, shown) {
  const f = s.frame,
    v = f.vehicle?.state;
  const i = v?.flight?.instruments,
    p = v?.power;
  const row = (name, value, wide = false) =>
    value == null || value === ''
      ? ''
      : `<div class="reading ${wide ? 'wide' : ''}"><span>${name}</span><strong>${esc(value)}</strong></div>`;
  const system = (name, sw, flag) => {
    const parts = [typeof sw === 'boolean' ? (sw ? 'On' : 'Off') : null, flag?.replaceAll('_', ' ')].filter(
      Boolean,
    );
    return row(name, parts.join(' · '));
  };
  const file = s.station === 'ship' ? shown : v ? identify(v, s.models) : '';
  const h = f.force_feedback;
  const axes = (group, names) =>
    ['x', 'y', 'z']
      .map((axis, j) => {
        const a = group?.[axis];
        return row(names[j], [intensity(a?.resistance), intensity(a?.damping)].filter(Boolean).join(' / '));
      })
      .join('');
  const feedback = h
    ? row('Stick shaker', intensity(h.stick_shaker)) +
      row('Gun recoil', intensity(h.gunfire)) +
      axes(h.angular, ['Pitch', 'Roll', 'Yaw']) +
      axes(h.linear, ['Lateral', 'Longitudinal', 'Vertical'])
    : '';
  const elapsed =
    s.demo || !Number.isFinite(s.bearingAt) || !Number.isFinite(i?.heading)
      ? null
      : Math.floor((performance.now() - s.bearingAt) / 1000);
  return (
    `<p>${s.demo ? 'Demo · Simulated values' : s.connected ? 'Live telemetry · Latest received values' : 'Waiting for telemetry'}</p>` +
    row('Frame', f.header?.sequence) +
    row('Ship class', v?.class_name, true) +
    row('Model selection', v ? (s.manual && s.station === 'ship' ? 'Manual' : 'Automatic') : null) +
    row('Model file', v ? (file ? file + '.glb' : 'No match') : null, true) +
    row('Compass heading', Number.isFinite(i?.heading) ? i.heading.toFixed(3) + '°' : null) +
    row('Quantum fuel fraction', Number.isFinite(i?.quantum_fuel) ? i.quantum_fuel.toFixed(6) : null) +
    row('Quantum fuel', Number.isFinite(i?.quantum_fuel) ? (100 * i.quantum_fuel).toFixed(3) + '%' : null) +
    (elapsed === null
      ? ''
      : `<p>Heading ${s.tracking ? 'tracking on' : 'tracking off'} · ${elapsed < 1 ? 'New bearing' : 'Same bearing for ' + elapsed + ' s'}</p>`) +
    (p || v?.annunciators ? '<p>Power switch · Cockpit annunciator</p>' : '') +
    system('Weapons', p?.weapons, v?.annunciators?.wpn) +
    system('Engines', p?.engines, v?.annunciators?.thr) +
    system('Shield generators', p?.shield_generators, v?.annunciators?.shld) +
    system('Shield emitters', p?.shield_emitters) +
    system('Coolers', p?.coolers, v?.annunciators?.cool) +
    system('Power plants', p?.powerplants, v?.annunciators?.pwr) +
    (feedback ? '<p>Force feedback · Axis resistance / damping</p>' + feedback : '')
  );
}
