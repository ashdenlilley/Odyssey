// Exercise Edge Direct at the Wry boundary without claiming any USB device.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { serve } from './preview.mjs';

const { server, url } = await serve();
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--enable-webgl'],
  });
  const viewport = { width: 2560, height: 720 };
  const page = await browser.newPage({ viewport, hasTouch: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/models.json', (route) => route.fulfill({ json: [] }));
  await page.addInitScript(() => {
    window.sent = [];
    window.ipc = { postMessage: (msg) => window.sent.push(JSON.parse(msg)) };
  });
  await page.goto(url);
  const emit = (name, data) => page.evaluate(([name, data]) => window.odyssey(name, data), [name, data]);
  const sent = (cmd) => page.evaluate((cmd) => window.sent.filter((event) => event.cmd === cmd), cmd);
  const panels = async () => (await sent('edge_panel')).map(({ open }) => open);
  const point = (selector) =>
    page.locator(selector).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: (r.x + r.width / 2) / innerWidth, y: (r.y + r.height / 2) / innerHeight };
    });
  const contact = (event, type, pos, id = 65537) => emit(event, { type, id, ...pos });
  const fits = async () =>
    assert.deepEqual(
      await page
        .locator('.dialog, .dialog button, #edge-settings')
        .evaluateAll((els) =>
          els
            .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
            .map((el) => el.innerText.slice(0, 30)),
        ),
      [],
    );
  const item = { ...viewport, id: 'edge', label: 'XENEON EDGE' };
  const displays = { items: [item], pinned: 'edge', supported: true };
  const native = {
    enabled: false,
    ready: true,
    signal: false,
    testing: false,
    touches: 0,
    bus: '',
    error: '',
  };
  const trial = { testing: true, bus: '3-2' };
  const active = { enabled: true, bus: '3-2', signal: true };
  const status = (change = {}) => emit('edge', { ...native, ...change });
  const edge = page.locator('#edge-direct');
  const windows = page.locator('[data-edge=windows]');
  const pad = page.locator('#edge-preview i');
  const back = '.edge header [data-open=displays]';
  const open = '[data-open=edge]';
  const settings = async () => {
    await page.click('#setup');
    await page.click('#modal [data-open=displays]');
  };
  const shot = (name) => page.screenshot({ path: 'screenshots/edge-' + name + '.png' });
  await emit('init', { windows: false });
  await settings();
  assert.equal(await page.locator(open).count(), 0);
  await page.keyboard.press('Escape');
  await emit('init', { windows: true });
  await emit('displays', { ...displays, pinned: '' });
  await settings();
  await fits();
  await page.tap(open);
  assert.deepEqual(await panels(), [true]);
  assert.deepEqual(await sent('test_edge'), [], 'Opening settings must never take over USB');
  assert.ok(await edge.isDisabled());
  assert.equal(await windows.getAttribute('aria-pressed'), 'true');
  await status({ ready: false });
  assert.match(await page.innerText('#edge-display'), /pin.*edge/i);
  await emit('displays', displays);
  assert.ok(await edge.isDisabled());
  await status();
  await emit('displays', { ...displays, bypassed: true });
  assert.ok(await edge.isDisabled());
  await emit('displays', displays);
  assert.match(await edge.innerText(), /test edge direct/i);
  assert.match(await page.innerText('#edge-setup'), /27C0:0859/i);
  assert.match(await page.innerText('#edge-setup'), /portable ZIP.*-Install/i);
  assert.match(await page.innerText('#edge-setup'), /-DownloadInstall/i);
  assert.match(await page.innerText('#edge-setup'), /Set up Edge Direct \(Beta\)/i);
  assert.match(await page.innerText('#edge-warning'), /30-second.*windows.*mouse/i);
  await fits();
  await shot('setup');
  await edge.click();
  assert.deepEqual(await sent('test_edge'), [{ cmd: 'test_edge' }]);
  await status({ error: 'Edge Direct needs usbipd-win on this PC. See docs/edge-direct.md.' });
  assert.match(await page.innerText('#edge-status'), /needs usbipd/i);
  assert.ok(await windows.isEnabled());
  await edge.click();
  await status(trial);
  assert.ok(await windows.isEnabled());
  assert.ok(await edge.isDisabled());
  assert.match(await edge.innerText(), /keep edge direct/i);
  assert.match(await page.innerText('#edge-bus'), /3-2/);
  assert.match(await page.innerText('#edge-timer'), /windows touch returns/i);
  await status({ ...trial, signal: true });
  assert.ok(await edge.isDisabled(), 'Initialisation alone must not qualify as a test press');
  const pos = await point(back);
  await contact('edge_preview', 'down', pos);
  await status({ ...trial, signal: true, touches: 1 });
  await contact('edge_preview', 'down', { x: 0.83, y: 0.32 }, 65538);
  await contact('edge_preview', 'move', { x: 0.25, y: 0.75 });
  await status({ ...trial, signal: true, touches: 2 });
  assert.equal(await pad.count(), 2);
  assert.ok(await edge.isDisabled(), 'Lift all fingers before saving the trial');
  assert.deepEqual(await pad.first().evaluate((el) => [el.style.left, el.style.top]), ['25%', '75%']);
  await fits();
  await shot('trial');
  await contact('edge_preview', 'cancel', pos, 65538);
  await contact('edge_preview', 'up', pos);
  assert.equal(await pad.count(), 0);
  assert.ok(await edge.isEnabled());
  assert.deepEqual(await panels(), [true], 'Preview cannot activate the button under a contact');
  assert.deepEqual(await sent('set_edge'), []);
  await status({ ...trial, touches: 2, signal: false });
  assert.ok(await edge.isDisabled());
  await status({ ...trial, touches: 2, signal: true });
  await edge.click();
  assert.deepEqual(await sent('set_edge'), [{ cmd: 'set_edge', enabled: true }]);
  await status(active);
  assert.match(await page.innerText('#edge-mode'), /USB connected/i);
  assert.match(await page.innerText('#edge-signal'), /awaiting touch/i);
  assert.equal(await page.locator('#setup.edge-live').count(), 0);
  await shot('connected');
  const grid = await point('#edge-preview');
  await contact('edge_preview', 'down', grid);
  await contact('native_touch', 'down', grid);
  await status({ ...active, touches: 1 });
  assert.equal(await pad.count(), 1);
  assert.match(await page.innerText('#edge-mode'), /Edge Direct active/i);
  assert.match(await page.innerText('#edge-count'), /1 contact$/i);
  assert.equal(await page.locator('#setup.edge-live').count(), 1);
  await contact('edge_preview', 'up', grid);
  await contact('native_touch', 'up', grid);
  assert.equal(await edge.getAttribute('aria-pressed'), 'true');
  assert.ok(await page.locator('#edge-timer').isHidden());
  await fits();
  await shot('active');
  await contact('native_touch', 'down', pos);
  await contact('native_touch', 'up', pos);
  assert.deepEqual(await panels(), [true, false]);
  assert.match(await page.innerText(open), /edge direct active/i);
  await fits();
  await shot('display');
  await page.click(open);
  await status({ ...active, signal: false, error: 'Edge Direct could not reconnect to USB bus 3-2.' });
  assert.match(await edge.innerText(), /retry/i);
  await edge.click();
  assert.equal((await sent('test_edge')).length, 3);
  await status({ ...active, signal: false, ready: false, error: 'Edge Direct is paused.' });
  assert.ok(await edge.isDisabled());
  await windows.click();
  assert.deepEqual((await sent('set_edge')).at(-1), { cmd: 'set_edge', enabled: false });
  await status();
  await edge.click();
  await status(trial);
  await windows.click();
  assert.deepEqual(
    (await sent('set_edge')).map((m) => m.enabled),
    [true, false, false],
  );
  await status();
  await edge.click();
  await status({ ...trial, signal: true, touches: 1 });
  await status({ error: 'Edge Direct test timed out. Windows touch restored.' });
  assert.equal(await windows.getAttribute('aria-pressed'), 'true');
  assert.match(await edge.innerText(), /test edge direct/i);
  assert.ok(await page.locator('#edge-timer').isHidden());
  await edge.click();
  await status(trial);
  await page.keyboard.press('Escape');
  assert.deepEqual((await panels()).slice(-2), [true, false]);
  await status();
  await status(active);
  const gear = await point('#setup');
  await contact('native_touch', 'down', gear);
  await status({ ...active, touches: 1 });
  await contact('native_touch', 'up', gear);
  const badge = '#edge-settings-status';
  assert.match(await page.innerText(badge), /edge direct active/i);
  await fits();
  await shot('settings');
  await emit('displays', { ...displays, parked: true });
  assert.match(await page.innerText(badge), /paused/i);
  await emit('displays', displays);
  await status({ ...active, signal: false, error: 'Cable removed.' });
  assert.match(await page.innerText(badge), /offline/i);
  assert.equal(await page.locator('#setup.edge-live').count(), 0);
  await status(active);
  assert.match(await page.innerText(badge), /USB connected/i);
  await status();
  assert.match(await page.innerText(badge), /Windows touch/i);
  await page.click(open);
  assert.equal(await page.locator('.edge header [data-open=settings]').count(), 1);
  await page.click('.edge [data-close]');
  await page.click('#setup');
  await page.click('#modal [data-open=displays]');
  await page.click(open);
  await page.mouse.click(24, 24);
  await settings();
  await page.click(open);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  assert.deepEqual((await panels()).slice(-6), [true, false, true, false, true, false]);
  assert.deepEqual(await sent('trigger'), []);
  assert.deepEqual(errors, []);
  console.log('PASS: Edge Direct opt-in, isolated preview, trial, release, rollback and display routing.');
} finally {
  await browser?.close();
  server.close();
}
