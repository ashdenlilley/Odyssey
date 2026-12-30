import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { serve } from './preview.mjs';
import { preview } from '../web/stations.js';
import { Transit } from '../web/quantum.js';
import defaults from '../web/keys.json' with { type: 'json' };
import { themes } from '../web/data.js';
import { mkdir } from 'node:fs/promises';
const q = new Transit();
const read = (state, fields = {}, t = 100) => q.read({ state, ...fields }, 'A', true, false, t);
assert.equal(read('IDLE').visible, false);
assert.equal(read('ALIGNING', { spool_ratio: 0, calibration_ratio: 0 }).visible, true);
assert.deepEqual(read('ALIGNING', { spool_ratio: 1, calibration_ratio: 1 }).events, [
  'qtready',
  'calibrated',
]);
assert.deepEqual(read('ALIGNING', { spool_ratio: 1, calibration_ratio: 1 }).events, []);
read('TRAVELING', { eta_seconds: 31 });
assert.deepEqual(read('TRAVELING', { eta_seconds: 30 }).events, ['arrival']);
assert.deepEqual(read('COOLDOWN').events, ['interrupted']);
assert.equal(read('IDLE').visible, false);
read('TRAVELING', { eta_seconds: 1 });
assert.deepEqual(read('COOLDOWN').events, ['cooldown']);
assert.equal(q.read(null, 'A', true, false, 200).visible, false);
read('TRAVELING', { eta_seconds: 62 });
assert.deepEqual(read('COOLDOWN', {}, 5000).events, []);
const { server, url } = await serve();
let browser;
try {
  await mkdir('screenshots', { recursive: true });
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-webgl', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 2560, height: 720 }, hasTouch: true });
  page.setDefaultTimeout(4400);
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  await page.addInitScript(() => {
    window.messages = [];
    window.ipc = { postMessage: (x) => window.messages.push(JSON.parse(x)) };
  });
  const el = (sel) => page.locator(sel).first(),
    tap = (sel) => el(sel).tap();
  const emit = (event, data) => page.evaluate(([e, d]) => window.odyssey(e, d), [event, data]);
  const shot = async (name) => {
    await page.waitForTimeout(260);
    await page.screenshot({ path: 'screenshots/' + name + '-060.png' });
  };
  const choose = async (name) => {
    await tap('#left [data-menu]');
    await tap('#left [data-page="' + name + '"]');
  };
  const check = async (stage) => {
    const bad = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          '.dialog,.dialog button,.quick-key,.page-list button,.qt-card,.qt-stat,#views,#meters .meter,#ship,#core header button,.zone,.switch-row,.annunciators button,.mfd footer button',
        ),
      )
        .filter(
          (x) =>
            x.offsetWidth > 0 &&
            x.getBoundingClientRect().width > 0 &&
            (x.scrollWidth > x.clientWidth + 3 || x.scrollHeight > x.clientHeight + 3),
        )
        .map((x) => [
          x.id || x.className,
          x.textContent.slice(0, 25),
          x.scrollWidth - x.clientWidth,
          x.scrollHeight - x.clientHeight,
        ]),
    );
    assert.deepEqual(bad, [], stage + JSON.stringify(bad));
  };
  await page.goto(url);
  await page.waitForSelector('#left .body');
  await page.evaluate(() => document.fonts.ready);
  await emit('init', {
    windows: true,
    profile: { settings: null },
    keyConfig: { defaults, bindings: defaults, keys: ['lights', 'gear'], enabled: true },
  });
  await emit('edge', { enabled: true, ready: true, signal: true });
  await shot('cockpit');
  await check('cockpit');
  await tap('#setup');
  await shot('settings');
  await check('settings');
  await tap('[data-open=cockpit]');
  await shot('options');
  await check('options');
  const choice = (key) => `[data-choice="${key}"]`;
  const savedDisplay = () =>
    page.evaluate(() => window.messages.filter((m) => m.cmd === 'save_settings').at(-1).settings.cockpit);
  assert.equal(await el(choice('quality.standard')).getAttribute('aria-pressed'), 'true');
  for (const key of ['reduceMotion', 'reduceEffects']) {
    assert.equal(await el(choice(key)).getAttribute('aria-pressed'), 'false');
    await tap(choice(key));
    assert.equal((await savedDisplay())[key], true);
  }
  for (const level of ['eco', 'high', 'standard']) {
    await tap(choice('quality.' + level));
    assert.equal((await savedDisplay()).quality, level);
    assert.equal(await el(choice('quality.' + level)).getAttribute('aria-pressed'), 'true');
  }
  await check('display preferences');
  for (const key of ['reduceMotion', 'reduceEffects']) await tap(choice(key));
  await tap('[data-choice="night"]');
  await tap('[data-choice="brightness"]');
  await tap('[data-choice="tab.keys"]');
  await tap('[data-choice="slot.1"]');
  await tap('[data-choice="key.engines"]');
  await shot('pinned');
  await check('keys');
  await tap('[data-choice="tab.pages"]');
  await tap('[data-choice="page.Diagnostics"]');
  await check('pages');
  await tap('[data-close]');
  await choose('QCK');
  await tap('#left [data-bank=pinned]');
  await check('pinned');
  assert.equal(await page.locator('#left [data-quick]').count(), 6);
  assert.ok(await el('#left [data-quick=engines]').isVisible());
  const swipe = async (x0, x1) => {
    for (const [type, x] of [
      ['down', x0],
      ['move', x1],
      ['up', x1],
    ])
      await emit('native_touch', { id: 76, type, x: x / 2560, y: 327 / 720 });
  };
  await swipe(500, 210);
  assert.equal(await el('#left .body').getAttribute('data-screen'), 'Self Status');
  await tap('#setup');
  await tap('[data-open=cockpit]');
  await tap('[data-choice=night]');
  await tap('[data-choice=autoQuantum]');
  await tap('[data-close]');
  await tap('#setup');
  await tap('[data-example=quantum]');
  await page.waitForSelector('#deck[data-quantum=true]');
  await tap('#land');
  await tap('#setup');
  await tap('[data-example=ship]');
  await tap('#setup');
  await tap('[data-open=cockpit]');
  await tap('[data-choice=autoQuantum]');
  await tap('[data-close]');
  const f = preview('ship'),
    v = f.vehicle.state,
    a = f.actor.state;
  f.game = { state: 'IN_GAME', menu_open: false };
  f.header = { sequence: 1 };
  delete f.pips;
  await emit('init', { demo: false, session: 1, connected: true, frame: f });
  const packet = async () => {
    f.header.sequence++;
    await emit('packet', { frame: f, session: 1, enabled: true, status: 'connected', canSend: true });
  };
  await packet();
  await choose('Flight');
  v.master_mode = { mode: 'NAVIGATION', spooled: false };
  a.operator_mode = 'QUANTUM_NAVIGATION';
  v.quantum_travel = {
    state: 'ALIGNING',
    destination: { display_name: 'Port Tressler' },
    spool_ratio: 0.7,
    calibration_ratio: 0.45,
  };
  await packet();
  await check('spool');
  assert.match(await el('#approach-left').innerText(), /TRESSLER/i);
  v.master_mode.spooled = true;
  Object.assign(v.quantum_travel, { state: 'TRAVELING', eta_seconds: 75, remaining_distance_m: 18000000 });
  await packet();
  Object.assign(v.quantum_travel, { eta_seconds: 32, remaining_distance_m: 7680000 });
  await packet();
  await shot('quantum');
  await check('transit');
  const box = await el('#gl').boundingBox();
  assert.equal(box.x + box.width / 2, 1280, 'Quantum hologram centred');
  assert.equal(box.width, 840, 'Preserve WebGL aspect ratio');
  await tap('#land');
  await packet();
  assert.equal(await el('#left .body').getAttribute('data-screen'), 'Flight');
  v.quantum_travel = { state: 'IDLE' };
  a.operator_mode = 'FLIGHT';
  await packet();
  await choose('Quantum Travel');
  await tap('[data-transit]');
  await tap('#land');
  await choose('QCK');
  await tap('#left [data-bank=flight]');
  await tap('#left [data-quick=lights]');
  assert.ok(await el('#left .awaiting').isVisible());
  v.lights_enabled = null;
  await packet();
  assert.ok(await el('#left .awaiting').isVisible());
  v.lights_enabled = true;
  await packet();
  assert.equal(await page.locator('.awaiting').count(), 0);
  await tap('#setup');
  await tap('[data-open=cockpit]');
  await tap('[data-choice="context.auto"]');
  await tap('[data-choice="pin.1"]');
  await tap('[data-close]');
  a.operator_mode = 'COMBAT';
  await packet();
  assert.equal(await el('#left .body').getAttribute('data-screen'), 'Weapon Config');
  assert.equal(await el('#right .body').getAttribute('data-screen'), 'Configuration');
  a.operator_mode = 'FLIGHT';
  await packet();
  assert.equal(await el('#left .body').getAttribute('data-screen'), 'QCK');
  a.operator_mode = 'MINING';
  await packet();
  assert.equal(await el('#left .body').getAttribute('data-screen'), 'Scanning');
  a.operator_mode = 'FLIGHT';
  await packet();
  v.annunciators.prox = 'MAJOR_FLASHING';
  f.force_feedback = { stick_shaker: 0.86 };
  await packet();
  assert.match(await el('#proximity').innerText(), /PROXIMITY/i);
  await tap('#proximity');
  assert.match(await el('#warnings-panel').innerText(), /INSTABILITY/i);
  await tap('[data-close]');
  v.annunciators.prox = 'NOMINAL';
  f.force_feedback.stick_shaker = 0;
  v.flight.state.gear = 'DEPLOYING';
  await packet();
  await page.waitForSelector('#deck[data-landing=true]');
  await shot('landing');
  await tap('#land');
  await choose('Configuration');
  await tap('#left [data-tab=Vehicle]');
  assert.match(await el('#left [data-toggle=gear]').innerText(), /DEPLOYING/i);
  v.flight.state.gear = 'RETRACTED';
  await packet();
  await check('configuration');
  await choose('LOG');
  await tap('#left [data-open=log]');
  await shot('log');
  await tap('[data-close]');
  const before = await page.evaluate(
    () => window.messages.filter((m) => m.cmd === 'save_settings').at(-1).settings,
  );
  assert.ok(Object.values(before.cockpit.layouts).some((l) => l.keys[1] === 'engines'));
  await emit('packet', { frame: preview('pilot'), session: 1, status: 'connected' });
  await shot('pilot');
  await check('away');
  await packet();
  assert.equal(await el('#left .body').getAttribute('data-screen'), 'LOG');
  assert.equal(await page.evaluate(() => window.messages.filter((m) => m.cmd === 'trigger').length), 1);
  await choose('Power Management');
  for (const id of themes) {
    await tap('#setup');
    await tap('.settings [data-open=theme]');
    await tap('[data-theme-id="' + id + '"]');
    await check(id);
    if (['orig', 'aegs', 'rsi', 'anvl', 'drak', 'crus', 'espr', 'vncl'].includes(id)) await shot(id);
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASS: Quantum transitions, warnings, auto layouts, pinned MFDs, favourite commands, swipe isolation, physical switches, 19 themes and 2560×720 fit',
  );
} finally {
  await browser?.close();
  server.close();
}
