import { charges } from './combat.js';
import { WarningMonitor } from './warnings.js';
import { logPanel, logModal, duration } from './record-display.js';

const STORE = 'odyssey.log.v1';
const WINDOW = 60000;
const GAP = 3000;
const RESERVE = 0.15;
const finite = Number.isFinite;
const ratio = (n) => (finite(n) && n >= 0 && n <= 1 ? n : null);
const short = (s) => (typeof s === 'string' ? s.trim().slice(0, 240) : '');
const life = {
  ACTOR_DOWNED: 'Incapacitated',
  ACTOR_DEAD: 'Death',
  ACTOR_RESPAWN: 'Respawn',
  ACTOR_SPAWN: 'Spawn',
};

// Compare concurrent reported frame costs, never add overlapping stages.
// Network and server trouble can coexist with a local bottleneck.
export function diagnose(debug) {
  if (!debug) return null;
  const d = debug,
    network = d.network;
  const reasons = [];
  if (network?.packet_loss_percent >= 1 || network?.ping_ms >= 100) reasons.push('Network');
  if (finite(d.server?.fps) && d.server.fps >= 0 && d.server.fps < 20) reasons.push('Server');
  const stages = [
    ['GPU', d.gpu_ms],
    ['Main thread', d.main_thread_ms],
    ['Render thread', d.render_thread_ms],
  ]
    .filter(([, ms]) => finite(ms) && ms > 0)
    .sort((a, b) => b[1] - a[1]);
  const frame = d.frame_time_ms > 0 ? d.frame_time_ms : d.fps > 0 ? 1000 / d.fps : null;
  const worst = stages[0]?.[1];
  if (worst > 1000 / 60 && (!frame || worst >= frame * 0.75)) {
    reasons.push(
      stages
        .filter(([, ms]) => ms >= 0.95 * worst)
        .map(([label]) => label)
        .join(' / '),
    );
  } else if (frame > 1000 / 60) reasons.push('Client frame time');
  if (d.vram?.budget_mb > 0 && d.vram.used_mb >= 0.95 * d.vram.budget_mb) reasons.push('VRAM');
  if (reasons.length) return 'Check ' + reasons.join(' · ');
  return frame || worst || [network?.packet_loss_percent, network?.ping_ms, d.server?.fps].some(finite)
    ? 'No clear bottleneck'
    : null;
}

function session(started) {
  return { started, events: [], flights: [], aboard: 0, jumps: 0, landings: 0 };
}

function locationName(state) {
  const path = (state?.location?.hierarchy || []).map((n) => short(n.display_name || n.id)).filter(Boolean);
  return path.slice(-2).join(' / ');
}

function capture(f, v, now, seat, place) {
  const instr = v?.flight?.instruments,
    debug = f.game?.debug,
    hp = f.actor?.vitals?.health;
  // An explicit projection keeps command bindings, identity and secrets out of replay.
  return {
    time: now,
    seat,
    place,
    velocity: instr?.speed,
    g: instr?.g_meter?.current,
    agl:
      finite(instr?.altitude) && finite(instr.radar_altitude) && instr.radar_altitude > 0
        ? instr.radar_altitude
        : null,
    vertical: instr?.vertical_speed_indicator,
    heading: instr?.heading,
    shield: ratio(v?.shields?.level),
    hull: ratio(v?.health),
    hydrogen: ratio(instr?.hydrogen_fuel),
    quantum: ratio(instr?.quantum_fuel),
    health: finite(hp?.current) && hp?.max > 0 ? ratio(hp.current / hp.max) : null,
    fps: debug?.fps,
    ping: debug?.network?.ping_ms,
    loss: debug?.network?.packet_loss_percent,
    server: debug?.server?.fps,
  };
}

