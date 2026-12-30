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

// Moving scale for the forward reticle. Reuse a narrow set of 10° labels
// either side of the index. Only translate the strip between divisions.
export function bearingTape(host) {
  const tape = document.createElement('div');
  tape.className = 'bearing-tape';
  tape.setAttribute('aria-hidden', 'true');
  tape.hidden = true;
  const strip = document.createElement('div');
  tape.append(strip);
  host.append(tape);
  const labels = Array.from({ length: 7 }, () => {
    const slot = document.createElement('span');
    strip.append(slot);
    return slot;
  });
  const heading = new Heading();
  let frame, last;
  function draw(at) {
    const degrees = heading.sample(at);
    const step = Math.round(degrees / 10);
    if (last !== step) {
      last = step;
      labels.forEach((label, i) => {
        const d = (((step + i - 3) % 36) + 36) % 36;
        label.textContent = d % 9 ? String(d * 10).padStart(3, '0') : ['N', 'E', 'S', 'W'][d / 9];
      });
    }
    strip.style.transform = 'translateX(' + (step * 10 - degrees) * 6 + 'px)';
    frame = heading.active ? requestAnimationFrame(draw) : 0;
  }
  return (degrees, still) => {
    const now = performance.now();
    if (!heading.set(degrees, now, still)) return;
    if (frame) cancelAnimationFrame(frame);
    tape.hidden = heading.target === null;
    if (!tape.hidden) draw(now);
  };
}
