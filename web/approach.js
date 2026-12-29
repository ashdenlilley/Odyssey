import { shipClass, thresholds } from './ship-classes.js';

// Odyssey presets, in metres, metres per second and seconds. The SDK supplies
// a vertical rate and terrain height directly below, never a projected route.
export const approachDefaults = Object.freeze({
  autoGear: true,
  autoDescent: true,
  altitude: 500,
  shipClass: 'auto',
  checklist: Object.freeze(['gear', 'lights']),
  thresholds,
});

const deployment = ['DEPLOYING', 'DEPLOYED'];
const retraction = ['RETRACTING', 'RETRACTED'];
const milestones = [500, 100, 50, 20, 10];
const severity = { unstable: 1, sink: 2, clearance: 3, terrain: 4, pullup: 5 };
export const traceMs = 5000;
export const terrainRate = 4;
const descentMs = 1500;
const resetMs = 2000;
const maxGapMs = 750;
const number = (n) => (Number.isFinite(n) ? n : null);
const positive = (n) => Number.isFinite(n) && n > 0;

// Compare independent halves of the most recent second. A single cliff edge,
// noisy return or sample discontinuity is not a sustained rate of closure.
function trend(trace) {
  const end = trace.at(-1);
  if (!end) return {};
  const first = trace.findIndex((x) => end.at - x.at <= 1000);
  const start = trace[first];
  const duration = end.at - start.at;
  if (duration < 600) return {};
  const mid = trace.find((x) => x.at - start.at >= duration * 0.4);
  if (end.at - mid.at < duration * 0.25) return {};
  const rate = (a, b) => (1000 * (a.radar - b.radar)) / (b.at - a.at);
  const closure = rate(start, end);
  const consistent = Math.abs(rate(start, mid) - rate(mid, end)) <= Math.max(3, 0.35 * Math.abs(closure));
  // Compare with the *same* interval of vertical motion. Comparing the
  // lagging radar trend only with the latest VSI produces false flare alarms.
  let displacement = 0;
  for (let i = first + 1; i < trace.length; i++) {
    const a = trace[i - 1],
      b = trace[i];
    if (a.vsi == null || b.vsi == null) {
      displacement = null;
      break;
    }
    displacement += ((a.vsi + b.vsi) / 2) * (b.at - a.at);
  }
  return {
    closure: consistent ? number(closure) : null,
    meanVsi: displacement == null ? null : displacement / duration,
    accelerating: displacement != null && start.vsi - end.vsi >= 3,
  };
}

// The SDK has no touchdown force. Snapshot the last airborne measurement,
// before the game may zero the instruments, and grade only measured sink.
function touchdownSummary(prev) {
  const sink = prev.radar != null && prev.vsi != null && prev.vsi <= 0 ? Math.abs(prev.vsi) : null;
  const label = sink == null ? 'Unrated' : sink <= 2 ? 'Soft' : sink <= 4 ? 'Firm' : 'Hard';
  return { label, sink, speed: prev.speed, height: prev.radar, gear: prev.gear };
}

function limits(size, overrides) {
  const defaults = thresholds[size];
  const caution = overrides?.[size]?.caution ?? defaults.caution;
  const urgent = overrides?.[size]?.urgent ?? defaults.urgent;
  return Number.isInteger(caution) &&
    Number.isInteger(urgent) &&
    urgent >= 1 &&
    urgent < caution &&
    caution <= 60
    ? { caution, urgent }
    : defaults;
}

export class Approach {
  constructor() {
    this.reset();
  }

  reset() {
    this.id = null;
    this.detected = null;
    this.pending = false;
    this.source = null;
    this.previous = null;
    this.trace = [];
    this.unstableSince = null;
    this.missingSince = null;
    this.descending = this.climbing = this.clearSince = null;
    this.skipGear = this.skipDescent = false;
    this.peak = 0;
    this.called = new Set();
    this.lastCall = -Infinity;
  }

  // Resolve against the next read, including when no new packet has arrived.
  toggle() {
    this.pending = !this.pending;
  }

