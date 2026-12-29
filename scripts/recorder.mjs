import assert from 'node:assert/strict';
import { FlightRecorder, diagnose } from '../web/recorder.js';
import { station, preview } from '../web/stations.js';

const store = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key) => store.get(key),
    setItem: (key, value) => store.set(key, value),
  },
});
let seq = 0;
const live = (frame) => ({
  connected: true,
  session: 1,
  frame,
  station: station(frame),
  passphrase: 'test-credential',
});
const packet = (r, f, now, extra = {}) => {
  f.header = { sequence: ++seq };
  return r.observe({ ...live(f), ...extra }, now);
};

const r = new FlightRecorder(),
  f = preview('ship'),
  v = f.vehicle.state,
  i = v.flight.instruments,
  a = f.actor.state;
a.player_name = 'secret-identity';
a.tracked_contract.details.title = '<button data-quick="noise">No</button>';
f.game.debug.shard_id = 'secret-shard';
a.uec_balance = 700;
i.hydrogen_fuel = 0.5;
for (let t = 0; t <= 16; t++) {
  i.hydrogen_fuel = 0.5 - t / 1000;
  packet(r, f, t * 1000);
}
assert.equal(r.endurance, '~8 min');
assert.equal(r.burnRate, '6.00%/min');
assert.ok(r.modal(live(f)).includes('6.00%/min'));
assert.equal(r.log.aboard, 16000);
assert.equal(r.log.flights.length, 1);
assert.ok(Math.abs(r.log.hydrogen - 0.016) < 1e-6);
assert.equal(store.size, 0);
assert.ok(!r.modal(live(f)).includes('<button data-quick='));
assert.ok(r.modal(live(f)).includes('&lt;button'));
r.handle(live(f), { log: 'store' });
assert.equal(r.persist, true);
assert.equal(store.size, 1);

i.hydrogen_fuel = 0.9;
i.quantum_fuel = 0.13;
i.g_meter.current = -9;
i.speed = 250;
v.quantum_travel.state = 'TRAVELING';
v.shields.faces = [1, 0, 1, 1];
v.health = 0.89;
a.uec_balance = 1000;
a.tracked_contract.details.current_objective.text = 'Second objective';
f.weapons.countermeasures[0].amount -= 2;
f.weapons.countermeasures[1].amount--;
f.events = { events: [{ type: 'ACTOR_DEAD' }] };
f.life_event = { type: 'ACTOR_DOWNED', sequence: seq - 1 };
packet(r, f, 17000);
assert.equal(r.endurance, null);
assert.equal(r.burnRate, null);
assert.deepEqual(r.lowFuel, ['quantum']);
assert.equal(r.log.breaks, 1);
assert.equal(r.log.DECOY, 2);
assert.equal(r.log.NOISE, 1);
assert.ok(Math.abs(r.log.damage - 0.09) < 1e-6);
assert.equal(r.log.net, 300);
assert.equal(r.log.g, 9);
assert.equal(r.log.speed, 250);
assert.equal(r.log.jumps, 1);
assert.equal(r.log.events.filter((e) => e.label === 'Objective').length, 2);
assert.equal(r.log.events.filter((e) => e.label === 'Tracking').length, 1);
r.observe(live(f), 17500); // A UI action reusing a packet.
assert.equal(r.log.ACTOR_DEAD, 1);
assert.equal(r.log.ACTOR_DOWNED, 1);
delete f.life_event;
f.events.events = [{ type: 'ACTOR_RESPAWN' }];
v.quantum_travel.state = 'COOLDOWN';
v.flight.state.is_landed = true;
v.health = 1;
packet(r, f, 18000, { approach: { touchdown: { label: 'Soft', sink: 1.5 } } });
assert.equal(r.log.ACTOR_RESPAWN, 1);
assert.equal(r.log.landings, 1);
assert.ok(r.log.events.some((e) => e.label === 'Soft touchdown · 1.5 m/s'));
assert.ok(r.log.events.some((e) => e.label === 'Quantum exit'));

