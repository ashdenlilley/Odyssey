import { chromium } from 'playwright-core';
import { serve } from './preview.mjs';
import defaults from '../web/keys.json' with { type: 'json' };
import { preview } from '../web/stations.js';
import { preferences } from '../web/guidance.js';
import { Survival } from '../web/survival.js';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const opts = preferences(),
  survival = new Survival();
for (const key of ['health', 'oxygen', 'thirst', 'hunger']) {
  const f = preview('pilot'),
    g = f.actor.vitals[key];
  g.current = 0;
  survival.reset();
  assert.deepEqual(survival.read(f, 1, opts, 0).events, [key]);
  assert.deepEqual(survival.read(f, 1, opts, 1000).events, []);
  g.current = g.max;
  assert.deepEqual(survival.read(f, 1, opts, 2000).active, []);
  g.current = 0;
  assert.deepEqual(survival.read(f, 1, opts, 3000).events, []);
  assert.deepEqual(survival.read(f, 1, { ...opts, disabled: [key] }, 4000).active, []);
}
const vital = preview('eva');
vital.actor.vitals.body_temperature.current = 42;
vital.actor.vitals.heart_rate = 189;
vital.actor.environment.ambient_radiation_rate = 0.4;
assert.deepEqual(survival.read(vital, 2, opts).active.sort(), ['air', 'fast', 'hot', 'radiation']);
vital.actor.vitals.body_temperature.current = 30;
vital.actor.vitals.heart_rate = 12;
assert.deepEqual(survival.read(vital, 2, opts).active.sort(), ['air', 'cold', 'radiation', 'slow']);
const { server, url } = await serve();
let browser;
try {
  await mkdir('screenshots', { recursive: true });
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-webgl', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({
    viewport: { width: 2560, height: 720 },
    hasTouch: true,
  });
  page.setDefaultTimeout(5500);
  const errors = [];
  page.on('pageerror', (err) => {
    errors.push(err.message);
    console.error(err.message);
  });
  await page.addInitScript(() => {
    window.messages = [];
    window.clips = [];
    window.ipc = {
      postMessage: (msg) => window.messages.push(JSON.parse(msg)),
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.clips.push(this.buffer.duration);
      return start.apply(this, args);
    };
  });
  const tap = (sel) => page.locator(sel).first().tap();
  const visible = (sel) => page.locator(sel).isVisible();
  const text = (sel) => page.locator(sel).innerText();
  const emit = (e, d) => page.evaluate(([e, d]) => window.odyssey(e, d), [e, d]);
  const packet = (frame) =>
    emit('packet', {
      status: 'connected',
      frame,
      session: 123,
      canSend: true,
      enabled: true,
      actions: [{ name: 'v_atc_request' }],
    });
  const last = (cmd) => page.evaluate((c) => window.messages.filter((m) => m.cmd === c).at(-1), cmd);
  const shot = async (name) => {
    await page.waitForTimeout(280);
    await page.screenshot({ path: 'screenshots/' + name + '-050.png' });
  };
  const check = async () => {
    const bad = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.dialog,.dialog button,#meters .meter,#core button,.land-pads button,.land-tools button,.land-data,.zone',
        ),
      ]
        .filter(
          (x) => x.offsetWidth && (x.scrollWidth > x.clientWidth + 3 || x.scrollHeight > x.clientHeight + 3),
        )
        .map((x) => [
          x.id || x.className,
          x.textContent.slice(0, 20),
          x.scrollWidth - x.clientWidth,
          x.scrollHeight - x.clientHeight,
        ]),
    );
    assert.deepEqual(bad, []);
  };
  await page.goto(url);
  await page.waitForFunction(
    () =>
      document.querySelector('#gl').dataset.loaded ||
      document.querySelector('#model-message').textContent.includes('folder'),
  );
  await shot('cockpit');
  await tap('#setup');
  await shot('settings');
  await check();
  await tap('[data-open=guidance]');
  await shot('guidance');
  await check();
  await tap('[data-prefs-tab=survival]');
  await shot('survival');
  await check();
  await tap('[data-prefs-tab=voice]');
  await check();
  for (const [i, key] of ['altitude', 'terrain', 'systems', 'survival'].entries()) {
    await tap('[data-say=' + key + ']');
    await page.waitForFunction((i) => window.clips.length > i, i);
  }
  await tap('[data-close]');
  await tap('#link');
  await tap('[data-example=landing]');
  await page.waitForTimeout(120);
  assert.ok(await visible('#views'));
  assert.ok(!(await last('trigger')));
  await check();
  await tap('[data-fast]');
  await check();
  assert.match(await text('#proximity'), /sink rate/i);
  await tap('[data-land]');
  assert.ok(await visible('#left'));
  const keyConfig = {
    keys: ['gear', 'vtol', 'lights'],
    bindings: defaults,
    defaults,
    enabled: false,
    restore_focus: true,
  };
  await emit('init', {
    windows: true,
    keyConfig,
    profile: {
      port: 2942,
      settings: {
        audio: { volume: 45 },
        tracking: true,
        theme: '',
        pages: ['Weapon Config', 'Performance'],
      },
    },
    autoConnect: true,
  });
  const frame = preview('ship'),
    v = frame.vehicle.state,
    i = v.flight.instruments;
  frame.actor.vitals.oxygen.current = 0;
  const beforeCockpit = await page.evaluate(() => window.clips.length);
  await packet(frame);
  await shot('systems');
  assert.equal(await page.evaluate(() => window.clips.length), beforeCockpit);
  await check();
  assert.equal(await visible('#survival'), false);
  assert.equal(await visible('[data-meter=boost]'), true);
  await tap('#land');
  assert.ok(await visible('#views'));
  Object.assign(i, {
    radar_altitude: 62.4,
    altitude: 490.4,
    vertical_speed_indicator: -2.4,
    speed: 5.7,
  });
  Object.assign(v.flight.state, { vtol: 'DEPLOYED', gear: 'DEPLOYED' });
  await packet(frame);
  await shot('landing');
  await check();
  for (const view of ['top', 'side', 'dual', 'perspective']) {
    await tap('[data-view-id=' + view + ']');
    assert.equal((await last('save_settings')).settings.assist.view, view);
    if (view === 'dual') await shot('dual');
  }
  assert.ok(!(await last('trigger')));
  await tap('#approach-right [data-quick=landing_request]');
  assert.deepEqual(await last('trigger'), {
    cmd: 'trigger',
    name: 'v_atc_request',
    keyboard: false,
    session: 123,
  });
  await tap('#approach-right [data-open=guidance]');
  await tap('[data-class-id=xl]');
  await tap('[data-adjust-pref="xl.urgent"][data-by="1"]');
  assert.equal((await last('save_settings')).settings.assist.thresholds.xl.urgent, 10);
  await tap('[data-close]');
  i.vertical_speed_indicator = -8;
  await packet(frame);
  assert.match(await text('#proximity'), /pull up/i);
  await shot('proximity');
  delete i.radar_altitude;
  await packet(frame);
  assert.ok(!(await visible('#proximity')));
  assert.ok(!(await visible('.time-scale')));
  i.radar_altitude = 9;
  Object.assign(v.flight.state, { is_landed: true });
  await packet(frame);
  assert.equal(await visible('#views'), false);
  assert.match(await text('#left [data-menu]'), /weapon config/i);
  assert.match(await text('#right [data-menu]'), /performance/i);
  Object.assign(v.flight.state, { is_landed: false, gear: 'RETRACTED' });
  i.vertical_speed_indicator = 1;
  await packet(frame);
  v.flight.state.gear = 'DEPLOYING';
  await packet(frame);
  assert.equal(await visible('#views'), true);
  await tap('#land');
  await packet(frame);
  assert.equal(await visible('#views'), false);
  i.boost.critical = true;
  await packet(frame);
  assert.match(await text('#proximity'), /boost/i);
  const actor = preview('pilot');
  actor.actor.vitals.oxygen.current = 2;
  await packet(actor);
  await shot('pilot');
  assert.match(await text('#survival'), /oxygen/i);
  await tap('#survival');
  await tap('[data-pref=oxygen]');
  await tap('[data-close]');
  assert.equal(await visible('#survival'), false);
  await packet(frame);
  assert.equal(await visible('#survival'), false);
  await emit('packet', { status: 'disconnected' });
  assert.equal(await visible('#views'), false);
  assert.equal(await visible('#proximity'), false);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: LAND, cameras, controls, auto recovery, counterexamples, voice tests, boost, survival and profile persistence',
  );
} finally {
  await browser?.close();
  server.close();
}
