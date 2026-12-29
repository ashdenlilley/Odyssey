import assert from 'node:assert/strict';
import { WarningMonitor } from '../web/warnings.js';
import { Watch } from '../web/monitor.js';
import { sample } from '../web/data.js';
const m = new WarningMonitor(),
  v = sample().vehicle.state;
const read = (time, session = 1) => m.read(v, session, { hull: 30 }, time);
const g = v.flight.instruments.g_meter;
// Legacy preferences must not turn flight instrumentation into an alert.
const watch = new Watch(),
  state = {
    frame: { vehicle: { state: v } },
    approach: {},
    recorder: {},
    audioSettings: { hull: 30, gforce: 2 },
  };
watch.reset();
for (const [now, load] of [18, 0, -18].entries()) {
  g.current = load;
  const events = m.read(v, 1, state.audioSettings, now);
  assert.deepEqual(events, []);
  assert.deepEqual(watch.read(state, v, [], events, now), []);
  assert.deepEqual(watch.active, []);
  assert.deepEqual(watch.history, []);
}
g.current = 1;
m.reset();
assert.deepEqual(read(0), []);
v.annunciators.misl = 'MAJOR_FLASHING';
v.health = 0.3;
v.shields.faces[0] = 0;
assert.deepEqual(read(20), ['missile', 'hull', 'shield']);
v.annunciators.misl = 'MAJOR_ON';
assert.deepEqual(read(20000), [], 'steady alarms do not retrigger');
v.annunciators.misl = 'OFF';
v.health = 0.33;
v.shields.faces[0] = 0.02;
assert.deepEqual(read(20100), []);
v.health = 0.2;
v.shields.faces[0] = 0;
assert.deepEqual(read(20300), [], 'hysteresis');
v.health = 0.5;
v.shields.faces[0] = 1;
read(21000);
v.health = 0.2;
v.shields.level = 0;
assert.deepEqual(read(21100), ['hull', 'shield']);
v.annunciators.misl = 'MINOR_ON';
assert.deepEqual(read(21150), ['missile']);
v.annunciators.misl = 'NOMINAL';
read(21200);
v.annunciators.misl = 'MINOR_FLASHING';
assert.deepEqual(read(21250), [], 'cooldown');
v.annunciators.misl = 'OFF';
v.health = 1;
assert.deepEqual(read(22000, 2), [], 'no shield break on connect');
v.shields.level = 1;
read(30000);
v.power.shield_generators = false;
v.shields.level = 0;
assert.deepEqual(read(30050), [], 'intentional shutdown');
assert.deepEqual(m.read(null, 1, {}, 50000), []);
const b = v.flight.instruments.boost;
b.critical = true;
assert.deepEqual(read(50020), ['boost']);
assert.deepEqual(read(56000), []);
b.critical = false;
b.reserves = 0.12;
read(56500);
b.reserves = 0;
assert.deepEqual(read(57000), ['boost']);
console.log('PASS: 4 warning triggers, read-only G loads, hysteresis, cooldown, reconnect and power-down');
