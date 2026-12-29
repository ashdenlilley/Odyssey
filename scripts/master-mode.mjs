import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { sample } from '../web/data.js';
import { preview } from '../web/stations.js';
import defaults from '../web/keys.json' with { type: 'json' };
import { serve } from './preview.mjs';

const { server, url } = await serve();
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--enable-webgl'],
  });
  const page = await browser.newPage({ viewport: { width: 2560, height: 720 }, hasTouch: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/models.json', (r) => r.fulfill({ json: [] }));
  await page.addInitScript(() => {
    window.sent = [];
    window.ipc = { postMessage: (msg) => window.sent.push(JSON.parse(msg)) };
  });
  await page.goto(url);
  const emit = (event, data) => page.evaluate(([e, d]) => window.odyssey(e, d), [event, data]);
  const button = page.locator('.master-toggle:visible');
  const taps = () => page.evaluate(() => window.sent.filter((m) => m.cmd === 'trigger'));
  const tap = (selector) => page.locator(selector).tap();
  const keys = (enabled) => ({
    bindings: { ...defaults, master_mode: enabled ? 'RAlt+M' : '' },
    defaults,
    enabled,
    restore_focus: true,
    keys: enabled ? ['master_mode'] : [],
  });
  const check = async (mode) => {
    assert.equal(await button.count(), 1);
    assert.equal(await button.locator('strong').textContent(), mode);
    assert.ok(
      await button.evaluate((el) => {
        const b = el.getBoundingClientRect();
        return (
          b.width >= 80 &&
          b.height >= 48 &&
          b.bottom <= 720 &&
          b.left >= 0 &&
          b.right <= 2560 &&
          el.scrollHeight <= el.clientHeight + 1 &&
          el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
        );
      }),
      'Button fits and receives touch in ' + mode,
    );
  };
  await check('SCM');
  await button.tap();
  await check('NAV');
  assert.deepEqual(await taps(), []);
  const f = sample();
  const v = f.vehicle.state;
  const session = 17;
  let api = true;
  const packet = (frame = f) =>
    emit('packet', {
      session,
      frame,
      status: 'connected',
      enabled: true,
      canSend: true,
      actions: api ? [{ name: 'v_master_mode_cycle', category: 'spaceship_movement' }] : [],
    });
  await emit('init', { windows: true, autoConnect: true, keyConfig: keys(false) });
  await packet();
  await emit('enabled', true);
  await check('SCM');
  await button.tap();
  await button.tap();
  await check('SCM');
  const sent = [{ cmd: 'trigger', keyboard: false, name: 'v_master_mode_cycle', session }];
  assert.deepEqual(await taps(), sent);
  v.master_mode = { mode: 'NAVIGATION', spooled: false };
  await packet();
  assert.ok(await button.isDisabled());
  assert.match(await button.innerText(), /switching/i);
  v.master_mode.spooled = true;
  await packet();
  await check('NAV');
  await tap('#land');
  await check('NAV');
  assert.ok(await page.locator('#views .master-toggle').isVisible());
  await page.screenshot({ path: 'screenshots/master-land-061.png' });
  await emit('keys', keys(true));
  await button.tap();
  sent.push({ cmd: 'trigger', keyboard: true, name: 'master_mode', session });
  assert.deepEqual(await taps(), sent);
  await tap('#land');
  v.master_mode.mode = 'STEALTH';
  await packet();
  await check('Stealth');
  v.master_mode.mode = 'NAVIGATION';
  v.quantum_travel = { state: 'ALIGNING', spool_ratio: 0.7, calibration_ratio: 0.6 };
  await packet();
  await check('NAV');
  assert.equal(await page.locator('#deck').getAttribute('data-quantum'), 'true');
  await page.screenshot({ path: 'screenshots/master-quantum-061.png' });
  await tap('#land');
  await packet(preview('gunner'));
  await check('Cycle');
  await button.tap();
  sent.push({ cmd: 'trigger', keyboard: true, name: 'master_mode', session });
  assert.deepEqual(await taps(), sent);
  await packet(preview('pilot'));
  assert.equal(await button.count(), 0);
  await packet(preview('eva'));
  assert.equal(await button.count(), 0);
  api = false;
  await emit('keys', keys(false));
  v.quantum_travel = { state: 'IDLE' };
  await packet();
  await button.tap();
  assert.ok(await page.locator('[data-edit=master_mode].selected').isVisible());
  assert.match(await page.locator('.editor').innerText(), /short press/i);
  assert.deepEqual(await taps(), sent);
  assert.deepEqual(errors, []);
  console.log(
    'Master mode · live SDK, assigned key, pending state, switching, LAND, quantum, gunner, pilot, missing bindings and demo passed.',
  );
} finally {
  await browser?.close();
  server.close();
}