export class FlightRecorder {
  constructor() {
    this.archive = [];
    this.persist = false;
    try {
      const stored = JSON.parse(localStorage.getItem(STORE));
      if (Array.isArray(stored?.history)) {
        this.persist = stored.persist === true;
        this.archive = stored.history
          .filter(
            (x) =>
              finite(x?.started) &&
              finite(x.begin) &&
              Array.isArray(x.flights) &&
              x.flights.every((v) => finite(v?.aboard)) &&
              Array.isArray(x.events) &&
              x.events.every((e) => finite(e?.time)),
          )
          .slice(0, 12);
      }
    } catch {}
    this.clearSession(null);
  }
  clearSession(key) {
    this.live();
    this.key = key;
    this.log = session(Math.max(Date.now(), 1 + (this.archive[0]?.started || 0)));
    this.now = null;
    this.shard = this.sequence = null;
    this.seen = new WeakSet();
    this.station = this.ship = this.current = this.baseBalance = this.contract = this.diagnosis = null;
    this.place = '';
    this.samples = [];
    this.lastSave = -Infinity;
    this.resetLeg();
  }
  resetLeg() {
    this.current = this.ship = this.endurance = this.burnRate = this.previous = null;
    this.lastCharges = {};
    this.inJump = false;
    this.lowFuel = [];
    this.tank = [];
    this.warnings = new WarningMonitor();
  }
  save() {
    try {
      localStorage.setItem(STORE, JSON.stringify({ persist: this.persist, history: this.archive }));
      this.storageError = false;
    } catch {
      this.storageError = true;
      this.persist = false;
    }
  }
  checkpoint() {
    if (!this.persist || !this.key || this.key === 'demo' || !this.samples.length) return;
    const current = structuredClone(this.log);
    this.archive = [current, ...this.archive.filter((x) => x.started !== current.started)].slice(0, 12);
    this.save();
  }
  add(kind, label, detail = '') {
    const list = this.log.events;
    list.unshift({ time: this.now, kind, label: short(label), detail: short(detail) });
    if (list.length > 100) list.pop();
  }
  // Keep separate seat totals as well as session totals. Missing telemetry
  // stays absent and a gap, tank refill or repair can never add consumption.
  count(key, amount = 1) {
    for (const summary of [this.log, this.current]) if (summary) summary[key] = (summary[key] || 0) + amount;
  }
  actors(f) {
    const a = f.actor?.state,
      here = locationName(a);
    if (here && here !== this.place) this.add('map', 'Location', here);
    this.place = here;
    if (Number.isSafeInteger(a?.uec_balance)) {
      this.baseBalance ??= a.uec_balance;
      this.log.net = a.uec_balance - this.baseBalance;
    }
    const c = a?.tracked_contract,
      d = c?.details;
    if (d) {
      const title = short(d.title) || 'Contract';
      const id = short(d.contract_id) || title;
      const objective = short(d.current_objective?.text);
      const progress =
        d.objectives_total > 0 && finite(d.objectives_completed)
          ? d.objectives_completed + ' / ' + d.objectives_total
          : '';
      const changed = this.contract?.id !== id;
      if (changed) this.add('contract', 'Tracking', title);
      if (
        (objective || progress) &&
        (changed || this.contract.objective !== objective || this.contract.progress !== progress)
      )
        this.add('contract', 'Objective', [objective, progress].filter(Boolean).join(' · '));
      this.contract = { id, title, objective, progress };
    } else if (a && c === null && this.contract) {
      this.add('contract', 'Tracking ended', this.contract.title);
      this.contract = null;
    }
    // The adapter can deliver an older coalesced life event ahead of the current packet.
    for (const e of [f.life_event, ...(f.events?.events || [])]) {
      if (!e || !Object.hasOwn(life, e.type)) continue;
      this.count(e.type);
      this.add('health', life[e.type], here);
    }
  }
  fuel(sample, prev, landed) {
    const { hydrogen: h, time } = sample;
    const low = [];
    for (const fuel of ['hydrogen', 'quantum']) {
      const level = sample[fuel];
      if (level == null) continue;
      this.count(fuel, prev?.[fuel] != null ? Math.max(0, prev[fuel] - level) : 0);
      if (level <= RESERVE) {
        low.push(fuel);
        if (!this.lowFuel.includes(fuel))
          this.add(fuel, 'Low ' + fuel, Math.round(level * 100) + '% remaining');
      }
    }
    this.lowFuel = low;
    // Short, contiguous airborne samples only. No projected jump range from idle QT.
    this.endurance = this.burnRate = null;
    if (!prev || h == null || prev.hydrogen == null || h > prev.hydrogen || landed) this.tank = [];
    if (h == null || landed) return;
    const history = this.tank;
    if (!history.length || time - history.at(-1).time >= 500) history.push({ time, h });
    while (history.length && time - history[0].time > WINDOW) history.shift();
    const first = history[0];
    if (!first || time - first.time < 15000 || first.h - h < 0.0001) return;
    const rate = ((first.h - h) * 60000) / (time - first.time);
    this.burnRate = (rate * 100).toFixed(2) + '%/min';
    const minutes = h / rate;
    this.endurance = minutes < 1 ? '<1 min' : '~' + Math.round(minutes) + ' min';
  }
  flight(f, v, point, prev, approach, audio) {
    const state = v.flight?.state,
      travel = v.quantum_travel;
    for (const summary of [this.log, this.current]) {
      if (finite(point.velocity)) summary.speed = Math.max(summary.speed || 0, Math.abs(point.velocity));
      if (finite(point.g)) summary.g = Math.max(summary.g || 0, Math.abs(point.g));
    }
    if (this.place) {
      this.current.origin ||= this.place;
      this.current.lastPlace = this.place;
    }
    this.fuel(point, prev, state?.is_landed);
    if (prev?.hull != null && point.hull != null && point.hull < prev.hull) {
      this.count('damage', prev.hull - point.hull);
      const prior = this.log.events[0];
      // Coalesce consecutive hits so a sustained burst doesn't evict the log.
      if (prior?.kind === 'hull' && point.time - prior.time < 2000) this.log.events.shift();
      this.add('hull', 'Hull damage', Math.round(point.hull * 100) + '% remaining');
    }
    const alerts = this.warnings.read(
      v,
      this.ship,
      { hull: audio?.hull ?? 30, gforce: audio?.gforce ?? 7 },
      point.time,
    );
    if (alerts.includes('hull'))
      this.add('warning', 'Low hull', Math.round(point.hull * 100) + '% remaining');
    if (alerts.includes('shield')) {
      this.count('breaks');
      this.add('shields', 'Shield break');
    }
    if (alerts.includes('missile')) this.add('warning', 'Missile warning');
    if (alerts.includes('gforce')) this.add('warning', 'High G', point.g.toFixed(1) + ' G');
    for (const kind of ['DECOY', 'NOISE']) {
      const current = charges(f.weapons, kind),
        old = this.lastCharges[kind];
      if (prev && current && old?.count === current.count && current.amount < old.amount) {
        const n = old.amount - current.amount;
        this.count(kind, n);
        this.add(kind.toLowerCase(), kind === 'DECOY' ? 'Decoy deployed' : 'Noise deployed', '× ' + n);
      }
      this.lastCharges[kind] = current;
    }
    if (travel?.state === 'TRAVELING' && !this.inJump) {
      this.count('jumps');
      this.add('quantum', 'Quantum travel', short(travel.destination?.display_name));
    }
    if (travel?.state) this.inJump = travel.state === 'TRAVELING';
    point.jump = this.inJump;
    if (prev?.jump && travel?.state && !point.jump) this.add('quantum', 'Quantum exit', this.place);
    if (prev?.landed === false && state?.is_landed === true) {
      const t = approach?.touchdown;
      const sink = finite(t?.sink) ? ' · ' + t.sink.toFixed(1) + ' m/s' : '';
      this.count('landings');
      this.add('landing', (short(t?.label) || 'Unrated') + ' touchdown' + sink, this.place);
    }
    point.landed = state?.is_landed;
  }
  observe(s, now = performance.now()) {
    const f = s.frame || {},
      shard = f.game?.debug?.shard_id || f.game?.debug?.shard_name;
    const key = s.demo ? 'demo' : s.connected ? 'live:' + s.session : null;
    if (this.key !== key || (shard && this.shard && shard !== this.shard) || now < this.now) {
      this.checkpoint();
      this.clearSession(key);
    }
    if (!key) return null;
    const seq = f.header?.sequence;
    if (!s.demo && ((seq != null && this.sequence === seq) || (seq == null && this.seen.has(f)))) return null;
    if (seq == null) this.seen.add(f);
    this.sequence = seq;
    this.shard = shard || this.shard;
    const dt = now - this.now;
    this.now = now;
    this.diagnosis = diagnose(f.game?.debug);
    const v = s.station === 'ship' ? f.vehicle?.state : null;
    const name = short(v?.name || v?.class_name) || 'Vehicle';
    const ship = v ? JSON.stringify([v.class_name, name, f.actor?.state?.seat_name]) : null;
    const changed = ship !== this.ship || this.station !== s.station;
    if (dt > GAP || changed) {
      this.previous = null;
      this.warnings.reset();
    }
    let debrief = null;
    if (changed) {
      this.cached = null;
      if (this.current) {
        const summary = this.current.name + ' · ' + duration(this.current.aboard);
        this.add('pilot', 'Left controls', summary);
        if (s.station === 'pilot' || s.station === 'gunner') debrief = summary + ' · Debrief in LOG';
      }
      this.resetLeg();
      this.station = s.station;
      if (v) {
        this.ship = ship;
        this.current = { name, aboard: 0 };
        this.log.flights.unshift(this.current);
        if (this.log.flights.length > 50) this.log.flights.pop();
        this.add('pilot', 'At controls', name);
      }
    } else if (v && this.previous) this.count('aboard', dt);
    if (s.station === 'standby') {
      if (changed) this.checkpoint();
      return null;
    }
    const seed = s.demo && !this.samples.length && finite(v?.flight?.instruments?.speed) && !s.flying;
    this.log.begin ??= seed ? now - WINDOW : now;
    this.actors(f);
    const seat = v
      ? name
      : s.station === 'gunner'
        ? 'Gunner'
        : f.actor?.state?.locomotion === 'EVA'
          ? 'EVA'
          : 'On foot';
    const point = capture(f, v, now, seat, this.place);
    if (v) this.flight(f, v, point, this.previous, s.approach, s.audioSettings);
    this.previous = point;
    const samples = this.samples;
    // A static demo has no clock or stream. Provide an illustrative trace
    // once, only for the isolated demo cockpit. Never pad a live replay.
    if (seed) {
      this.count('aboard', WINDOW);
      for (const event of this.log.events) event.time = this.log.begin;
      for (let t = WINDOW; t > 0; t -= 100) {
        const factor = 1 - 0.35 * (1 - Math.cos(t / 4700));
        samples.push({ ...point, time: now - t, velocity: point.velocity * factor });
      }
    }
    // One sample per 100 ms. Pin incidents to their exact sample rather
    // than showing the frame immediately before an impact when tapped.
    const incident = this.log.events[0]?.time === now;
    if (!samples.length || changed || incident || now - samples.at(-1).time >= 100) {
      this.cached = null;
      samples.push(point);
      while (samples.length > 710 || samples[0].time < now - WINDOW) samples.shift();
    }
    if (debrief || now - this.lastSave >= 15000) {
      this.checkpoint();
      this.lastSave = now;
    }
    return debrief;
  }
  pause() {
    clearInterval(this.timer);
    this.timer = null;
  }
  live() {
    this.pause();
    this.cached = this.clip = this.clipEvents = this.selected = null;
    this.history = this.confirm = false;
  }
  seek(time) {
    this.pause();
    if (!this.samples.length) return;
    // Paused replay owns a short immutable copy. The live stream keeps running.
    this.clip ??= this.samples.slice();
    this.clipEvents ??= this.log.events.slice();
    this.cursor = Math.max(this.clip[0].time, Math.min(time, this.clip.at(-1).time));
  }
  play() {
    if (this.timer) return this.pause();
    if (this.samples.length < 2) return;
    if (!this.clip || this.cursor >= this.clip.at(-1).time)
      this.seek(this.clip?.[0].time ?? this.samples[0].time);
    const start = performance.now(),
      offset = this.cursor;
    this.timer = setInterval(() => {
      if (!document.getElementById('log-panel')) return this.live();
      this.cached = null;
      const end = this.clip.at(-1).time;
      this.cursor = Math.min(end, offset + performance.now() - start);
      if (this.cursor >= end) this.pause();
      document.dispatchEvent(new Event('log-update'));
    }, 100);
  }
  handle(s, d) {
    if (!d.log) return false;
    this.cached = null;
    if (d.log !== 'erase') this.confirm = false;
    if (d.log === 'seek' && this.samples.length && finite(Number(d.value))) {
      this.seek((this.clip || this.samples)[0].time + Number(d.value));
      if (typeof document !== 'undefined') document.dispatchEvent(new Event('log-update'));
    }
    if (d.log === 'event' && finite(Number(d.time))) this.seek(Number(d.time));
    if (d.log === 'play') this.play();
    if (d.log === 'live') this.live();
    if (d.log === 'store') {
      this.persist = !this.persist;
      this.save();
      if (this.persist) this.checkpoint();
    }
    if (d.log === 'erase') {
      if (!this.confirm) this.confirm = true;
      else {
        this.confirm = false;
        this.persist = false;
        this.selected = null;
        this.archive = [];
        this.save();
      }
    }
    if (d.log === 'channel') this.channel = d.channel;
    if (d.log === 'history') this.history = !this.history;
    if (d.log === 'session') {
      this.history = false;
      this.live();
      this.selected = this.archive.find((x) => x.started === Number(d.time)) || null;
    }
    return true;
  }
  modal(s) {
    return (this.cached ??= logModal(this, s));
  }
  panel(s) {
    return logPanel(this, s);
  }
}
