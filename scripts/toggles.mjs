import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { sample } from '../web/data.js';
import { cockpitOptions } from '../web/layouts.js';
import defaults from '../web/keys.json' with { type: 'json' };
import { serve } from './preview.mjs';

const toggles = [
  ['doors', 'All doors', 'v_toggle_all_doors'],
  ['lock', 'Door locks', 'v_toggle_all_doorlocks'],
  ['ports', 'Item ports', 'v_toggle_all_portlocks'],
];
const ids = toggles.map(([id]) => id);
const sdk = toggles.map(([, , name]) => name);
const oneWay = [
  'v_open_all_doors',
  'v_close_all_doors',
  'v_lock_all_doors',
  'v_unlock_all_doors',
  'v_lock_all_ports',
  'v_unlock_all_ports',
];
const layout = (keys) => ({
  layouts: { orig600i: { sides: [{ page: 'QCK' }, { page: 'Controls' }], keys } },
});
const saved = layout(['open_doors', 'unlock_doors', 'close_ports', 'lights', 'vtol', 'gear']);
const pinned = [...ids, 'lights', 'vtol', 'gear'];
assert.deepEqual(cockpitOptions(saved).layouts.orig600i.keys, pinned);
const retired = ['open_doors', 'close_doors', 'lock_doors', 'unlock_doors', 'open_ports', 'close_ports'];
const migrated = cockpitOptions(layout(retired)).layouts.orig600i.keys;
assert.equal(migrated.length, 6);
assert.equal(new Set(migrated).size, 6);
assert.ok(ids.every((id) => migrated.includes(id)));
assert.ok(migrated.every((id) => Object.hasOwn(defaults, id)));
assert.ok(retired.every((id) => !Object.hasOwn(defaults, id)));

const { server, url } = await serve();
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--enable-webgl'],
  });
  const page = await browser.newPage({ viewport: { width: 2560, height: 720 }, hasTouch: true });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/models.json', (route) => route.fulfill({ json: [] }));
  await page.addInitScript((cockpit) => {
    localStorage.setItem('odyssey', JSON.stringify({ cockpit }));
    window.sent = [];
    window.ipc = { postMessage: (msg) => window.sent.push(JSON.parse(msg)) };
  }, saved);
  await page.goto(url);
  const notify = (event, data) => page.evaluate(([e, d]) => window.odyssey(e, d), [event, data]);
  const tap = (selector) => page.locator(selector).tap();
  const triggers = () => page.evaluate(() => window.sent.filter((m) => m.cmd === 'trigger'));
  const quick = (id) => '#left [data-quick=' + id + ']';
  const tiles = () => page.locator('#left [data-quick]').evaluateAll((bs) => bs.map((b) => b.dataset.quick));
  const frame = sample();
  frame.vehicle.state.doors = { open_state: 'CLOSED', lock_state: 'LOCKED' };
  const session = 41;
  const packet = (names = [...sdk, ...oneWay]) =>
    notify('packet', {
      status: 'connected',
      frame,
      session,
      actions: names.map((name) => ({ name, category: 'Vehicle' })),
    });
  const keyConfig = (enabled) => ({
    bindings: { doors: 'F7', lock: 'F8', ports: 'F9' },
    defaults,
    enabled,
    restore_focus: true,
    keys: enabled ? ids : [],
  });
  const controls = () =>
    page
      .locator('#right [data-key], #right [data-api]')
      .evaluateAll((buttons) => buttons.map((b) => b.dataset.key || b.dataset.api).sort());
  const badges = async () => {
    const { open_state, lock_state } = frame.vehicle.state.doors ?? {};
    const expected = { doors: open_state, lock: lock_state };
    for (const [id, label] of toggles) {
      const button = page.locator(quick(id));
      assert.equal(await button.locator('strong').textContent(), label);
      const state = expected[id];
      const badge = state && state !== 'UNSPECIFIED' ? [state] : [];
      assert.deepEqual(await button.locator('.state-label').allTextContents(), badge, id);
      assert.equal(
        await button.evaluate((b) => b.classList.contains('lit')),
        ['LOCKED', 'OPENED'].includes(state),
        id,
      );
    }
  };

  await notify('init', { windows: true, autoConnect: true, keyConfig: keyConfig(true) });
  await packet();
  await notify('enabled', true);
  await tap('#left [data-bank=systems]');
  assert.deepEqual(await tiles(), ['flight_ready', 'engines', 'weapons', 'shields']);
  const expected = [];
  for (const keyboard of [true, false]) {
    if (!keyboard) {
      frame.vehicle.state.doors = { open_state: 'OPENED', lock_state: 'UNLOCKED' };
      await notify('keys', keyConfig(false));
      await packet();
    }
    // Both routes are advertised initially. Each toggle gets exactly one target.
    assert.deepEqual(await controls(), [...(keyboard ? ids : sdk)].sort());
    const bank = keyboard ? 'flight' : 'pinned';
    await tap('#left [data-bank=' + bank + ']');
    if (bank === 'pinned') assert.deepEqual(await tiles(), pinned);
    await badges();
    for (const [id, , api] of toggles) {
      const name = keyboard ? id : api;
      const control = '#right [data-' + (keyboard ? 'key' : 'api') + '=' + name + ']';
      for (const selector of [quick(id), control]) {
        await tap(selector);
        expected.push({ cmd: 'trigger', name, keyboard, session });
        assert.deepEqual(await triggers(), expected, 'Only one command per tap on ' + selector);
        await badges(); // The tap itself must never predict successful movement.
      }
    }
  }

  // Fresh profiles bind only ports among these three. Select each route independently.
  await notify('keys', {
    ...keyConfig(true),
    bindings: { doors: '', lock: '', ports: 'RAlt+K' },
    keys: ['ports'],
  });
  assert.deepEqual(await controls(), ['v_toggle_all_doors', 'v_toggle_all_doorlocks', 'ports'].sort());
  await notify('keys', keyConfig(false));
  frame.vehicle.state.doors = { open_state: 'UNSPECIFIED', lock_state: 'UNSPECIFIED' };
  await packet();
  await badges();
  delete frame.vehicle.state.doors;
  await packet(oneWay);
  await badges();
  assert.deepEqual(await controls(), []);
  await tap(quick('doors'));
  assert.deepEqual(await triggers(), expected, 'A one-way action cannot substitute for a missing toggle');
  assert.deepEqual(errors, []);
  console.log('Door, lock and item port toggles, routing, telemetry badges and saved pins passed.');
} finally {
  await browser?.close();
  server.close();
}
