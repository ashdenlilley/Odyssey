// Mock only Wry's IPC boundary. These passphrases and frames never leave Chrome.
import { chromium } from 'playwright-core';
import { serve } from './preview.mjs';
import defaults from '../web/keys.json' with { type: 'json' };
import { sample } from '../web/data.js';
import { preview } from '../web/stations.js';
import assert from 'node:assert/strict';
const { server, url } = await serve();
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-webgl', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 2560, height: 720 }, hasTouch: true });
  page.setDefaultTimeout(6600);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.addInitScript(() => {
    window.messages = [];
    window.ipc = { postMessage: (msg) => window.messages.push(JSON.parse(msg)) };
    window.clips = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.clips++;
      return start.apply(this, args);
    };
    localStorage.setItem('odyssey', JSON.stringify({ theme: 'rsi' }));
  });
  const tap = (sel) => page.locator(sel).first().tap();
  const text = (sel) => page.locator(sel).innerText();
  const attr = (sel, key) => page.locator(sel).getAttribute(key);
  const visible = (sel) => page.locator(sel).isVisible();
  const theme = () => attr('#deck', 'data-theme');
  const emit = (event, data) => page.evaluate(([e, d]) => window.odyssey(e, d), [event, data]);
  const last = (cmd) => page.evaluate((c) => window.messages.filter((m) => m.cmd === c).at(-1), cmd);
  const fits = async () => {
    const oversize = await page.evaluate(() =>
      [...document.querySelectorAll('.dialog,.dialog button,.dialog input,.column,.quick-key')]
        .filter(
          (x) =>
            x.offsetWidth > 0 && (x.scrollWidth > x.clientWidth + 2 || x.scrollHeight > x.clientHeight + 2),
        )
        .map((x) => x.textContent.slice(0, 18)),
    );
    assert.deepEqual(oversize, []);
  };
  const models = await fetch(url + '/models.json').then((r) => r.json());
  const ship = async (id) => {
    if (models.includes(id))
      await page.waitForFunction((id) => document.querySelector('#gl').dataset.loaded === id, id);
  };
  await page.goto(url);
  await ship('orig_600i');
  assert.equal(await theme(), 'orig', 'legacy theme unlocks once');
  const profile = {
    rememberAvailable: true,
    remember: true,
    sdkActions: true,
    saved: true,
    port: 3042,
    settings: {
      audio: { volume: 40, muted: ['gforce', 'hull'], gforce: 6, hull: 25 },
      tracking: true,
      theme: '',
      pages: ['Power Management', 'QCK'],
    },
  };
  const keyConfig = {
    keys: Object.keys(defaults).filter((key) => defaults[key]),
    bindings: defaults,
    defaults,
    enabled: true,
  };
  await emit('init', { windows: true, keyConfig, profile, autoConnect: true });
  assert.equal(await theme(), 'mono');
  assert.equal(await text('#link'), 'LINK');
  assert.deepEqual((await last('save_settings')).settings.audio, { volume: 40, muted: ['hull'], hull: 25 });
  const actions = [{ name: 'v_power_toggle_weapons', category: 'Vehicle' }];
  const packet = (frame, extra = {}) =>
    emit('packet', {
      status: 'connected',
      session: 8,
      enabled: true,
      canArm: true,
      canSend: true,
      actions,
      frame,
      ...extra,
    });
  await packet(
    { game: { state: 'FRONT_END' } },
    { session: 7, canSend: false, sdkStatus: 'Waiting for a game session' },
  );
  assert.equal(await text('#link'), 'ARMED');
  await tap('#link');
  assert.match(await text('#status'), /connected/i);
  assert.ok(await page.locator('#enable').isEnabled());
  assert.match(await text('#enable'), /disable sdk actions/i);
  assert.match(await text('#sdk-status'), /remembers this choice/i);
  assert.equal(await last('enable'), undefined);
  assert.equal(await last('trigger'), undefined);
  assert.equal(await page.inputValue('[name=passphrase]'), '');
  assert.equal(await page.inputValue('[name=port]'), '3042');
  assert.match(await text('#sdk-status'), /waiting/i);
  await fits();
  await tap('#enable');
  assert.deepEqual(await last('enable'), { cmd: 'enable', enabled: false, session: 7 });
  await emit('enabled', false);
  await emit('profile', { ...profile, sdkActions: false });
  assert.equal(await text('#link'), 'LIVE');
  assert.match(await text('#enable'), /enable sdk actions/i);
  assert.doesNotMatch(await text('#sdk-status'), /enable game telemetry actions/i);
  await tap('#enable');
  assert.deepEqual(await last('enable'), { cmd: 'enable', enabled: true, session: 7 });
  await emit('enabled', true);
  await emit('profile', profile);
  const frame = sample(),
    v = frame.vehicle.state;
  delete frame.pips;
  await packet(frame);
  await tap('[data-close]');
  await ship('orig_600i');
  assert.equal(await theme(), 'orig');
  assert.equal(await text('#link'), 'ARMED');
  await fits();
  await tap('#left [data-action=weapons]');
  assert.equal((await last('trigger')).session, 8);
  await packet(frame, { actions: [], canArm: false, enabled: false, sdkStatus: 'No SDK actions advertised' });
  assert.equal(await text('#link'), 'LIVE');
  await tap('#link');
  assert.ok(await page.locator('#enable').isDisabled());
  assert.match(await text('#enable'), /auto/i);
  assert.match(await text('#sdk-status'), /no sdk actions/i);
  await page.screenshot({ path: 'screenshots/connection-040.png' });
  await tap('#connection button');
  assert.deepEqual(await last('connect'), { cmd: 'connect', port: 3042, passphrase: '', remember: true });
  await tap('[data-forget]');
  assert.ok(await last('forget'));
  await emit('profile', { ...profile, saved: false, remember: false });
  assert.equal(await attr('[data-remember]', 'aria-checked'), 'false');
  await tap('[data-remember]');
  await page.fill('[name=passphrase]', 'never-store-this-test-value');
  await tap('#connection button');
  assert.equal((await last('connect')).remember, true);
  assert.equal(await page.inputValue('[name=passphrase]'), '');
  assert.equal(
    await page.evaluate(() => JSON.stringify(localStorage).includes('never-store-this-test-value')),
    false,
  );
  await tap('[data-close]');
  await packet(frame);
  await ship('orig_600i');
  if (models.includes('rsi_polaris')) {
    await tap('#ship');
    await tap('[data-model=rsi_polaris]');
    await ship('rsi_polaris');
    assert.equal(await theme(), 'orig', 'manual model keeps real manufacturer');
  }
  Object.assign(v, { class_name: 'AEGS_Idris_P', manufacturer: 'Aegis Dynamics', name: 'Aegis Idris-P' });
  await packet(frame);
  assert.equal(await theme(), 'aegs');
  await ship('aegs_idris_p_fw_25');
  await tap('#setup');
  await tap('.settings [data-open=theme]');
  await tap('[data-theme-id=mono]');
  assert.equal((await last('save_settings')).settings.theme, 'mono');
  await packet(frame);
  assert.equal(await theme(), 'mono');
  await tap('#setup');
  await tap('.settings [data-open=theme]');
  await tap('[data-theme-id=""]');
  assert.equal(await theme(), 'aegs');
  assert.equal(await visible('#threat'), false);
  v.annunciators.misl = 'MAJOR_FLASHING';
  await packet(frame);
  await packet(frame);
  await page.waitForFunction(() => window.clips > 0);
  assert.equal(await page.evaluate(() => window.clips), 1);
  await tap('#setup');
  assert.ok(await visible('#threat'));
  await tap('[data-close]');
  assert.match(await text('#threat'), /missile incoming/i);
  frame.weapons.countermeasures[0].amount -= 3;
  await packet(frame);
  assert.match(await text('#flash'), /decoy.*3/i);
  await page.waitForTimeout(220);
  await page.screenshot({ path: 'screenshots/incoming-040.png' });
  v.annunciators.misl = 'OFF';
  frame.weapons.countermeasures[1].amount--;
  await packet(frame);
  assert.equal(await visible('#threat'), false);
  assert.match(await text('#flash'), /noise/i);
  await page.waitForTimeout(220);
  await page.screenshot({ path: 'screenshots/noise-040.png' });
  v.name = 'Unknown';
  v.class_name = 'XYZ_unknown';
  v.manufacturer = 'Anvil Aerospace';
  frame.weapons.countermeasures[0].amount = 4;
  await packet(frame);
  assert.equal(await theme(), 'anvl');
  assert.equal(await visible('#flash'), false);
  const inventory = frame.weapons.countermeasures;
  frame.weapons.countermeasures = [];
  await packet(frame);
  inventory[0].amount = 2;
  frame.weapons.countermeasures = inventory;
  await packet(frame);
  assert.equal(await visible('#flash'), false);
  frame.force_feedback = { angular: { x: { resistance: 0.2, damping: 0.35 } }, stick_shaker: 0.4 };
  await tap('#link');
  await tap('[data-open=signals]');
  await packet(frame);
  assert.match(await text('#signals'), /20% \/ 35%/);
  await tap('[data-close]');
  const actor = preview('pilot');
  actor.events = { events: [{ type: 'ACTOR_DOWNED' }] };
  await packet(actor);
  assert.equal(await theme(), 'mono');
  assert.match(await text('#survival'), /downed/i);
  actor.events.events[0].type = 'ACTOR_RESPAWN';
  await packet(actor);
  assert.equal(await visible('#survival'), false);
  await emit('packet', { status: 'disconnected' });
  assert.equal(await text('#link'), 'LINK');
  assert.equal(await visible('#threat'), false);
  await tap('#link');
  await tap('[data-demo]');
  await ship('orig_600i');
  await tap('#link');
  await fits();
  await tap('[data-missile]');
  assert.match(await text('#threat'), /test/i);
  await tap('#right [data-quick=noise]');
  assert.match(await text('#flash'), /demo/i);
  assert.equal(await page.evaluate(() => window.messages.filter((m) => m.cmd === 'trigger').length), 1);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: 0.4 profile migration, secret handling, link vs SDK, live colour changes, warning edge, charge drops, feedback, downed and demo isolation.',
  );
} finally {
  await browser?.close();
  server.close();
}
