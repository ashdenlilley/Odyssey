import { demoDescent } from '../web/landing.js';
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
  function read(ms = 50, session = 1) {
    time += ms;
    const data = approach.read(ship, session, settings, time);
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
