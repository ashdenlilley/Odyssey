import { missileActive } from './warnings.js';

// A decrease in a complete inventory is evidence of expenditure. Input
// requests are not confirmations. Never compare across seats or gaps.
export function charges(weapons, kind) {
  const pods = weapons?.countermeasures?.filter((c) => c.type === kind) || [];
  if (!pods.length || pods.some((p) => !Number.isSafeInteger(p.amount) || p.amount < 0)) return null;
  return { count: pods.length, amount: pods.reduce((n, p) => n + p.amount, 0) };
}
const kinds = ['DECOY', 'NOISE'];
export function combat(holo, threat, flash) {
  let scope,
    last = {},
    timer,
    hint,
    latest = '';
  function clear() {
    clearTimeout(timer);
    clearTimeout(hint);
    last = {};
    scope = undefined;
    threat.hidden = flash.hidden = true;
    document.getElementById('deck').classList.remove('incoming');
    latest = '';
    threat.replaceChildren();
  }
  function message(msg, type) {
    clearTimeout(hint);
    flash.textContent = msg;
    flash.dataset.effect = type;
    flash.hidden = false;
    hint = setTimeout(() => {
      flash.hidden = true;
    }, 2050);
  }
  function alarm(on, amounts, demo = false) {
    const details = kinds
      .filter((k) => amounts[k])
      .map((k) => k + ' ' + amounts[k].amount)
      .join('   ·   ');
    const content = on
      ? `<strong>${demo ? 'Test · ' : ''}Missile incoming</strong>${details ? `<small>${details}</small>` : ''}`
      : '';
    if (content === latest) return;
    latest = content;
    threat.innerHTML = content;
    threat.hidden = !on;
    document.getElementById('deck').classList.toggle('incoming', on);
  }
  function deploy(kind, n = 1, demo = false) {
    holo.deploy(kind);
    message((demo ? 'Demo · ' : '') + (kind === 'NOISE' ? 'Noise / Chaff' : 'Decoy') + '  × ' + n, kind);
  }
  function read(s) {
    const f = s.frame,
      v = f.vehicle?.state;
    const id = JSON.stringify([s.session, s.station, v?.class_name, v?.name]);
    if (scope !== id) {
      clear();
      scope = id;
    }
    if (!s.connected) return;
    const counts = {};
    for (const k of kinds) {
      const now = (counts[k] = v ? charges(f.weapons, k) : null),
        prev = last[k];
      if (s.station === 'ship' && now && prev && now.count === prev.count && prev.amount > now.amount)
        deploy(k, prev.amount - now.amount);
    }
    last = counts;
    alarm(missileActive(v), counts);
  }
  function preview(frame) {
    clearTimeout(timer);
    alarm(true, Object.fromEntries(kinds.map((k) => [k, charges(frame.weapons, k)])), true);
    timer = setTimeout(() => alarm(false, {}), 4200);
  }
  return { read, clear, deploy, preview };
}
