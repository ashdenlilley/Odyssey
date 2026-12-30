import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { serve } from './preview.mjs';
import { preview } from '../web/stations.js';

const { server, url } = await serve();
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--enable-webgl'],
  });
  const page = await browser.newPage({ viewport: { width: 2560, height: 720 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.setDefaultTimeout(6500);
  await page.addInitScript(() => {
    window.commands = [];
    window.ipc = {
      postMessage(raw) {
        window.commands.push(JSON.parse(raw).cmd);
      },
    };
  });
  await page.goto(url);
  const notify = (event, data) => page.evaluate(([e, d]) => window.odyssey(e, d), [event, data]);
  const tap = (selector) => page.locator(selector).tap();
  const open = async () => {
    if (!(await page.locator('#left .log-mini').count())) {
      await tap('#left [data-menu]');
      await tap('#left [data-page="LOG"]');
    }
    await tap('#left [data-open="log"]');
    await page.waitForSelector('.dialog.log #log-panel');
  };
  const action = (name) => tap('#log-panel [data-log="' + name + '"]');
  await notify('init', { windows: true });
  await notify('edge', { enabled: true, ready: true, signal: true });
  await open();
  assert.equal(await page.locator('.log-mode').textContent(), 'Demo');
  const drag = async (ratio) => {
    const box = await page.locator('#log-position').boundingBox();
    const pos = { x: (box.x + box.width * ratio) / 2560, y: (box.y + box.height / 2) / 720, id: 8 };
    for (const type of ['down', 'move', 'up']) await notify('native_touch', { ...pos, type });
  };
  await drag(0.3);
  assert.equal(await page.locator('.log-mode').textContent(), 'Paused');
  const start = Number(await page.locator('#log-position').inputValue());
  assert.ok(start > 0 && start < 25000);
  await action('play');
  await page.waitForFunction((t) => Number(document.getElementById('log-position').value) > t + 100, start);
  await action('play');
  assert.equal(await page.locator('.log-mode').textContent(), 'Paused');
  await tap('[data-channel="shield"]');
  assert.match(await page.locator('.log-chart').textContent(), /Shields/);
  await action('live');
  await action('store');
  assert.equal(await page.locator('[data-log="store"]').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('odyssey.log.v1')).history), []);
  assert.ok(
    await page
      .locator('#log-panel,.dialog.log,.log-block,.log-transport,.log-measures')
      .evaluateAll((elements) =>
        elements.every((e) => e.clientWidth + 1 >= e.scrollWidth && e.clientHeight + 1 >= e.scrollHeight),
      ),
  );
  await tap('.dialog.log [data-close]');
  const f = preview('ship');
  f.header = { sequence: 1 };
  f.actor.state.tracked_contract.details.title = '<button data-quick="noise">trap</button>';
  await notify('init', { demo: false, connected: true, session: 29, frame: f });
  await open();
  assert.equal(await page.locator('#log-panel [data-quick]').count(), 0);
  assert.equal(await page.locator('.log-mode').textContent(), 'Live');
  f.header.sequence++;
  f.vehicle.state.health = 0.33;
  const packet = (frame) => notify('packet', { status: 'connected', session: 29, frame });
  await packet(f);
  await tap('#log-panel [data-mark="hull"]');
  assert.equal(await page.locator('.log-mode').textContent(), 'Paused');
  assert.match(await page.locator('[data-channel="hull"]').textContent(), /33/);
  f.header.sequence++;
  f.vehicle.state.health = 0.2;
  await packet(f);
  assert.match(await page.locator('[data-channel="hull"]').textContent(), /33/);
  await action('live');
  assert.match(await page.locator('[data-channel="hull"]').textContent(), /20/);
  await packet(preview('pilot'));
  assert.match(await page.locator('.log-events:visible').last().textContent(), /Left controls/);
  assert.equal(await page.evaluate(() => window.commands.includes('trigger')), false);
  assert.deepEqual(errors, []);
  console.log(
    'LOG · touch seek, playback, channel changes, demo isolation, live debrief and zero game commands passed.',
  );
} finally {
  await browser?.close();
  server.close();
}
