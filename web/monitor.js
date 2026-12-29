import { warnings } from './landing.js';
import { missileActive } from './warnings.js';
import { survivalLabels } from './survival.js';
import { esc } from './graphics.js';
import { liveState } from './quick.js';
import { actions } from './data.js';
export const labels = {
  ...warnings,
  ...survivalLabels,
  missile: 'Incoming missile',
  prox: 'Proximity',
  shaker: 'Instability',
  fuel: 'Low hydrogen',
  qfuel: 'Low Q fuel',
  shield: 'Shield break',
  hull: 'Low hull',
  gforce: 'High G',
  entry: 'Atmosphere entry',
  interrupted: 'Early exit · est.',
  qtready: 'Drive spooled',
  calibrated: 'Calibrated',
  arrival: 'Arrival in 30 s',
  cooldown: 'Drive cooldown',
  touchdown: 'Touchdown',
};
export const rank = {
  pullup: 10,
  missile: 9,
  terrain: 8,
  dead: 8,
  downed: 8,
  clearance: 8,
  sink: 7,
  gear: 7,
  unstable: 7,
  oxygen: 7,
  prox: 7,
  shield: 6,
  hull: 6,
  health: 6,
  shaker: 5,
  gforce: 5,
  touchdown: 5,
};
const alarm = (n) => /^(MAJOR|MINOR)_(FLASHING|ON)$/.test(n);
export class Watch {
  reset() {
    this.history = [];
    this.active = [];
    this.last = {};
    this.shieldUntil = 0;
    this.air = [];
    this.fuel = [];
    this.shaking = false;
    this.prox = false;
  }
  read(s, v, pilot, events, now) {
    const active = [...pilot],
      announce = [];
    const a = s.approach,
      i = v?.flight?.instruments,
      force = s.frame.force_feedback?.stick_shaker;
    const edge = (id, raised, prior, period = 4500) => {
      if (raised && !prior && now - (this.last[id] ?? -Infinity) >= period) {
        announce.push(id);
        this.last[id] = now;
      }
    };
    const prox = alarm(a.prox);
    edge('prox', prox && !a.warning, this.prox);
    this.prox = prox;
    const shake = !!v && Number.isFinite(force) && force >= (this.shaking ? 0.06 : 0.18);
    edge('shaker', shake, this.shaking);
    this.shaking = shake;
    const low = s.recorder.lowFuel ?? [];
    for (const type of ['hydrogen', 'quantum']) {
      const id = type === 'hydrogen' ? 'fuel' : 'qfuel';
      if (low.includes(type) && v) {
        active.push(id);
        edge(id, true, this.fuel.includes(type), 30000);
      }
    }
    this.fuel = low.slice();
    const density = i?.atmospheric_density;
    if (!Number.isFinite(density) || now - this.air.at(-1)?.[0] > 1500) this.air = [];
    if (Number.isFinite(density)) {
      edge('entry', density > 0, this.air.at(-1)?.[1] !== 0, 20000);
      if (!this.air.length || now - this.air.at(-1)[0] >= 150) this.air.push([now, density]);
      this.air = this.air.filter(([at]) => now - at < 5000);
    }
    const diff = density - this.air[0]?.[1];
    s.densityTrend =
      this.air.length >= 3 ? (Math.abs(diff) < 0.00005 ? 'Steady' : diff > 0 ? 'Rising' : 'Falling') : null;
    if (events.includes('shield')) this.shieldUntil = now + 2600;
    if (now < this.shieldUntil) active.push('shield');
    if (a.warning) active.push(a.warning);
    if (prox) active.push('prox');
    if (shake) active.push('shaker');
    if (missileActive(s.frame.vehicle?.state)) active.push('missile');
    if (i?.boost?.critical === true || i?.boost?.reserves === 0) active.push('boost');
    if (Number.isFinite(v?.health) && v.health * 100 <= s.audioSettings.hull) active.push('hull');
    if (Math.abs(i?.g_meter?.current) >= s.audioSettings.gforce) active.push('gforce');
    active.sort((a, b) => (rank[b] || 3) - (rank[a] || 3));
    for (const id of new Set([...active, ...events, ...announce])) {
      if (labels[id] && !this.active.includes(id)) {
        this.history.unshift({ id, at: new Date().toLocaleTimeString('en-GB') });
        this.history.length = Math.min(48, this.history.length);
      }
    }
    this.active = active;
    return announce;
  }
  panel() {
    return `<div class="toolbar">${this.active.map((id) => `<b>${esc(labels[id])}</b>`).join('') || 'No active warnings'}</div><div class="scroll stats">${this.history.map(({ id, at }) => `<div class="stat"><span>${at}</span><strong>${esc(labels[id])}</strong></div>`).join('') || '<p>No alerts in this seat.</p>'}</div>`;
  }
}
// Only the game can confirm a change. Never treat a sent shortcut as a state.
export class Feedback {
  constructor() {
    this.pending = new Map();
  }
  sent(s, name, notice, repaint) {
    const id = Object.keys(actions).find((k) => actions[k] === name) || name;
    const value = liveState(s, id);
    if (value == null || value === 'UNSPECIFIED') {
      notice(id === 'landing_request' ? 'ATC request sent · Await game response' : 'Command sent');
      return;
    }
    this.end(id);
    this.pending.set(id, {
      value,
      timer: setTimeout(() => {
        this.end(id);
        notice('No change reported · ' + id.replaceAll('_', ' '));
        repaint();
      }, 3500),
    });
  }
  end(id) {
    clearTimeout(this.pending.get(id)?.timer);
    this.pending.delete(id);
  }
  reset() {
    for (const id of this.pending.keys()) this.end(id);
  }
  read(s) {
    for (const [id, { value }] of this.pending) {
      const n = liveState(s, id);
      if (
        n != null &&
        n !== 'UNSPECIFIED' &&
        value !== n &&
        (!['countermeasures', 'noise'].includes(id) || n < value)
      )
        this.end(id);
    }
  }
  highlight() {
    for (const el of document.querySelectorAll('[data-quick],[data-action],[data-toggle]')) {
      const d = el.dataset;
      el.classList.toggle('awaiting', this.pending.has(d.quick || d.action || d.toggle));
    }
  }
}
