import { shipClass, thresholds } from './ship-classes.js';

// Odyssey presets, in metres, metres per second and seconds. The SDK supplies
// a vertical rate and terrain height directly below, never a projected route.
export const approachDefaults = Object.freeze({
  autoGear: true,
  autoDescent: true,
  altitude: 500,
  shipClass: 'auto',
  thresholds,
});

const deployment = ['DEPLOYING', 'DEPLOYED'];
const retraction = ['RETRACTING', 'RETRACTED'];
const milestones = [500, 100, 50, 20, 10];
const severity = { sink: 1, terrain: 2, pullup: 3 };
const descentMs = 1500;
const resetMs = 2000;
const maxGapMs = 750;
const number = (n) => (Number.isFinite(n) ? n : null);
const positive = (n) => Number.isFinite(n) && n > 0;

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

  read(vehicle, session, settings = approachDefaults, now = performance.now()) {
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
    const i = flight?.instruments;
    // Radar is a non-optional protobuf float. Zero alone can mean an absent
    // reading. Optional ASL is the SDK's near-planet signal, including airless
    // moons and below-sea-level terrain. Do not substitute ASL for clearance.
    const radar = Number.isFinite(i?.altitude) && positive(i?.radar_altitude) ? i.radar_altitude : null;
    const vsi = number(i?.vertical_speed_indicator);
    const sink = radar !== null && landed !== true && vsi < 0 ? -vsi : 0;
    const seconds = sink > 0 ? number(radar / sink) : null;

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
    const touchdown = landed === true && prev?.landed === false;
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
    if (sink >= 4 && seconds !== null) {
      if (seconds <= urgent) warning = 'pullup';
      else if (seconds <= caution) warning = 'terrain';
      else if (active && sink >= 8 && seconds <= 1.5 * caution) warning = 'sink';
    }
    if (radar !== null && vsi !== null && (sink < 2 || seconds > 1.8 * caution)) {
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
    this.previous = { at: now, landed, gear, radar };
    return {
      active,
      source: this.source,
      shipClass: size,
      known: !!this.detected,
      radar,
      vsi,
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
