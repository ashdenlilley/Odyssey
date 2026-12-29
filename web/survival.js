// Game alert defaults, adjustable independently of Star Citizen's own HUD.
// Radiation is the raw SDK rate. No physical unit is specified by the game.
export const ranges = {
  health: ['Health', 30, 5, 95, 5, '%'],
  oxygen: ['Blood oxygen', 85, 5, 99, 1, '%'],
  cold: ['Low core temp', 34, 20, 36, 0.5, '°C'],
  hot: ['High core temp', 39, 37, 55, 0.5, '°C'],
  radiation: ['Radiation rate', 0.1, 0.01, 20, 0.01, ''],
  thirst: ['Hydration', 25, 5, 95, 5, '%'],
  hunger: ['Nutrition', 20, 5, 95, 5, '%'],
  slow: ['Low heart rate', 40, 5, 75, 5, 'bpm'],
  fast: ['High heart rate', 165, 80, 255, 5, 'bpm'],
  air: ['Unsafe atmosphere'],
  downed: ['Incapacitation'],
};
export const survivalLabels = {
  health: 'Low health',
  oxygen: 'Low oxygen',
  cold: 'Core temp low',
  hot: 'Core temp high',
  radiation: 'Radiation',
  thirst: 'Dehydration',
  hunger: 'Hunger',
  slow: 'Heart rate low',
  fast: 'Heart rate high',
  air: 'Unsafe atmosphere',
  downed: 'Pilot downed',
  dead: 'Pilot deceased',
};
export const limits = Object.fromEntries(
  Object.entries(ranges)
    .filter(([, spec]) => spec.length > 1)
    .map(([id, [, base]]) => [id, base]),
);
const pct = (g) =>
  g?.max > 0 && Number.isFinite(g.current) ? Math.min(100, (100 * g.current) / g.max) : null;
const raised = new Set(['hot', 'fast', 'radiation']);

// One announcement on entry. Clear only after returning past the safe side
// of a deadband. Never synthesize zero gauges from missing messages.
export class Survival {
  constructor() {
    this.reset();
  }
  reset(session) {
    this.session = session;
    this.previous = new Set();
    this.last = {};
    this.event = null;
    this.until = 0;
    this.lastLife = null;
  }
  read(frame, session, config, now = performance.now()) {
    if (
      !frame ||
      !frame.actor ||
      frame.vehicle?.state ||
      frame.turret ||
      frame.actor.state?.crew_role === 'PILOT'
    ) {
      this.reset();
      return { active: [], events: [] };
    }
    if (session !== this.session) this.reset(session);
    const v = frame.actor.vitals,
      e = frame.actor.environment;
    // A UI wake may include a transition from a superseded frame. Repainting
    // settings or receiving an action result must not extend its lifetime.
    const eventsFrame = frame.life_event || frame.events;
    const seq = frame.life_event?.sequence ?? frame.header?.sequence ?? eventsFrame;
    if (eventsFrame && this.lastLife !== seq) {
      this.lastLife = seq;
      for (const ev of frame.life_event ? [frame.life_event] : frame.events.events || []) {
        if (['ACTOR_SPAWN', 'ACTOR_RESPAWN'].includes(ev.type)) this.event = null;
        if (['ACTOR_DOWNED', 'ACTOR_DEAD'].includes(ev.type)) {
          this.event = ev.type === 'ACTOR_DOWNED' ? 'downed' : 'dead';
          this.until = now + 5500;
        }
      }
    }
    if (now >= this.until) this.event = null;
    const measurements = {
      oxygen: pct(v?.oxygen),
      health: pct(v?.health),
      hot: v?.body_temperature?.current,
      cold: v?.body_temperature?.current,
      radiation: e?.ambient_radiation_rate,
      fast: v?.heart_rate,
      slow: v?.heart_rate,
      thirst: pct(v?.thirst),
      hunger: pct(v?.hunger),
    };
    const enabled = (id) => !config.disabled.includes(id);
    const active = [],
      events = [];
    if (this.event && enabled('downed')) active.push(this.event);
    if (e?.breathable_atmosphere === false && enabled('air')) active.push('air');
    for (const [id, x] of Object.entries(measurements)) {
      if (!enabled(id) || !Number.isFinite(x)) continue;
      const limit = config.limits[id];
      const margin = this.previous.has(id)
        ? id === 'radiation'
          ? Math.min(0.005, limit / 2)
          : ['hot', 'cold'].includes(id)
            ? 0.25
            : 2
        : 0;
      if (raised.has(id) ? x >= limit - margin : x <= limit + margin) active.push(id);
    }
    for (const id of active) {
      if (!this.previous.has(id) && now - (this.last[id] ?? -Infinity) >= 10000) {
        events.push(id);
        this.last[id] = now;
      }
    }
    this.previous = new Set(active);
    return { active, events };
  }
}