const p = preview('pilot');
assert.match(packet(r, p, 19000), /Debrief in LOG/);
assert.equal(r.current, null);
assert.equal(r.endurance, null);
assert.equal(r.burnRate, null);
assert.deepEqual(r.lowFuel, []);
assert.ok(r.log.events.some((e) => e.detail.includes('New Babbage')));
const stored = store.get('odyssey.log.v1');
assert.doesNotMatch(stored, /test-credential|secret-identity|secret-shard|samples|g_meter/);
assert.equal(new FlightRecorder().archive[0].landings, 1);
const g = preview('ship');
g.vehicle.state.health = 0.2;
g.vehicle.state.shields.faces = [0, 0, 0, 0];
g.weapons.countermeasures[0].amount = 1;
packet(r, g, 20000);
assert.equal(r.log.breaks, 1);
assert.ok(Math.abs(r.log.damage - 0.09) < 1e-6);
assert.equal(r.log.DECOY, 2);
assert.equal(r.log.flights.length, 2);
assert.equal(r.current.aboard, 0);
g.vehicle.state.class_name = 'AEGS_Idris_P';
packet(r, g, 21000);
assert.equal(r.log.flights.length, 3);
const n = r.log.aboard;
g.vehicle.state.health = 0.1;
packet(r, g, 26000);
assert.equal(r.log.aboard, n);
assert.ok(Math.abs(r.log.damage - 0.09) < 1e-6);
for (let t = 26100; t <= 105000; t += 50) packet(r, g, t);
assert.equal(r.samples.length, 601);
assert.equal(r.samples.at(-1).time - r.samples[0].time, 60000);
assert.equal(r.handle(live(g), { quick: 'noise' }), false);
r.handle(live(g), { log: 'seek', value: '15000' });
const frozen = r.clip.slice();
assert.equal(r.cursor, r.samples[0].time + 15000);
packet(r, g, 105500);
assert.deepEqual(r.clip, frozen);
assert.doesNotMatch(r.modal(live(g)), /<button [^>]*(data-quick|data-trigger|data-bind)/);
r.handle(live(g), { log: 'live' });
assert.equal(r.clip, null);
const before = store.get('odyssey.log.v1');
packet(r, g, 106000, { session: 2 });
assert.equal(r.samples.length, 1);
assert.equal(r.log.flights.length, 1);
assert.equal(r.log.aboard, 0);
r.observe({ connected: false, frame: {}, station: 'standby' }, 106500);
assert.equal(r.samples.length, 0);
assert.equal(r.diagnosis, null);
assert.notEqual(before, store.get('odyssey.log.v1'));
const clean = store.get('odyssey.log.v1');
r.observe({ ...live(g), demo: true }, 107000);
r.observe({ ...live(p), demo: true }, 108000);
assert.equal(store.get('odyssey.log.v1'), clean);
r.handle(live(g), { log: 'erase' });
assert.equal(store.get('odyssey.log.v1'), clean);
r.handle(live(g), { log: 'erase' });
assert.equal(new FlightRecorder().archive.length, 0);
assert.equal(new FlightRecorder().persist, false);

const tuned = new FlightRecorder(),
  escort = preview('ship');
escort.vehicle.state.health = 0.48;
escort.vehicle.state.flight.instruments.g_meter.current = -15;
packet(tuned, escort, 0, { audioSettings: { hull: 50, gforce: 5 } });
assert.equal(tuned.samples.at(-1).g, -15);
assert.equal(tuned.log.g, 15);
assert.deepEqual(
  tuned.log.events.filter((e) => e.kind === 'warning').map((e) => e.label),
  ['Low hull'],
);
const demo = new FlightRecorder();
demo.observe({ ...live(escort), demo: true }, 0);
assert.equal(demo.samples.length, 601);
packet(demo, escort, 1);
assert.equal(demo.samples.length, 1);
delete escort.actor.state.location;
escort.actor.vitals.health.current = null;
escort.vehicle.state.flight.instruments.radar_altitude = 0;
packet(demo, escort, 150);
assert.equal(demo.samples.at(-1).place, '');
assert.equal(demo.samples.at(-1).health, null);
assert.equal(demo.samples.at(-1).agl, null);
const contracts = new FlightRecorder(),
  away = preview('pilot');
const actor = away.actor.state,
  tracked = actor.tracked_contract;
packet(contracts, away, 0);
actor.tracked_contract = { revision: 99, details: null };
packet(contracts, away, 500);
actor.tracked_contract = { ...tracked, revision: 99 };
packet(contracts, away, 1000);
assert.equal(contracts.log.events.filter((e) => e.label === 'Tracking').length, 1);
actor.tracked_contract = null;
packet(contracts, away, 2000);
actor.tracked_contract = tracked;
packet(contracts, away, 2500);
assert.equal(contracts.log.events.filter((e) => e.label === 'Tracking').length, 2);
assert.equal(contracts.log.events.filter((e) => e.label === 'Tracking ended').length, 1);

assert.equal(diagnose({}), null);
assert.equal(diagnose({ fps: 60 }), 'No clear bottleneck');
assert.match(diagnose({ gpu_ms: 25, frame_time_ms: 27 }), /GPU/);
assert.match(diagnose({ main_thread_ms: 40, frame_time_ms: 43 }), /Main thread/);
assert.match(diagnose({ network: { ping_ms: 150 } }), /Network/);
assert.match(diagnose({ server: { fps: 16 } }), /Server/);
console.log(
  'Recorder · transitions, debrief, life events, replay isolation, estimates and local storage passed.',
);
