// The telemetry stream is normally 20 Hz. Interpolate only between known
// headings for one sample period. Never extrapolate a turn past the last fix.
const PERIOD = 50;
const CUT = 45;
const arc = (degrees) => (((degrees % 360) + 540) % 360) - 180;

export class Heading {
  constructor() {
    this.target = null;
    this.current = 0;
    this.active = false;
  }
  set(raw, now, reduced = false) {
    if (!Number.isFinite(raw)) {
      const changed = this.target !== null;
      this.target = null;
      this.active = false;
      this.current = 0;
      return changed;
    }
    const fresh = this.target == null || now - this.last > PERIOD * 4;
    this.last = now;
    const delta = arc(raw - (this.target ?? 0));
    // 360° and 0° are the same bearing. Keep the unwrapped angle stable
    // when a stationary ship starts sending readings again after a gap.
    if (this.target != null && Math.abs(delta) < 1e-6 && !(this.active && (fresh || reduced))) return false;
    if (fresh || reduced || Math.abs(delta) >= CUT) {
      this.current = this.target = raw;
      this.active = false;
      return true;
    }
    // Continue an unfinished segment up to the packet timestamp. On a
    // reversal restart from the visible pose to avoid one extra forward step.
    const reversing = this.active && delta * (this.target - this.start) < 0;
    this.start = reversing ? this.current : this.sample(now);
    this.at = now;
    this.target = this.start + arc(raw - this.start);
    this.active = this.target !== this.start;
    return true;
  }
  sample(now) {
    if (!this.active) return this.current;
    const t = (now - this.at) / PERIOD;
    if (t >= 1) {
      this.active = false;
      this.current = this.target;
    } else this.current = this.start + (this.target - this.start) * Math.max(0, t);
    return this.current;
  }
}
