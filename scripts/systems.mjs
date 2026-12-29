import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { serve } from './preview.mjs';
import { preview } from '../web/stations.js';
import { observeSystems, performanceGraphs, readiness, serverHealth, weaponMarkers } from '../web/systems.js';

assert.equal(readiness({}), null);
assert.equal(readiness({ is_powered: true }), null);
assert.equal(readiness({ is_powered: false, ready_to_fire: true }), 'off');
assert.equal(readiness({ ready_to_fire: false }), 'blocked');
assert.equal(readiness({ ready_to_fire: true }), 'ready');
assert.equal(weaponMarkers({ weapons: { weapons: [{ name: 'M7A', ready_to_fire: true }] } }), '');
assert.equal(serverHealth({ fps: 88 }).severity, null, 'Client FPS cannot imply a healthy server');
for (const [key, limitValues] of Object.entries({
  fps: [20, 10, 0],
  ping_ms: [0, 100, 180],
  packet_loss_percent: [0, 1, 3],
})) {
  for (const [i, value] of limitValues.entries()) {
    const source = key === 'fps' ? 'server' : 'network';
    assert.equal(serverHealth({ [source]: { [key]: value } }).severity, i);
  }
}
assert.equal(
  serverHealth({ server: { fps: 30 }, network: { ping_ms: 6, packet_loss_percent: 5 } }).severity,
  2,
);

// Deterministic time avoids sleeps. Even if telemetry arrives many times
// in a second, the trace retains exactly one observation for that second.
const trace = (time, debug, session = 1) => {
  const frame = { game: { debug } };
  observeSystems({ frame, connected: true, session }, time);
  return performanceGraphs(frame).match(/class="perf-line" d="([^"]+)"/)?.[1];
};
const sample = (time, fps, shard_id = 'alpha', session = 1) =>
  trace(time, { server: { fps }, shard_id }, session);
const demo = preview('ship');
observeSystems({ frame: demo, demo: true }, 0);
assert.match(performanceGraphs(demo), /Demo.*Details/i);
assert.equal(sample(0, 30), 'M300 7h.1', 'Demo history must be dropped on connection');
assert.equal(sample(500, 0), 'M300 72h.1');
assert.match(sample(1100, 22), /L300/);
assert.equal(trace(2000, {}), undefined);
assert.equal(sample(3000, 0).match(/M/g).length, 2, 'Do not bridge missing frames');
assert.equal(sample(5000, 0).match(/M/g).length, 3, 'Do not bridge time gaps');
assert.equal(sample(6000, 30, 'bravo'), 'M300 7h.1', 'Shard reset');
assert.equal(sample(7000, 0, 'bravo', 2), 'M300 72h.1', 'Session reset');
let path;
for (let i = 0; i < 90; i++) path = sample(8000 + i * 1000, 19, 'bravo', 2);
assert.equal(path.match(/[ML]/g).length, 60, 'Bounded one-minute window');

const { server, url } = await serve();
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--enable-webgl'],
  });
  const page = await browser.newPage({ viewport: { width: 2560, height: 720 }, hasTouch: true });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.ipc = { postMessage() {} };
  });
  await page.goto(url);
  const notify = (event, data) => page.evaluate(([e, d]) => window.odyssey(e, d), [event, data]);
  const packet = (frame) => notify('packet', { status: 'connected', session: 8, frame });
  const tap = (s) => page.locator(s).tap();
  const choose = async (side, name) => {
    await tap('#' + side + ' [data-menu]');
    await tap('#' + side + ' .page-list [data-page="' + name + '"]');
  };
  await notify('init', { windows: true });
  await choose('left', 'Weapon Config');
  await choose('right', 'Performance');
  await tap('#left [data-group="0,0"]');
  assert.equal(await page.locator('#left [data-group="0,0"]').getAttribute('aria-pressed'), 'false');
  const frame = preview('ship');
  const guns = frame.weapons.weapons;
  guns[0].ready_to_fire = false;
  guns[1].is_powered = false;
  guns.push(
    ...Array.from({ length: 22 }, (_, i) => ({
      name: '<test> Special long-range repeater ' + i,
      ready_to_fire: i % 2 === 0,
      is_powered: true,
      contained_in_preset: false,
    })),
  );
  const hasModel = (await fetch(url + '/models.json').then((r) => r.json())).includes('orig_600i');
  await notify('init', { demo: false, connected: true, session: 8, frame });
  if (hasModel) await page.waitForSelector('#gl[data-loaded=orig_600i]');
  assert.equal(await page.locator('.weapon-row').count(), guns.length);
  assert.equal(await page.locator('.weapon-row test').count(), 0);
  assert.equal(await page.locator('[data-group]').count(), 0, 'Live presets are read-only');
  assert.deepEqual(
    await page
      .locator('.weapon-row .gun-state')
      .evaluateAll((nodes) => nodes.slice(0, 3).map((el) => el.dataset.state)),
    ['blocked', 'off', 'ready'],
  );
  assert.equal(await page.locator('.weapon-mark').count(), 4);
  assert.equal(await page.locator('.weapon-mark:visible').count(), hasModel ? 4 : 0);
  assert.match(await page.locator('.weapon-mark').first().textContent(), /1\/3/);
  assert.equal(await page.locator('#right .perf-chart').count(), 4);
  assert.ok(
    await page
      .locator('.perf-chart,.weapon-row')
      .evaluateAll((nodes) => nodes.every((el) => el.clientWidth + 1 >= el.scrollWidth)),
  );
  await tap('#server-badge button');
  assert.equal(await page.locator('#station-info .perf-chart').count(), 4);
  frame.game.debug.network.packet_loss_percent = 4;
  await packet(frame);
  assert.equal(await page.locator('#station-info .perf-link').getAttribute('data-level'), '2');
  delete frame.game.debug;
  delete frame.weapons;
  await packet(frame);
  assert.equal(await page.locator('.perf-chart,.weapon-mark,.weapon-row').count(), 0);
  assert.equal(await page.locator('#server-badge button').getAttribute('data-level'), 'none');
  await tap('#modal [data-close]');
  await packet(preview('pilot'));
  await tap('#away [data-open=performance]');
  assert.equal(await page.locator('#station-info .perf-chart').count(), 4);
  await packet(preview('gunner'));
  assert.equal(await page.locator('#modal').isVisible(), false);
  assert.ok(await page.locator('.mounts .gun-state').count());
  delete frame.vehicle.state.class_name;
  frame.vehicle.state.name = 'No matching ship';
  frame.weapons = demo.weapons;
  await packet(frame);
  assert.equal(await page.locator('.weapon-mark:visible').count(), 0, 'Hide markers without a matching GLB');
  assert.deepEqual(errors, []);
  console.log('Individual weapons, grouped ship markers, server severity, and performance history passed.');
} finally {
  await browser?.close();
  server.close();
}
