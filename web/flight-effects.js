// Cues belong to one uninterrupted cockpit feed. Work with physical readings
// only: a trigger is not proof of a shot, and an empty shield on login does
// not imply a break. Angles and camera settings are never changed here.
const intensity = (n) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
const tail = (at, now, duration) => (at == null ? 0 : intensity(1 - (now - at) / duration));
const hit = (v) => /^(MINOR|MAJOR)_(FLASHING|ON)$/.test(v.annunciators?.hit);
const combatReady = (v) =>
  v.power?.powerplants !== false &&
  v.power?.shield_generators !== false &&
  v.power?.shield_emitters !== false &&
  v.master_mode?.mode !== 'NAVIGATION';
const dim = 0.46;

export class FlightEffects {
  constructor() {
    this.clear();
  }
  clear() {
    this.id = this.last = null;
    this.events = [];
    this.hull = this.entry = this.fade = this.recoil = this.shaker = null;
    this.energy = this.target = this.from = 1;
    this.shieldPower = this.shieldTarget = this.shieldFrom = 1;
    this.active = false;
  }
  read(vehicle, feedback, session, now, reduced) {
    const v = vehicle?.state ?? vehicle;
    const id = v ? JSON.stringify([session, v.class_name, v.name]) : null;
    const reset = !v || this.id !== id || now - this.at > 500 || reduced !== this.reduced;
    const { active, energy, shieldPower } = this;
    this.reduced = reduced;
    if (reset) this.clear();
    if (!v) return active || energy !== 1 || shieldPower !== 1;
    this.id = id;
    this.at = now;
    const enabled = combatReady(v);
    const power = v.power?.powerplants === false ? dim : 1;
    const shield = enabled ? 1 : 0.28;
    const faces = v.shields?.faces?.length ? v.shields.faces : [v.shields?.level];
    const density = v.flight?.instruments?.atmospheric_density;
    const last = this.last;
    this.last = { health: v.health, hit: hit(v), faces: enabled ? faces.slice(0, 4) : [], density };
    if (!last || reduced) {
      this.energy = this.target = power;
      this.shieldPower = this.shieldTarget = shield;
    } else {
      if (this.target !== power || this.shieldTarget !== shield) {
        this.from = this.energy;
        this.target = power;
        this.shieldFrom = this.shieldPower;
        this.shieldTarget = shield;
        this.fade = now;
        this.active = true;
      }
      if (
        (hit(v) && !last.hit) ||
        (Number.isFinite(v.health) && Number.isFinite(last.health) && v.health < last.health - 0.0001)
      ) {
        this.hull = now;
        this.active = true;
      }
      if (!Number.isFinite(density) || density < 0) this.entry = null;
      else if (Number.isFinite(last.density) && last.density >= 0 && last.density > 0 !== density > 0) {
        this.entry = { at: now, direction: density > 0 ? 1 : -1 };
        this.active = true;
      }
      if (!enabled || last.faces.length !== faces.length) this.events = [];
      else
        this.last.faces.forEach((value, i) => {
          const previous = last.faces[i];
          if (!Number.isFinite(value) || !Number.isFinite(previous)) {
            this.events[i] = null;
            return;
          }
          if (value === previous) return;
          // A gradual recharge gets one traveling band instead of a band
          // restarted at the foot of the panel for every 20 Hz packet.
          const sign = Math.sign(value - previous);
          const broken = value <= 0.0001 && previous > 0.0001;
          const old = this.events[i];
          if (sign > 0 && old?.sign === sign && now - old.at < 460) return;
          this.events[i] = {
            at: now,
            sign,
            broken,
            gain: sign > 0 ? 1 : Math.min(1, 0.28 + 5 * (previous - value)),
          };
          this.active = true;
        });
    }
    if (!reduced) {
      for (const [field, value] of [
        ['recoil', feedback?.gunfire],
        ['shaker', feedback?.stick_shaker],
      ]) {
        if (intensity(value) > 0) {
          this[field] = { at: now, gain: intensity(value) };
          this.active = true;
        }
      }
    }
    return this.active || active || this.energy !== energy || this.shieldPower !== shieldPower;
  }
  // The uniforms animate a cached hull. Recoil and shaker are measured in
  // display pixels. They don't require a heavy capital-ship geometry pass.
  apply(now, hull, glass, reduced) {
    const pulse = (at, period) => (reduced ? 0 : tail(at, now, period));
    const fade = pulse(this.fade, 360);
    this.energy = this.target + (this.from - this.target) * fade;
    this.shieldPower = this.shieldTarget + (this.shieldFrom - this.shieldTarget) * fade;
    const impact = pulse(this.hull, 320);
    const entry = this.entry ? this.entry.direction * pulse(this.entry.at, 1800) : 0;
    const recoil = this.recoil ? this.recoil.gain * pulse(this.recoil.at, 125) : 0;
    const shaker = this.shaker ? this.shaker.gain * pulse(this.shaker.at, 155) : 0;
    hull.response.value.set(this.energy, impact, entry, recoil);
    hull.shake.value.set(shaker * Math.sin(now * 0.112), shaker * Math.cos(now * 0.137));
    glass.energy.value = this.shieldPower;
    this.active = !!(fade || impact || entry || recoil || shaker);
    for (let i = 0; i < 4; i++) {
      const event = this.events[i];
      const gain = event ? pulse(event.at, event.broken ? 710 : event.sign > 0 ? 460 : 275) : 0;
      glass.wave.value.setComponent(i, gain ? gain * event.sign * event.gain : 0);
      glass.fracture.value.setComponent(i, event?.broken ? gain : 0);
      if (gain) this.active = true;
    }
    return this.active;
  }
}
