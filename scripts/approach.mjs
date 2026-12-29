import { demoDescent, landing } from '../web/landing.js';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Approach, approachDefaults } from '../web/approach.js';
import { shipClasses, shipClass, thresholds } from '../web/ship-classes.js';

const folder = process.env.ODYSSEY_MODELS || join(homedir(), 'Developer/SCmodels');
const files = await readdir(folder).catch((e) => {
  if (e.code !== 'ENOENT') throw e;
  return [];
});
const catalog = Object.keys(shipClasses);
assert.equal(catalog.length, 177);
for (const id of catalog) {
  assert(Object.hasOwn(thresholds, shipClasses[id]));
  assert.equal(shipClass({ class_name: id.toUpperCase() }), shipClasses[id]);
}
const glbs = files.filter((name) => /\.glb$/i.test(name) && !/^pilot\.glb$/i.test(name));
const unknown = glbs.filter((name) => !shipClass(name.slice(0, -4)));
if (unknown.length) console.warn('Unlisted models use the medium profile unless overridden', unknown);
for (const [id, size] of Object.entries({
  AEGS_Idris_P: 'xl',
  AEGS_Idris_M: 'xl',
  'aegs-idris-p-fw-25': 'xl',
  ORIG_600i_Explorer: 'large',
  ORIG_890Jump: 'xl',
  ORIG_400i: 'large',
  ANVL_Arrow: 'small',
  AEGS_Vanguard_Warden: 'medium',
  RSI_Aurora_MR: 'small',
  RSI_Constellation_Andromeda: 'large',
  RSI_Polaris: 'xl',
  DRAK_Cutlass_Steel: 'medium',
  ESPR_Blade: 'small',
  DRAK_Kraken_Privateer: 'xl',
  CRUS_Hercules_C2: 'large',
  MISC_Starlancer_MAX: 'medium',
  MISC_Starlancer_TAC: 'large',
}))
  assert.equal(shipClass(id), size, id);
assert.equal(shipClass({ name: 'Idris-P', manufacturer: 'Aegis Dynamics' }), 'xl');
assert.equal(shipClass('NEW_Uncatalogued'), null);

const manual = { autoGear: false, autoDescent: false };
function fixture(options = {}) {
  let time = 0;
  const approach = new Approach();
  const state = { gear: 'RETRACTED', is_landed: false };
  const i = {
    altitude: 1200,
    radar_altitude: 620,
    vertical_speed_indicator: 0,
    speed: 800,
    atmospheric_density: 0,
  };
  const ship = { type: 'SPACESHIP', class_name: 'ANVL_Arrow', flight: { state, instruments: i } };
  const settings = { ...approachDefaults, ...options };
  function read(ms = 50, session = 1, sequence) {
    time += ms;
    const data = approach.read(ship, session, settings, time, sequence);
    assert(data.events.length <= 1);
    return data;
  }
  const toggle = () => {
    approach.toggle();
    return read(0);
  };
  const hold = (n = 4, ms = 500) => Array.from({ length: n }, () => read(ms)).at(-1);
  return { approach, state, i, ship, settings, read, hold, toggle };
}

// The physical vehicle controls the class. No simulated cargo, speed or
// manufacturer is substituted when telemetry has no matching vehicle ID.
{
  const { ship, settings, read, i } = fixture(manual);
  ship.class_name = 'NEW_Unknown';
  const data = read();
  assert.equal(data.known, false);
  assert.equal(data.shipClass, 'medium');
  settings.shipClass = 'xl';
  settings.thresholds = { xl: { caution: 30, urgent: 12 } };
  i.radar_altitude = 220;
  i.vertical_speed_indicator = -10;
  const danger = read();
  assert.equal(danger.caution, 30);
  assert.equal(danger.urgent, 12);
  assert.deepEqual(danger.events, ['terrain']);
  settings.thresholds.xl = { caution: 4, urgent: 5 };
  assert.equal(read().caution, thresholds.xl.caution);
  settings.thresholds.xl = { caution: 61, urgent: 12 };
  assert.equal(read().caution, thresholds.xl.caution);
  settings.shipClass = 'auto';
  ship.class_name = 'ORIG_400i';
  assert.equal(read().shipClass, 'large');
  assert.equal(read().known, true);
}

