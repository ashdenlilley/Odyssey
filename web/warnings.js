export function missileActive(vehicle) {
  return /^(MINOR|MAJOR)_(FLASHING|ON)$/.test(vehicle?.annunciators?.misl);
}
// State is scoped to the actual telemetry session and vehicle, not the GLB override.
export class WarningMonitor {
  constructor() {
    this.reset();
  }
  reset(id) {
    this.id = id;
    this.latched = {};
    this.last = {};
    this.protected = [];
  }
  read(vehicle, session, thresholds, now = performance.now()) {
    if (!vehicle) {
      this.reset();
      return [];
    }
    const id = JSON.stringify([session, vehicle.class_name, vehicle.name]);
    if (this.id !== id) this.reset(id);
    const events = [];
    const edge = (key, active, clear, interval) => {
      if (clear) this.latched[key] = false;
      if (!active || this.latched[key]) return;
      this.latched[key] = true;
      if (now - (this.last[key] ?? -Infinity) < interval) return;
      this.last[key] = now;
      events.push(key);
    };
    const misl = vehicle.annunciators?.misl;
    edge('missile', missileActive(vehicle), misl === 'OFF' || misl === 'NOMINAL', 2400);
    if (Number.isFinite(vehicle.health)) {
      const percent = vehicle.health * 100;
      edge('hull', percent <= thresholds.hull, percent >= thresholds.hull + 5, 10000);
    }
    // A depleted face at login, loss of data, NAV mode or a deliberate
    // shield power-down must not be interpreted as a new combat break.
    const shields = vehicle.shields;
    if (
      !shields ||
      vehicle.master_mode?.mode === 'NAVIGATION' ||
      vehicle.power?.powerplants === false ||
      vehicle.power?.shield_generators === false ||
      vehicle.power?.shield_emitters === false
    ) {
      this.protected = [];
    } else {
      const ratios = [shields.level, ...(shields.faces || [])];
      if (this.protected.length !== ratios.length) this.protected = ratios.map(() => false);
      let broke = false;
      ratios.forEach((ratio, index) => {
        if (!Number.isFinite(ratio)) this.protected[index] = false;
        else if (ratio >= 0.05) this.protected[index] = true;
        else if (ratio <= 0.0001 && this.protected[index]) {
          broke = true;
          this.protected[index] = false;
        }
      });
      edge('shield', broke, true, 1800);
    }
    const boost = vehicle.flight?.instruments?.boost;
    if (boost)
      edge(
        'boost',
        boost.critical === true || boost.reserves === 0,
        boost.critical !== true && boost.reserves > 0.1,
        4000,
      );
    const g = vehicle.flight?.instruments?.g_meter?.current;
    if (Number.isFinite(g))
      edge('gforce', Math.abs(g) >= thresholds.gforce, Math.abs(g) < thresholds.gforce - 1, 5000);
    return events;
  }
}
