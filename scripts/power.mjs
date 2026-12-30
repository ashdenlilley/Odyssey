// Windows and the game are simulated at the IPC boundary. A shortcut request
// must never itself advance the display or save an allocation.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { serve } from './preview.mjs';
import { sample } from '../web/data.js';
import defaults from '../web/keys.json' with { type: 'json' };
import { pipAction, allocationProfiles } from '../web/allocations.js';

const ids = Object.keys(defaults).filter(pipAction);
assert.equal(ids.length, 13);
assert.deepEqual(
  Object.keys(allocationProfiles({ class_x: { weapons: { min: 1, max: 4, current: 0 } } })),
  [],
);
const { server, url } = await serve();
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-webgl', '--enable-unsafe-swiftshader'],
});
try {
  await mkdir('screenshots', { recursive: true });
  const p = await browser.newPage({ viewport: { width: 2560, height: 720 }, hasTouch: true });
  p.setDefaultTimeout(5500);
  const errors = [];
  p.on('pageerror', (err) => errors.push(err.message));
  await p.addInitScript(() => {
    window.sent = [];
    window.ipc = { postMessage: (data) => window.sent.push(JSON.parse(data)) };
  });
  const send = (event, data) => p.evaluate(([event, data]) => window.odyssey(event, data), [event, data]);
  const sent = (cmd) => p.evaluate((id) => window.sent.filter((m) => m.cmd === id), cmd);
  const last = async (cmd) => (await sent(cmd)).at(-1);
  const settings = async () => (await last('save_settings')).settings;
  const tap = (sel) => p.locator(sel).tap();
  const shot = (name) => p.screenshot({ path: 'screenshots/power-' + name + '.png', animations: 'disabled' });
  const keyboard = (bindings) => ({
    bindings,
    enabled: true,
    keys: Object.keys(bindings).filter((id) => bindings[id]),
    defaults,
  });
  const legacy = { ...defaults, gear: 'X' };
  for (const name of ids) legacy[name] = '';
  const frame = sample();
  const ship = frame.vehicle.state;
  // Leave the demo-only frame.pips field in the fixture. It must be ignored.
  let epoch = 21;
  const packet = () =>
    send('packet', { status: 'connected', frame, session: 8, powerEpoch: epoch, canSend: true });
  const init = async (profile, keyConfig) => {
    await p.goto(url);
    await p.waitForSelector('#left .body');
    await send('init', {
      windows: true,
      profile: { port: 2942, settings: profile },
      keyConfig,
      autoConnect: true,
    });
    await packet();
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(320);
  };
  await init(null, keyboard(legacy));
  assert.equal(await p.locator('.pip-bank').count(), 0);
  await tap('#left [data-pip-keys]');
  assert.ok(await p.locator('[data-edit=weapons_up]').isVisible());
  assert.equal(await p.locator('.power-keys [data-edit]').count(), 13);
  await tap('[data-power-defaults]');
  await tap('[data-edit=shields_max]');
  await tap('[data-record]');
  await p.keyboard.press('AltRight+KeyM');
  await tap('[data-save]');
  const { bindings } = (await last('save_keys')).settings;
  assert.equal(bindings.gear, 'X');
  for (const id of ids) assert.equal(bindings[id], id === 'shields_max' ? 'RAlt+M' : defaults[id]);
  await send('keys', keyboard(bindings));
  assert.equal(await p.locator('.pip-bank[data-source-kind=unknown]').count(), 3);
  await tap('#right [data-menu]');
  await tap('#right [data-page="Power Management"]');
  const lit = async (id = 'weapons', side = 'left') =>
    p.locator(`#${side} [data-system=${id}] .pip-lamps i.lit`).count();
  const adjust = async (id, count, field = 'current') => {
    for (let i = 0; i < Math.abs(count); i++)
      await tap(`[data-adjust-pip="${id}.${field}.${Math.sign(count)}"]`);
  };
  const sync = async (values, capture = false) => {
    await tap('#left .pip-toolbar [data-pip-sync]');
    assert.ok(await p.locator('[data-save-pips]').isDisabled());
    if (capture) {
      await adjust('engines', 1, 'min');
      await adjust('weapons', 1, 'max');
    }
    for (const [i, id] of ['weapons', 'engines', 'shields'].entries()) await adjust(id, values[i]);
    if (capture) {
      await p.locator('#toast').waitFor({ state: 'hidden' });
      await shot('sync');
    }
    await tap('[data-save-pips]');
  };
  await sync([3, 3, 4], true);
  assert.equal(await lit(), 3);
  assert.equal(await lit('engines', 'right'), 4);
  assert.deepEqual((await settings()).cockpit.allocations.class_orig_600i.weapons, {
    min: 0,
    current: 3,
    max: 6,
  });
  assert.equal((await sent('trigger')).length, 0);
  const press = async (name, side = 'left') => {
    const count = (await sent('trigger')).length;
    await tap(`#${side} [data-allocate=${name}]`);
    const command = await last('trigger');
    assert.equal((await sent('trigger')).length, count + 1);
    assert.deepEqual(command, {
      cmd: 'trigger',
      session: 8,
      powerEpoch: epoch,
      powerId: command.powerId,
      name,
      keyboard: true,
    });
    assert.ok(command.powerId > 0);
    return command;
  };
  const ack = (request, ok = true) =>
    send('power_result', { ...request, ok, error: ok ? null : 'Game lost focus' });
  const first = await press('weapons_up', 'right');
  assert.ok(await p.locator('#left [data-allocate=engines_up]').isDisabled());
  assert.equal(await lit(), 3);
  await ack({ ...first, session: 7 });
  await ack({ ...first, name: 'engines_up' });
  assert.equal(await lit(), 3);
  await ack(first);
  await ack(first);
  assert.equal(await lit(), 4);
  assert.equal(await lit('weapons', 'right'), 4);
  await ack(await press('weapons_down'), false);
  assert.equal(await lit(), 4);
  for (const [id, max, min] of [
    ['weapons', 6, 0],
    ['engines', 5, 1],
    ['shields', 5, 0],
  ]) {
    for (const [step, n] of [
      ['min', min],
      ['up', min + 1],
      ['max', max],
      ['down', max - 1],
    ]) {
      await ack(await press(id + '_' + step));
      assert.equal(await lit(id), n);
      assert.equal((await settings()).cockpit.allocations.class_orig_600i[id].current, n);
    }
  }
  await p.locator('#toast').waitFor({ state: 'hidden' });
  await shot('paired');
  await p.locator('#left').screenshot({ path: 'screenshots/power-mfd.png' });
  await tap('#right [data-menu]');
  await tap('#right [data-page="Configuration"]');
  await p.waitForTimeout(320);
  await shot('065');
  await tap('#left [data-pip-keys]');
  await shot('keys');
  await tap('[data-edit=weapons_up]');
  await tap('[data-clear]');
  await tap('[data-save]');
  const removed = await last('save_keys');
  assert.equal(removed.settings.bindings.weapons_up, '');
  await send('keys', keyboard(removed.settings.bindings));
  const before = (await sent('trigger')).length;
  await tap('[data-allocate=weapons_up]');
  assert.ok(await p.locator('[data-edit=weapons_up].selected').isVisible());
  assert.equal((await sent('trigger')).length, before);
  await send('keys', keyboard(bindings));
  frame.game.menu_open = true;
  await packet();
  assert.ok(await p.locator('[data-allocate=weapons_up]').isDisabled());
  frame.game.menu_open = false;
  ship.power.weapons = false;
  await packet();
  assert.equal(await p.locator('[data-action=weapons]').getAttribute('aria-pressed'), 'false');
  assert.ok(await p.locator('[data-allocate=weapons_up]').isDisabled());
  ship.power.weapons = true;
  await packet();
  // Exercise the Edge Direct contact path at its Wry boundary. A seat
  // change while the finger is down must invalidate the original touch.
  await send('edge', { enabled: true, ready: true, signal: true, testing: false, bus: '3-5' });
  const pos = await p.locator('[data-allocate=weapons_up]').evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { id: 65538, x: (r.x + r.width / 2) / innerWidth, y: (r.y + r.height / 2) / innerHeight };
  });
  const contact = (type) => send('native_touch', { ...pos, type });
  await contact('down');
  epoch++;
  await packet();
  await contact('up');
  assert.equal((await sent('trigger')).length, before);
  await contact('down');
  await contact('up');
  assert.equal((await sent('trigger')).length, before + 1);
  assert.equal((await last('trigger')).name, 'weapons_up');
  await ack(await last('trigger'));
  assert.equal(await lit(), 6);
  await ack(await press('weapons_down'));
  assert.equal(await lit(), 5);
  // Same session, different ship. Delayed results cannot leak between profiles.
  const delayed = await press('weapons_up');
  ship.class_name = 'AEGS_Idris_P';
  ship.name = 'Idris-P';
  epoch++;
  await packet();
  await ack(delayed);
  assert.equal(await lit(), 0);
  await sync([1, 2, 3]);
  assert.equal(await lit(), 1);
  await tap('[data-system=weapons] .pip-level');
  await adjust('weapons', 1);
  ship.class_name = 'orig_600i';
  ship.name = '600i';
  epoch++;
  await packet();
  assert.equal(await p.locator('#pip-sync').count(), 0);
  assert.equal(await lit(), 5);
  const profile = await settings();
  assert.equal(profile.cockpit.allocations.class_aegs_idris_p.weapons.current, 1);
  await init(profile, keyboard(bindings));
  assert.equal(await lit(), 5);
  assert.match(await p.locator('.pip-toolbar').innerText(), /saved estimate/i);
  assert.deepEqual(await sent('trigger'), []);
  // A future normalised readout overrides estimates but never replaces a switch.
  ship.power_allocations = { weapons: { current: 2, max: 6 } };
  await packet();
  assert.equal(await lit(), 2);
  assert.equal(await p.locator('[data-system=weapons] .pip-bank').getAttribute('data-source-kind'), 'live');
  delete ship.power_allocations;
  await packet();
  await tap('[data-pip-reset]');
  await tap('#modal header [data-close]');
  assert.deepEqual(await sent('trigger'), []);
  await tap('[data-pip-reset]');
  await tap('#modal [data-allocate=power_reset]');
  assert.equal(await lit(), 5);
  await ack(await last('trigger'));
  const book = (await settings()).cockpit.allocations;
  assert.deepEqual(book.class_orig_600i.weapons, { min: 0, current: null, max: 6 });
  assert.equal(book.class_aegs_idris_p.weapons.current, 1);
  assert.equal(await p.locator('.pip-bank[data-source-kind=unknown]').count(), 3);
  frame.turret = {};
  await packet();
  assert.equal(await p.locator('[data-allocate]:visible').count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: 13 power bindings, local sync, caps, two MFDs, matched delivery results, Edge Direct gestures, menu and seat guards, ship recall, reset and live precedence.',
  );
} finally {
  await browser.close();
  server.close();
}