// Manual entry, suppression while gear remains down and a new gear cycle.
{
  const { state, i, read, toggle, hold, settings } = fixture();
  assert.equal(read().active, false);
  assert.equal(toggle().source, 'manual');
  assert.equal(toggle().source, null);
  state.gear = 'DEPLOYING';
  assert.equal(read().source, 'gear');
  state.gear = 'DEPLOYED';
  i.radar_altitude = 80;
  i.vertical_speed_indicator = -2;
  assert.equal(toggle().active, false);
  assert.equal(hold(6).active, false);
  state.gear = 'RETRACTING';
  read();
  state.gear = 'DEPLOYING';
  assert.equal(read().source, 'gear');
  state.gear = 'RETRACTED';
  assert.equal(read().active, false);
  assert.equal(hold(6).active, false);
  settings.autoGear = false;
  state.gear = 'DEPLOYED';
  assert.equal(read().active, false);
  settings.autoGear = true;
  assert.equal(read().source, 'gear');
  settings.autoGear = false;
  assert.equal(read().active, false);
}

// A transient sink, telemetry gap and an intervening climb cannot meet the
// 1.5-second entry requirement. A go-around rearms a dismissed approach.
{
  const { state, i, read, toggle, hold, settings } = fixture({ autoGear: false, altitude: 250 });
  state.gear = 'DEPLOYED';
  i.vertical_speed_indicator = -2;
  i.radar_altitude = 251;
  assert.equal(hold().active, false);
  i.radar_altitude = 245;
  read();
  read(600);
  assert.equal(read(1500).active, false);
  i.vertical_speed_indicator = 1;
  read();
  i.vertical_speed_indicator = -2;
  read();
  assert.equal(hold(2).active, false);
  assert.equal(read(500).source, 'descent');
  assert.equal(toggle().active, false);
  assert.equal(hold(8).active, false);
  i.vertical_speed_indicator = 2;
  hold(5);
  i.vertical_speed_indicator = -2;
  assert.equal(hold(5).source, 'descent');
  settings.autoDescent = false;
  assert.equal(read().active, false);
  assert.equal(toggle().source, 'manual');
  assert.equal(read().source, 'manual');
}

// A transient gap hides the time projection. A sustained loss of radar
// clears descent mode and allows an audible warning on reacquisition.
{
  const { i, read, hold, toggle } = fixture();
  i.radar_altitude = 25;
  i.vertical_speed_indicator = -10;
  assert.deepEqual(read().events, ['pullup']);
  assert.equal(hold().source, 'descent');
  i.radar_altitude = 0;
  assert.equal(read().source, 'descent');
  assert.equal(hold(5).active, false);
  i.radar_altitude = 25;
  assert.deepEqual(read().events, ['pullup']);
  assert.equal(toggle().source, 'manual');
  i.radar_altitude = 0;
  assert.equal(hold(8).source, 'manual');
}
// One altitude event per downward crossing. An ordinary slow flare never
// activates terrain alarms, even while total ship speed is high.
{
  const { state, i, read, toggle } = fixture(manual);
  state.gear = 'DEPLOYED';
  i.vertical_speed_indicator = -2;
  assert.equal(toggle().source, 'manual');
  for (const height of [500, 100, 50, 20, 10]) {
    i.radar_altitude = height;
    const at = read(700);
    assert.deepEqual(at.events, [String(height)]);
    assert.equal(at.warning, null);
    i.radar_altitude = height + 0.1;
    read(600);
    i.radar_altitude = height - 0.1;
    assert.deepEqual(read(600).events, []);
  }
  i.radar_altitude = 1;
  assert.equal(read().warning, null);
  state.is_landed = true;
  const landed = read();
  assert.equal(landed.active, false);
  assert.deepEqual(landed.events, ['touchdown']);
  assert.deepEqual(read().events, []);
  state.is_landed = false;
  i.vertical_speed_indicator = 3;
  assert.equal(read().active, false);
}
{
  const { state, i, read, toggle } = fixture(manual);
  i.vertical_speed_indicator = -0.01;
  i.radar_altitude = 80;
  assert.deepEqual(toggle().events, []);
  i.vertical_speed_indicator = -1;
  i.radar_altitude = 105;
  read();
  i.radar_altitude = 99;
  assert.deepEqual(read().events, ['gear']);
  assert.deepEqual(read().events, []);
  i.radar_altitude = 19;
  assert.deepEqual(read(700).events, ['20']);
  state.gear = null;
  assert.equal(read().warning, null);
}

