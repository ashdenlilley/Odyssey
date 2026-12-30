import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
import { serve } from './preview.mjs';
import { sample, identify, themes } from '../web/data.js';
import { pipAction } from '../web/allocations.js';
import { pages } from '../web/panels.js';
import defaults from '../web/keys.json' with { type: 'json' };
import assert from 'node:assert/strict';

const { server, url } = await serve();
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-swiftshader', '--enable-webgl'],
});
const errors = [];
const ids = await fetch(url + '/models.json').then((r) => r.json());
const has = (id) => ids.includes(id);
for (const id of ids) assert.equal(identify({ class_name: id.toUpperCase() }, ids), id);
if (has('orig_600i')) assert.equal(identify({ class_name: 'ORIG_600i_Executive' }, ids), 'orig_600i');
if (has('rsi_zeus_cl')) assert.equal(identify({ class_name: 'RSI_Zeus_Mk2_CL' }, ids), 'rsi_zeus_cl');
try {
  await mkdir('screenshots', { recursive: true });
  const page = await browser.newPage({ viewport: { width: 2560, height: 720 }, hasTouch: true });
  page.setDefaultTimeout(7000);
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e);
  });
  // Stub only the IPC boundary. No host input or network game connection.
  await page.addInitScript(() => {
    window.sent = [];
    window.ipc = { postMessage: (msg) => window.sent.push(JSON.parse(msg)) };
    window.clips = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      start.apply(this, args);
      window.clips.push(this.buffer);
    };
  });
  await page.goto(url);
  const tap = (selector) => page.locator(selector).first().tap();
  const text = (id) => page.locator(id).innerText();
  const notify = (type, payload) =>
    page.evaluate(([type, payload]) => window.odyssey(type, payload), [type, payload]);
  const last = () => page.evaluate(() => window.sent.at(-1));
  const triggers = () => page.evaluate(() => window.sent.filter((m) => m.cmd === 'trigger'));
  const keyConfig = (bindings) => ({
    bindings,
    defaults,
    enabled: true,
    keys: Object.keys(bindings).filter((id) => bindings[id]),
  });
  const match = async (id) => {
    if (has(id)) await page.waitForFunction((id) => document.getElementById('gl').dataset.loaded === id, id);
  };
  await match('orig_600i');
  await notify('init', { keyConfig: keyConfig(defaults), windows: true });
  await tap('[data-pip="0,4"]');
  assert.equal(await page.locator('#left .charged').count(), 17);
  await tap('[data-toggle="precision_lines"]');
  assert.equal(await page.locator('[data-toggle="precision_lines"]').getAttribute('aria-checked'), 'false');
  const choose = async (side, name) => {
    await tap('#' + side + ' [data-menu]');
    await tap('#' + side + ' .page-list [data-page="' + name + '"]');
  };
  // Both faces represent the same allocation regardless of which one is touched.
  await choose('right', 'Power Management');
  for (const [side, step, expected] of [
    ['right', 5, 5],
    ['left', 1, 1],
    ['right', 1, 0],
    ['left', 4, 4],
  ]) {
    await tap('#' + side + ' [data-pip="0,' + step + '"]');
    for (const id of ['left', 'right']) {
      const column = page.locator('#' + id + ' [data-system="weapons"]');
      assert.equal(await column.locator('.pip.charged').count(), expected);
      assert.equal(await column.locator('.pip[aria-pressed="true"]').count(), expected);
    }
  }
  await choose('right', 'Configuration');
  for (const name of pages) {
    await choose('left', name);
    const label = await text('#left');
    if (name !== 'Off') assert(label.includes(name.toUpperCase()), name);
    assert(!/UNDEFINED|NAN|\bNULL\b/.test(label), label);
    assert((await text('#right')).includes('CONFIGURATION'));
  }
  for (const side of ['left', 'right']) {
    await choose(side, 'QCK');
    const seen = [];
    for (const bank of ['flight', 'systems']) {
      await tap(`#${side} [data-bank=${bank}]`);
      const keys = page.locator(`#${side} [data-quick]`);
      seen.push(...(await keys.evaluateAll((buttons) => buttons.map((b) => b.dataset.quick))));
      for (const key of await keys.all()) await key.tap({ trial: true });
    }
    assert.deepEqual(
      [...seen, 'master_mode'].sort(),
      Object.keys(defaults)
        .filter((k) => !pipAction(k))
        .sort(),
    );
    assert.equal(await page.locator('.master-toggle:visible').count(), 1);
    await tap(`#${side} [data-bank=flight]`);
    await tap(`#${side} [data-quick=countermeasures]`);
  }
  assert.deepEqual(await triggers(), [], 'QCK cannot send demo inputs');
  await page.screenshot({ path: 'screenshots/qck.png' });
  await choose('left', 'Power Management');
  await choose('right', 'Configuration');
  await tap('#setup');
  await page.screenshot({ path: 'screenshots/settings.png' });
  assert.equal(await page.locator('.settings [data-model], .settings [data-theme-id]').count(), 0);
  await tap('.settings [data-open=edge]');
  await tap('.edge header [data-open=settings]');
  await tap('.settings [data-open=model]');
  assert.equal(await page.locator('.model [data-model=""]').getAttribute('aria-pressed'), 'true');
  await tap('.model [data-open=settings]');
  await tap('.settings [data-open=theme]');
  await tap('.theme [data-open=settings]');
  await tap('.settings [data-open=theme]');
  await page.screenshot({ path: 'screenshots/themes.png' });
  const swatches = await page
    .locator('.brands [data-swatch]')
    .evaluateAll((items) =>
      items.map((el) => [el.dataset.swatch, getComputedStyle(el).getPropertyValue('--holo').trim()]),
    );
  assert.deepEqual(
    swatches.map(([id]) => id),
    themes,
  );
  assert.equal(
    new Set(swatches.map(([, color]) => color)).size,
    themes.length,
    'Palettes need distinct hologram colours',
  );
  for (const [id, color] of swatches) {
    await tap('[data-theme-id="' + id + '"]');
    assert.equal(
      await page.locator('#deck').evaluate((el) => getComputedStyle(el).getPropertyValue('--holo').trim()),
      color,
      id + ' swatch must match deck',
    );
    await tap('#setup');
    await tap('.settings [data-open=theme]');
    assert.equal(await page.locator('.brands [aria-pressed=true]').getAttribute('data-theme-id'), id);
    assert.ok(
      await page.locator('.dialog').evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
      id + ' settings must fit at 2560 × 720',
    );
  }
  await tap('[data-theme-id=anvl]');
  assert.equal(await page.locator('#deck').getAttribute('data-theme'), 'anvl');
  await tap('#setup');
  await tap('.settings [data-open=theme]');
  await tap('[data-theme-id=""]');
  await tap('#setup');
  await tap('#modal [data-open=keys]');
  assert.equal(await page.locator('[data-edit]').count(), Object.keys(defaults).length);
  const shortcuts = page.locator('[data-option=enabled]');
  assert.equal(await shortcuts.getAttribute('aria-pressed'), 'true');
  await shortcuts.tap();
  assert.equal(await shortcuts.getAttribute('aria-pressed'), 'false');
  await shortcuts.tap();
  await tap('[data-edit=countermeasures]');
  await tap('[data-record]');
  await page.keyboard.press('ControlRight+KeyY');
  assert.equal(await page.locator('[data-edit=countermeasures] b').textContent(), 'RCtrl+Y');
  await tap('[data-edit=doors]');
  await page.selectOption('[data-mod][aria-label="Alt"]', 'LAlt');
  await page.selectOption('[data-main]', 'Tab');
  await tap('[data-save]');
  assert.equal((await last()).cmd, 'save_keys');
  assert.equal((await last()).settings.bindings.doors, 'LAlt+Tab');
  await notify('key_error', 'Reserved Windows shortcut');
  assert.match(await text('#key-status'), /reserved windows shortcut/i);
  await page.selectOption('[data-main]', 'Z');
  for (const id of ['weapons', 'ping']) {
    await tap(`[data-edit=${id}]`);
    await tap('[data-clear]'); // Exercise the SDK path instead of the keyboard defaults.
  }
  await tap('[data-save]');
  const saved = await last();
  assert.equal(saved.settings.enabled, true);
  assert.deepEqual(saved.settings.bindings, {
    ...defaults,
    countermeasures: 'RCtrl+Y',
    doors: 'LAlt+Z',
    weapons: '',
    ping: '',
  });
  await notify('keys', keyConfig(saved.settings.bindings));
  if (await page.locator('[data-close]').isVisible()) await tap('[data-close]');
  await tap('#setup');
  await tap('#modal [data-open=audio]');
  const cues = ['missile', 'hull', 'shield'];
  assert.equal(await page.locator('[data-listen]').count(), cues.length);
  for (const [i, id] of cues.entries()) {
    await tap(`[data-listen=${id}]`);
    await page.waitForFunction((index) => window.clips.length > index, i);
  }
  assert.equal(await page.evaluate(() => new Set(window.clips).size), cues.length);
  await tap('[data-close]');
  if (has('orig_400i')) {
    await tap('#ship');
    await page.fill('#filter', '400i');
    await tap('[data-model=orig_400i]');
    await match('orig_400i');
  }
  await tap('#link');
  await page.screenshot({ path: 'screenshots/connection.png' });
  await page.fill('input[name=passphrase]', 'test-only');
  await tap('#connection button');
  assert.equal((await page.evaluate(() => window.sent.at(-1))).cmd, 'connect');
  assert.equal(await page.inputValue('input[name=passphrase]'), '');
  await tap('[data-close]');
  assert.equal(await page.locator('.pip').count(), 0);
  const frame = sample();
  delete frame.pips;
  delete frame.capacity;
  delete frame.signatures;
  const session = 73;
  const actions = [
    { name: 'v_lights', category: 'Vehicle' },
    { name: 'v_power_toggle_weapons', category: 'Power' },
    { name: 'v_power_toggle', category: 'Power' },
    { name: 'v_invoke_ping', category: 'Radar', holdable: true },
  ];
  const packet = (includeActions = false) =>
    notify('packet', {
      status: 'connected',
      frame,
      session,
      ...(includeActions ? { actions } : {}),
    });
  await packet(true);
  await match('orig_600i');
  assert.equal(await page.locator('.pip').count(), 0);
  await page.screenshot({ path: 'screenshots/live-fixture.png' });
  await tap('[data-action=weapons]');
  assert.deepEqual(await triggers(), []);
  await tap('[data-enable]');
  assert.deepEqual(await last(), { cmd: 'enable', enabled: true, session });
  await notify('enabled', true);
  await tap('[data-close]');
  await tap('[data-action=weapons]');
  assert.deepEqual(await last(), {
    cmd: 'trigger',
    name: 'v_power_toggle_weapons',
    keyboard: false,
    session,
  });
  const v = frame.vehicle.state;
  assert.equal(await page.locator('#faces .sector').count(), 4);
  const baseline = structuredClone(v);
  v.flight.instruments.g_meter.current = 14;
  await packet();
  assert.equal(await page.locator('#proximity').isVisible(), false, 'G load alone has no banner');
  assert.equal(await page.evaluate(() => window.clips.length), cues.length);
  v.annunciators.misl = 'MAJOR_FLASHING';
  v.health = 0.22;
  v.shields.faces[0] = 0;
  v.flight.instruments.g_meter.current = -14;
  await packet();
  await packet();
  await page.waitForFunction((count) => window.clips.length >= count * 2, cues.length);
  // Repeated frames must play each decoded preview buffer exactly once.
  assert.deepEqual(
    await page.evaluate(
      (count) =>
        window.clips
          .slice(count)
          .map((b) => window.clips.indexOf(b))
          .sort(),
      cues.length,
    ),
    cues.map((_, i) => i),
  );
  Object.assign(v, baseline);
  await packet();
  await choose('right', 'QCK');
  assert.match(await text('#right [data-quick=countermeasures]'), /RCTRL\s*\+\s*Y/i);
  await page.keyboard.down('KeyW');
  await tap('#right [data-quick=countermeasures]');
  await page.keyboard.up('KeyW');
  assert.deepEqual(await last(), { cmd: 'trigger', name: 'countermeasures', keyboard: true, session });
  await page.locator('#right [data-quick=ping]').click({ delay: 360 });
  const ping = await last();
  assert(ping.hold_ms > 0 && ping.hold_ms <= 10000, 'Ping sent as a single held action');
  assert.deepEqual(ping, {
    cmd: 'trigger',
    name: 'v_invoke_ping',
    keyboard: false,
    session,
    hold_ms: ping.hold_ms,
  });
  v.class_name = 'AEGS_Gladius';
  v.name = 'Gladius';
  v.manufacturer = 'Aegis Dynamics';
  v.health = 0.14;
  v.shields = { level: 0.28, faces: [0.28] };
  v.flight.instruments.heading = 45;
  v.flight.instruments.quantum_fuel = null;
  await packet();
  await match('aegs_gladius');
  assert.equal(await page.locator('#deck').getAttribute('data-theme'), 'aegs');
  assert.equal(await page.locator('#faces .sector').count(), 1);
  assert(!(await text('#meters')).includes('QUANTUM'));
  v.shields.faces = [0, 0.56];
  await packet();
  assert.equal(await page.locator('#faces .sector').count(), 2);
  await choose('right', 'Weapon Config');
  await page.screenshot({ path: 'screenshots/damage-fixture.png' });
  delete frame.vehicle;
  delete frame.weapons;
  await packet();
  assert.equal(await page.locator('#gl').getAttribute('data-loaded'), '');
  assert.equal(await page.locator('.meter').count(), 0);
  await notify('packet', { status: 'disconnected', session, message: 'No signal', frame: null, actions: [] });
  assert.equal(await text('#link'), 'LINK');
  assert.equal((await triggers()).length, 3);
  await tap('#link');
  await tap('[data-demo]');
  await page.setViewportSize({ width: 1280, height: 360 });
  await match('orig_600i');
  assert.equal(Math.round((await page.locator('#deck').boundingBox()).width), 1280);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: touch controls, ' +
      pages.length +
      ' pages, QCK, shortcuts, alert playback, held ping, models, themes, 1/2/4 shields, telemetry gaps, opt-in and scaling',
  );
} finally {
  await browser.close();
  server.close();
}
