import assert from 'node:assert/strict';
import { Heading } from '../web/heading.js';

const heading = new Heading();
const near = (x, y) => assert(Math.abs(x - y) < 1e-6, `${x} should be close to ${y}`);
heading.set(359, 0);
near(heading.sample(0), 359);
heading.set(1, 50);
near(heading.sample(75), 360);
near(heading.sample(100), 361);
assert.equal(heading.active, false);
heading.set(359, 100);
near(heading.sample(110), 360.6);
heading.set(4, 125); // reverse while a turn is still being drawn
near(heading.sample(125), 360.6);
near(heading.sample(140), 361.62);
near(heading.sample(175), 364);
heading.set(170, 190);
near(heading.sample(190), 170);
heading.set(169, 205, true);
near(heading.sample(205), 169);
heading.set(null, 215);
near(heading.sample(215), 0);
heading.set(7, 220);
near(heading.sample(220), 7);
heading.set(8, 500);
near(heading.sample(500), 8);
assert.equal(heading.active, false);
heading.set(7.3, 550);
near(heading.sample(600), 7.3);
assert.equal(heading.set(7.3, 600), false);
assert.equal(heading.active, false);

const north = new Heading();
north.set(359.8, 0);
north.set(0, 50);
near(north.sample(75), 359.9);
near(north.sample(100), 360);
assert.equal(north.set(0, 600), false);
assert.equal(north.set(360, 650), false);
north.set(0.2, 700);
near(north.sample(725), 360.1);

// Perfectly paced frames across multiple wraparounds. Interpolated motion
// should be uniform and finish exactly one 20 Hz sample behind live heading.
for (const direction of [1, -1]) {
  const sweep = new Heading();
  sweep.set(354, 0);
  for (let i = 1; i <= 180; i++) {
    const raw = (354 + i * direction * 3 + 720) % 360;
    sweep.set(raw, i * 50);
    for (let f = 1; f <= 3; f++) {
      const now = i * 50 + (f * 50) / 3;
      near(sweep.sample(now), 354 + direction * (3 * (i - 1) + f));
    }
  }
  assert.equal(sweep.active, false);
}
console.log(
  'PASS: 20 Hz headings to 60 Hz frames, wrap, reversal, cut, pause, reduced motion, tracking toggle and idle',
);