// Terrain alerts must work even in ordinary flight. No auto-LAND,
// reminders or altitude voice calls while both entry modes are disabled.
for (const size of Object.keys(thresholds)) {
  const { read, i, hold } = fixture({ ...manual, shipClass: size });
  i.vertical_speed_indicator = -10;
  const { urgent, caution } = thresholds[size];
  i.radar_altitude = 10 * caution;
  const warn = read();
  assert.equal(warn.active, false);
  assert.equal(warn.seconds, caution);
  assert.deepEqual(warn.events, ['terrain']);
  assert.deepEqual(hold().events, []);
  i.radar_altitude = 10 * urgent;
  assert.deepEqual(read().events, ['pullup']);
  assert.deepEqual(read().events, []);
  i.radar_altitude = 10 * caution;
  assert.deepEqual(read().events, []);
  i.vertical_speed_indicator = 10;
  assert.equal(hold(6).seconds, null);
  i.vertical_speed_indicator = -10;
  assert.deepEqual(read().events, ['terrain']);
}
{
  const { read, i, toggle } = fixture(manual);
  i.vertical_speed_indicator = -10;
  i.radar_altitude = 85;
  assert.deepEqual(read().events, []);
  assert.deepEqual(toggle().events, ['sink']);
  assert.deepEqual(read().events, []);
  i.radar_altitude = 49;
  assert.deepEqual(read().events, ['terrain']);
  i.radar_altitude = 16;
  assert.deepEqual(read().events, ['pullup']);
  assert.equal(toggle().active, false);
  assert.equal(read().warning, 'pullup');
}

// Zero and negative sea-level altitude are valid near-surface samples.
for (const altitude of [0, -100]) {
  const { i, read } = fixture();
  Object.assign(i, { altitude, vertical_speed_indicator: -8, radar_altitude: 7 });
  const d = read();
  assert.equal(d.seconds, 7 / 8);
  assert.deepEqual(d.events, ['pullup']);
}

// No false terrain, descent or touchdown in space, when data is missing,
// on an unsupported vehicle or across a new session.
for (const sample of [
  { altitude: null },
  { altitude: undefined },
  { altitude: NaN },
  { radar_altitude: 0 },
  { radar_altitude: -1 },
  { radar_altitude: null },
  { radar_altitude: Infinity },
  { vertical_speed_indicator: null },
  { vertical_speed_indicator: 0 },
  { vertical_speed_indicator: NaN },
  { vertical_speed_indicator: 105 },
]) {
  const { i, hold } = fixture();
  Object.assign(i, { vertical_speed_indicator: -80, radar_altitude: 7 }, sample);
  const d = hold(6);
  assert.equal(d.seconds, null);
  assert.equal(d.warning, null);
  assert.equal(d.active, false);
}
{
  const { state, i, ship, read, toggle, approach } = fixture();
  state.is_landed = true;
  state.gear = 'DEPLOYED';
  assert.equal(read().active, false);
  state.is_landed = false;
  assert.equal(read().active, false);
  state.gear = 'RETRACTED';
  read();
  i.altitude = null;
  i.radar_altitude = 50;
  i.vertical_speed_indicator = -100;
  state.gear = 'DEPLOYED';
  const space = read();
  assert.equal(space.source, 'gear');
  assert.equal(space.radar, null);
  assert.deepEqual(space.events, []);
  ship.flight.instruments = null;
  assert.equal(read().vsi, null);
  state.is_landed = true;
  assert.deepEqual(read(1200).events, []);
  assert.equal(read().active, false);
  ship.type = 'GROUND';
  assert.equal(toggle().active, false);
  ship.type = 'SPACESHIP';
  state.gear = null;
  state.is_landed = false;
  assert.equal(read().active, false);
  approach.toggle();
  ship.class_name = 'ORIG_125a';
  assert.equal(read().active, false); // stale contact across vehicle change
  assert.equal(toggle().active, true);
  assert.equal(read(50, 2).active, false);
  approach.reset();
  assert.equal(approach.read(null, 2).active, false);
}
console.log(
  'PASS: LAND entry, dismissal, recovery, terrain priorities, class overrides, gaps and ' +
    catalog.length +
    ' mapped vehicle variants. ' +
    glbs.length +
    ' local GLBs checked.',
);