  read(vehicle, session, settings = approachDefaults, now = performance.now(), sequence) {
    const eligible = !!vehicle && (vehicle.type === 'SPACESHIP' || (!vehicle.type && !!vehicle.flight));
    const id = eligible ? JSON.stringify([session, vehicle.class_name || vehicle.name]) : null;
    const toggle = this.pending && eligible && (this.id === null || this.id === id);
    this.pending = false;
    if (id !== this.id) {
      this.reset();
      this.id = id;
      if (eligible) this.detected = shipClass(vehicle);
    }

    const size = Object.hasOwn(thresholds, settings.shipClass)
      ? settings.shipClass
      : this.detected || 'medium';
    const { caution, urgent } = limits(size, settings.thresholds);
    const altitude =
      Number.isInteger(settings.altitude) && settings.altitude >= 50 && settings.altitude <= 3000
        ? settings.altitude
        : approachDefaults.altitude;
    const autoGear = settings.autoGear ?? approachDefaults.autoGear;
    const autoDescent = settings.autoDescent ?? approachDefaults.autoDescent;
    const flight = eligible ? vehicle.flight : null;
    const state = flight?.state;
    const gear = deployment.includes(state?.gear) || retraction.includes(state?.gear) ? state.gear : null;
    const landed = typeof state?.is_landed === 'boolean' ? state.is_landed : null;
    const lamp = vehicle?.annunciators?.prox;
    const prox = eligible && /^(OFF|NOMINAL|(MINOR|MAJOR)_(FLASHING|ON))$/.test(lamp) ? lamp : null;
    const i = flight?.instruments;
    // Radar is a non-optional protobuf float. Zero alone can mean an absent
    // reading. Optional ASL is the SDK's near-planet signal, including airless
    // moons and below-sea-level terrain. Do not substitute ASL for clearance.
    const radar = Number.isFinite(i?.altitude) && positive(i?.radar_altitude) ? i.radar_altitude : null;
    const vsi = number(i?.vertical_speed_indicator);
    const sink = radar !== null && landed !== true && vsi < 0 ? -vsi : 0;
    const seconds = sink > 0 ? number(radar / sink) : null;

    // Settings and touch interactions can repaint a packet several times.
    // Only a new sequence may advance the sampling clock or trigger contact.
    const repeated = sequence != null && sequence === this.previous?.sequence;
    if (repeated) now = this.previous.at;
    const gap = this.previous && (now < this.previous.at || now - this.previous.at > maxGapMs);
    if (gap) this.descending = this.climbing = this.clearSince = null;
    // A brief hole in radar data should not close the panel. A sustained
    // loss of planetary data ends only a descent-triggered approach.
    if (radar == null || vsi == null) {
      this.missingSince ??= now;
      if (now - this.missingSince >= resetMs) {
        if (this.source === 'descent' && !landed) this.source = null;
        this.skipDescent = false;
        this.peak = 0;
        this.called.clear();
      }
    } else this.missingSince = null;
    const prev = gap ? null : this.previous;
    const down = deployment.includes(gear);
    const up = retraction.includes(gear);
    const touchdown = landed === true && prev?.landed === false && !repeated ? touchdownSummary(prev) : null;
    if (gap || radar == null || landed) this.trace = [];
    if (radar != null && !landed && !repeated) {
      // Bound storage and SVG updates even on high-frequency feeds.
      if (!this.trace.length || now - this.trace.at(-1).at >= 50) {
        while (this.trace.length && now - this.trace[0].at > traceMs) this.trace.shift();
        this.trace.push({ at: now, radar, vsi });
      }
    }
    const { closure = null, meanVsi, accelerating } = trend(this.trace);
    const retract = up && (deployment.includes(prev?.gear) || this.source === 'gear');
    const exit = this.source && (toggle || retract || (landed && prev?.landed !== true));
    const events = [];
    if (touchdown && this.source) events.push('touchdown');

    // A go-around or a new gear cycle is a new approach. Clearing LAND while
    // low must not let the other automatic rule bring it back on the next tick.
    if (vsi >= 2 && radar !== null && !landed) this.climbing ??= now;
    else this.climbing = null;
    const climbing = this.climbing !== null && now - this.climbing >= resetMs;
    const above = radar !== null && radar > altitude * 1.15;
    if (climbing || above) {
      this.skipDescent = false;
      if (this.source === 'descent') this.source = null;
      for (const mark of milestones) {
        if (radar > mark + Math.max(5, mark * 0.1)) this.called.delete(mark);
      }
      if (radar > 120) this.called.delete('gear');
    }
    if (up) this.skipGear = false;
    if (down) this.called.delete('gear');
    if (landed) {
      this.called.clear();
      this.peak = 0;
      this.skipGear = !up;
    }
    if (exit) {
      this.source = null;
      this.skipGear = !up;
      this.skipDescent = !above;
      this.descending = null;
    } else if (toggle) {
      this.source = 'manual';
    } else {
      if ((this.source === 'gear' && !autoGear) || (this.source === 'descent' && !autoDescent))
        this.source = null;
      if (autoDescent && !this.skipDescent && sink >= 1 && radar <= altitude) this.descending ??= now;
      else this.descending = null;
      if (!this.source && !landed) {
        if (autoGear && down && !this.skipGear) this.source = 'gear';
        else if (this.descending !== null && now - this.descending >= descentMs) this.source = 'descent';
      }
    }

    const active = !!this.source;
    // Terrain protection also runs in cruise. Never substitute total speed,
    // force-feedback intensity or a horizontal terrain change for sink rate.
    let warning = null;
    if (sink >= terrainRate && seconds !== null) {
      if (seconds <= urgent) warning = 'pullup';
      else if (seconds <= caution) warning = 'terrain';
      else if (active && sink >= 8 && seconds <= 1.5 * caution) warning = 'sink';
    }
    // Closure is measured directly below the ship, never projected ahead.
    // It can merit a caution in level flight but never a pull-up instruction.
    const losingClearance =
      radar != null &&
      radar <= 500 &&
      vsi != null &&
      meanVsi != null &&
      closure >= 4 &&
      closure + meanVsi >= Math.max(3, Math.abs(meanVsi) * 0.4) &&
      closure + vsi >= 3 &&
      radar / closure <= 1.5 * caution;
    if (losingClearance && (!warning || warning === 'sink')) warning = 'clearance';
    // Latch only after a sustained acceleration. A slower descent or a
    // go-around clears the advisory, even with no new gear cycle.
    if (gap || !active || radar == null || radar > 100 || sink < 4) this.unstableSince = null;
    else if (accelerating) this.unstableSince ??= now;
    else if (this.unstableSince != null && now - this.unstableSince < 250) this.unstableSince = null;
    if (!warning && this.unstableSince != null && now - this.unstableSince >= 250) warning = 'unstable';
    if (!warning && radar !== null && vsi !== null && (sink < 2 || seconds > 1.8 * caution)) {
      this.clearSince ??= now;
      if (now - this.clearSince >= resetMs) this.peak = 0;
    } else this.clearSince = null;
    if (warning && severity[warning] > this.peak) {
      this.peak = severity[warning];
      events.push(warning);
    }

    if (active && sink > 0) {
      if (!warning && sink >= 1 && radar <= 100 && gear === 'RETRACTED') {
        warning = 'gear';
        if (!this.called.has('gear')) events.push('gear');
        this.called.add('gear');
      }
      // A skipped sample may cross multiple bands. Consume all thresholds
      // but announce only the lowest one, and never over a higher priority cue.
      let call = null;
      for (const mark of milestones) {
        if (prev?.radar > mark && radar <= mark && !this.called.has(mark)) {
          this.called.add(mark);
          call = String(mark);
        }
      }
      if (call && !events.length && (!warning || warning === 'gear') && now - this.lastCall >= 600) {
        this.lastCall = now;
        events.push(call);
      }
    }
    if (!repeated) this.previous = { at: now, sequence, landed, gear, radar, vsi, speed: number(i?.speed) };
    return {
      active,
      source: this.source,
      shipClass: size,
      known: !!this.detected,
      radar,
      vsi,
      prox,
      closure,
      losingClearance,
      trace: this.trace.slice(),
      touchdown,
      seconds,
      gear,
      landed,
      caution,
      urgent,
      warning,
      events,
    };
  }
}