// Exercise both demonstration paths at the same update rate as the UI.
for (const fast of [false, true]) {
  const { state, ship, toggle, read } = fixture({ shipClass: 'large' });
  state.gear = 'DEPLOYED';
  demoDescent(ship, 0, fast);
  const heard = toggle().events;
  for (let i = 1; i < 1500; i++) {
    const moving = demoDescent(ship, i / 20, fast);
    const sample = read();
    heard.push(...sample.events);
    if (!moving) {
      assert.equal(sample.active, false);
      break;
    }
  }
  assert.deepEqual(
    heard,
    fast ? ['sink', 'terrain', 'pullup', '10', 'touchdown'] : ['500', '100', '50', '20', '10', 'touchdown'],
  );
}

// The trend is time-based, bounded and independent of touch repaints.
{
  const { read, i, ship, approach } = fixture();
  ship.flight.state.gear = 'DEPLOYED';
  i.radar_altitude = 50;
  i.vertical_speed_indicator = -2;
  const start = read(0, 1, 0);
  for (let seq = 1; seq <= 120; seq++) {
    i.radar_altitude = 50 - seq / 10;
    const current = read(50, 1, seq);
    const copy = read(0, 1, seq);
    assert.equal(copy.trace.length, current.trace.length);
    assert.deepEqual(copy.events, []);
    assert.equal(current.warning, null);
    assert(current.trace.length <= 101);
    if (seq > 20) assert(Math.abs(current.closure - 2) < 0.001);
    if (seq > 100) assert.equal(current.trace.at(-1).at - current.trace[0].at, 5000);
  }
  assert.equal(start.trace.length, 1);
  assert.equal(read(1000, 1, 120).trace.length, 101);
  assert.equal(read(50, 1, 121).trace.length, 1);
  approach.toggle();
  assert.equal(read(0, 1, 121).active, false);
  assert.equal(read(50, 2, 122).trace.length, 1);
  ship.class_name = 'ORIG_400i';
  assert.equal(read(50, 2, 123).trace.length, 1);
  i.radar_altitude = null;
  assert.deepEqual(read().trace, []);
}

// Level flight over terrain closing at 8 m/s: one reactive caution, no
// synthetic sink rate, no automatic LAND and no pull-up from closure alone.
{
  const { read, i, ship } = fixture();
  ship.annunciators = { prox: 'MAJOR_FLASHING' };
  const heard = [];
  for (let t = 0; t < 50; t++) {
    i.radar_altitude = 42 - t * 0.4;
    const x = read();
    assert.equal(x.prox, 'MAJOR_FLASHING');
    assert.equal(x.active, false);
    assert.equal(x.seconds, null);
    if (t >= 12) {
      assert.equal(x.warning, 'clearance');
      assert(Math.abs(x.closure - 8) < 0.001);
    }
    heard.push(...x.events);
  }
  assert.deepEqual(heard, ['clearance']);
  i.vertical_speed_indicator = -10;
  assert.deepEqual(read().events, ['pullup']);
  i.radar_altitude = 0;
  const lost = read();
  assert.equal(lost.prox, 'MAJOR_FLASHING');
  assert.equal(lost.warning, null);
  assert.equal(lost.closure, null);
  ship.annunciators.prox = 'UNSPECIFIED';
  assert.equal(read().prox, null);
}

// One bad radar return, a step change, and velocity lag during a flare
// must not each be misread as sustained additional closure.
for (const mode of ['spike', 'step', 'flare', 'missing VSI']) {
  const { i, read } = fixture(manual);
  for (let t = 0; t < 60; t++) {
    i.vertical_speed_indicator = mode === 'missing VSI' ? null : 0;
    i.radar_altitude = 55;
    if (mode === 'spike' && t === 20) i.radar_altitude = 1;
    if (mode === 'step' && t >= 20) i.radar_altitude = 8;
    if (mode === 'missing VSI') i.radar_altitude -= t * 0.5;
    if (mode === 'flare') {
      i.vertical_speed_indicator = t < 30 ? -10 : -1;
      i.radar_altitude = 80 - Math.min(t, 30) * 0.5 - Math.max(0, t - 30) * 0.05;
    }
    assert.equal(read().warning, null, mode);
  }
}

// A sudden acceleration low on final merits one advisory. A single bad
// vertical rate is ignored, and terrain takes precedence as risk increases.
{
  const { state, i, read } = fixture();
  state.gear = 'DEPLOYED';
  i.radar_altitude = 95;
  i.vertical_speed_indicator = -1;
  for (let t = 0; t <= 20; t++) read();
  i.vertical_speed_indicator = -6;
  assert.equal(read().warning, null);
  i.vertical_speed_indicator = -1;
  for (let t = 0; t < 10; t++) assert.equal(read().warning, null);
  i.vertical_speed_indicator = -5;
  const heard = [];
  for (let t = 0; t < 24; t++) {
    i.radar_altitude -= 0.25;
    heard.push(...read().events);
  }
  assert.deepEqual(heard, ['unstable']);
  i.radar_altitude = 22;
  assert.deepEqual(read().events, ['terrain']);
  i.vertical_speed_indicator = -1;
  assert.equal(read().warning, null);
}

// Touchdown quality is derived solely from the last airborne sample. It
// is available for recording even with manual LAND closed.
for (const [vsi, label] of [
  [-2, 'Soft'],
  [-4, 'Firm'],
  [-5, 'Hard'],
  [1, 'Unrated'],
  [null, 'Unrated'],
]) {
  const { state, i, read } = fixture(manual);
  state.gear = 'DEPLOYED';
  Object.assign(i, { radar_altitude: 1, vertical_speed_indicator: vsi, speed: 6 });
  read();
  Object.assign(i, { radar_altitude: 0, vertical_speed_indicator: 0, speed: 0 });
  state.is_landed = true;
  const x = read();
  assert.deepEqual(x.touchdown, {
    label,
    sink: label === 'Unrated' ? null : -vsi,
    speed: 6,
    height: 1,
    gear: 'DEPLOYED',
  });
  assert.deepEqual(x.events, []);
  assert.equal(read().touchdown, null);
  state.is_landed = false;
  read();
  state.is_landed = true;
  assert.equal(read(850).touchdown, null);
}

// The checklist is only an observer. Commands remain on the four explicit
// pads. Distinguish a deploying component from a confirmed deployment.
{
  const { ship, state, i, settings, read } = fixture();
  state.gear = 'DEPLOYING';
  state.vtol = 'DEPLOYED';
  ship.lights_enabled = false;
  ship.annunciators = { prox: 'MINOR_ON' };
  settings.checklist = ['gear', 'vtol', 'lights', 'coupled'];
  const render = () =>
    landing({
      frame: { vehicle: { state: ship } },
      approach: read(),
      assist: settings,
      demo: false,
      available: () => false,
    });
  const { right } = render();
  assert.match(right, /data-prox="MINOR_ON"/);
  assert.match(right, /deploying/);
  assert.match(right, /class="land-checks" data-open="cockpit"/);
  assert.match(right, /data-check="gear" data-state="pending"/);
  assert.match(right, /data-check="vtol" data-state="done"/);
  assert.match(right, /data-check="lights" data-state="pending"/);
  assert.match(right, /data-check="coupled" data-state="unknown"/);
  assert.equal(right.match(/data-quick=/g).length, 4);
  assert.match(render().left, /land-trace/);
  state.gear = 'DEPLOYED';
  assert.match(render().right, /data-check="gear" data-state="done"/);
  settings.checklist = [];
  assert.doesNotMatch(render().right, /land-checks/);
  i.radar_altitude = 4;
  i.vertical_speed_indicator = -2;
  const flare = render();
  assert.match(flare.left, /time-scale/);
  assert.doesNotMatch(flare.left, /Urgent|Caution/);
  i.vertical_speed_indicator = -8;
  assert.match(render().left, /Urgent/);
  i.vertical_speed_indicator = -0.01;
  assert.doesNotMatch(render().left, /time-scale/);
  i.radar_altitude = null;
  assert.doesNotMatch(render().left, /land-trace|time-scale/);
}
console.log(
  'PASS: Five-second trace, closure consistency, PROX, unstable approach, touchdown and checklist.',
);
