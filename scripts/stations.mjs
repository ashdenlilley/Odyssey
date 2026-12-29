import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { serve } from './preview.mjs';
import { preview } from '../web/stations.js';
import defaults from '../web/keys.json' with { type: 'json' };

const { server, url } = await serve();
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--enable-webgl'],
  });
  const viewport = { width: 2560, height: 720 };
  const page = await browser.newPage({ viewport, hasTouch: true });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // Use the bundled anatomy and an isolated IPC boundary, even when a local GLB library exists.
  await page.route('**/models.json', (route) => route.fulfill({ json: [] }));
  await page.addInitScript(() => {
    window.sent = [];
    window.ipc = { postMessage: (message) => window.sent.push(JSON.parse(message)) };
  });
  await page.goto(url);
  const notify = (event, data) =>
    page.evaluate(([event, data]) => window.odyssey(event, data), [event, data]);
  const sent = (cmd) => page.evaluate((cmd) => window.sent.filter((m) => m.cmd === cmd), cmd);
  const tap = (selector) => page.locator(selector).tap();
  const text = (selector) => page.locator(selector).innerText();
  const visible = (selector) => page.locator(selector).isVisible();
  const close = () => tap('#modal [data-close]');
  const packet = async (frame, station, session = 1) => {
    await notify('packet', { status: 'connected', frame, session });
    assert.equal(await page.locator('#deck').getAttribute('data-station'), station);
    const away = station === 'pilot' || station === 'gunner';
    assert.equal(await visible('#away'), away);
    for (const section of ['#left', '#core', '#right']) assert.equal(await visible(section), !away);
    assert.doesNotMatch(await text('#deck'), /\b(?:NaN|undefined|null|Infinity)\b/i);
  };
  // The Windows overlay sends normalized client coordinates, without a browser click.
  const center = (selector) =>
    page.locator(selector).evaluate((el) => {
      const box = el.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      if (!el.contains(document.elementFromPoint(x, y))) throw new Error('Obscured target ' + el.outerHTML);
      return { x: x / innerWidth, y: y / innerHeight };
    });
  const touch = (type, point, id = 17) => notify('native_touch', { id, type, ...point });
  const nativeTap = async (selector) => {
    const point = await center(selector);
    await touch('down', point);
    await touch('up', point);
  };

  const items = Array.from({ length: 8 }, (_, i) => ({
    id: 'monitor-' + i,
    label: i === 1 ? 'XENEON EDGE' : 'Display ' + i,
    ...viewport,
  }));
  const displays = { items, supported: true, pinned: '', parked: false, bypassed: false, mouse: false };
  const keyConfig = {
    bindings: defaults,
    defaults,
    keys: Object.keys(defaults).filter((key) => defaults[key]),
    enabled: true,
    restore_focus: true,
  };
  await notify('init', { windows: true, keyConfig });
  await notify('displays', displays);
  await notify('touch_protection', true);
  await tap('#link');
  await page.fill('input[name=passphrase]', 'test');
  await tap('#connection button');
  assert.equal((await sent('connect')).length, 1);
  await close();

  const cockpit = preview('ship');
  const pilot = preview('pilot');
  await packet({}, 'standby');
  await packet(pilot, 'pilot');
  await page.waitForSelector('#pilot[data-loaded]');
  assert.equal(await page.locator('#pilot').getAttribute('data-loaded'), 'anatomy');
  assert.match(await text('#field-left'), /new babbage/i);
  assert.match(await text('#field-right'), /port tressler/i);
  assert.match(await text('#vitals'), /oxygen/i);
  await nativeTap('#away [data-open=performance]');
  assert.match(await text('#station-info'), /26\s*ms/i);
  await packet(preview('eva'), 'pilot');
  assert.match(await text('#away-bar'), /\bEVA\b/);
  assert.match(await text('#field-left'), /unbreathable/i);
  assert.match(await text('#field-left'), /0\s*atm/i);
  // The SDK has no passenger role. An ordinary seat may have no role or report CREW.
  const passenger = { actor: { state: { locomotion: 'SEATED', crew_role: null } } };
  await packet(passenger, 'pilot');
  assert.equal(await page.locator('#away .reading').count(), 0, 'Missing values must clear old readings');
  assert.equal(await visible('.contract-info'), false);
  assert.equal(await visible('#station-info'), true);
  assert.doesNotMatch(await text('#station-info'), /26\s*ms/i);
  passenger.actor.state.crew_role = 'CREW';
  await packet(passenger, 'pilot');
  const gunner = preview('gunner');
  await packet({ ...gunner, vehicle: cockpit.vehicle }, 'gunner');
  assert.equal(await visible('#modal'), false, 'Discard an open station panel on changing seats');
  assert.match(await text('#field-right'), /dorsal turret/i);
  assert.equal(await page.locator('.mounts > div').count(), gunner.weapons.weapons.length);
  for (const signal of [{ crew_role: 'GUNNER' }, { operator_mode: 'TURRET' }]) {
    await packet({ actor: { state: signal }, vehicle: cockpit.vehicle }, 'gunner');
  }
  await packet({ turret: {} }, 'gunner');
  assert.equal(await visible('.mounts'), false);
  await packet(cockpit, 'ship');
  await tap('#left [data-menu]');
  await tap('#left [data-page=QCK]');
  const quick = '#left [data-quick=countermeasures]';
  const point = await center(quick);
  await touch('down', point);
  await touch('cancel', point);
  await touch('up', point);
  await touch('down', point);
  await notify('touch_protection', true);
  assert.ok(await visible('#link .touch-guard'));
  await notify('touch_protection', false);
  assert.ok(!(await visible('#link .touch-guard')));
  await notify('touch_protection', true);
  await touch('up', point);
  await touch('down', point);
  await packet(pilot, 'pilot');
  await packet(cockpit, 'ship');
  await touch('up', point);
  await touch('down', point);
  await packet(cockpit, 'ship', 2);
  await touch('up', point);
  assert.deepEqual(await sent('trigger'), [], 'Interrupted contacts cannot become a tap');
  await nativeTap(quick);
  assert.deepEqual(await sent('trigger'), [
    { cmd: 'trigger', name: 'countermeasures', keyboard: true, session: 2 },
  ]);

  await nativeTap('#setup');
  await nativeTap('#modal [data-open=displays]');
  assert.equal((await sent('displays')).length, 1);
  const edge = '[data-pin=monitor-1]';
  const start = await center(edge);
  await touch('down', start);
  await touch('move', { ...start, y: start.y - 64 / viewport.height });
  await touch('up', { ...start, y: start.y - 64 / viewport.height });
  assert.ok(await page.locator('.monitors').evaluate((el) => el.scrollTop > 0));
  assert.deepEqual(await sent('pin_display'), [], 'Dragging the display list must not pin a monitor');
  await nativeTap(edge);
  assert.deepEqual(await sent('pin_display'), [{ cmd: 'pin_display', id: 'monitor-1' }]);
  displays.pinned = 'monitor-1';
  await notify('displays', displays);
  assert.equal(await page.locator(edge).getAttribute('aria-pressed'), 'true');
  await notify('cursor_status', 'Windows arrow still visible after refresh');
  assert.match(await page.locator('#cursor-status').innerText(), /visible after refresh/i);
  // A legacy display profile must not opt into a system-wide change.
  const hideArrow = page.locator('[data-hide-arrow]');
  const showPointer = page.locator('[data-release-cursor]');
  assert.equal(await hideArrow.getAttribute('aria-pressed'), 'false');
  assert.ok(await showPointer.isDisabled());
  assert.match(await text('#arrow-scope'), /system-wide.*temporarily/i);
  assert.match(await text('#arrow-release'), /Esc.*F1.*switch apps/i);
  assert.ok(
    await page
      .locator('.dialog.displays')
      .evaluate((el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth),
    'Both display columns should fit the Edge alongside a scrolling monitor list',
  );
  await nativeTap('[data-release-cursor]');
  assert.deepEqual(await sent('release_cursor'), []);
  assert.deepEqual(await sent('display_hide_arrow'), []);
  await nativeTap('[data-hide-arrow]');
  assert.deepEqual(await sent('display_hide_arrow'), [{ cmd: 'display_hide_arrow', enabled: true }]);
  displays.hideArrow = true;
  await notify('displays', displays);
  assert.equal(await hideArrow.getAttribute('aria-pressed'), 'true');
  assert.ok(await showPointer.isEnabled());
  await nativeTap('[data-release-cursor]');
  assert.deepEqual(await sent('release_cursor'), [{ cmd: 'release_cursor' }]);
  assert.equal((await sent('display_hide_arrow')).length, 1, 'Manual release preserves the opt-in');
  await nativeTap('[data-cursor]');
  assert.deepEqual(await sent('display_cursor'), [{ cmd: 'display_cursor', enabled: false }]);
  displays.cursor = false;
  await notify('displays', displays);
  assert.equal(await page.locator('[data-cursor]').getAttribute('aria-pressed'), 'false');
  assert.ok(await hideArrow.isDisabled());
  await nativeTap('[data-hide-arrow]');
  assert.equal((await sent('display_hide_arrow')).length, 1, 'Recovery off prevents guard changes');
  await nativeTap('[data-cursor]');
  assert.deepEqual((await sent('display_cursor')).at(-1), { cmd: 'display_cursor', enabled: true });
  displays.cursor = true;
  await notify('displays', displays);
  assert.equal(await hideArrow.getAttribute('aria-pressed'), 'true');
  await nativeTap('[data-hide-arrow]');
  assert.deepEqual((await sent('display_hide_arrow')).at(-1), { cmd: 'display_hide_arrow', enabled: false });
  displays.hideArrow = false;
  await notify('displays', displays);
  assert.ok(await showPointer.isDisabled());
  await nativeTap('[data-guard]');
  assert.deepEqual(await sent('display_mouse'), [{ cmd: 'display_mouse', enabled: true }]);
  displays.mouse = true;
  await notify('displays', displays);
  assert.equal(await page.locator('[data-guard]').getAttribute('aria-pressed'), 'true');
  await close();
  assert.deepEqual(await sent('guard_mouse'), [], 'Touch should not move the mouse');
  await page.mouse.move(900, 330);
  assert.ok((await sent('guard_mouse')).length > 0, 'Guard the pinned screen during flight');
  await tap('#setup');
  await tap('#modal [data-open=displays]');
  await nativeTap('[data-pin=""]');
  assert.deepEqual((await sent('pin_display')).at(-1), { cmd: 'pin_display', id: '' });
  displays.pinned = '';
  await notify('displays', displays);
  assert.ok(await page.locator('[data-pin=""]').isDisabled());
  await close();

  await tap('#setup');
  await page.locator(quick).evaluate((button) => button.focus());
  assert.equal(await page.locator('#deck > section :focus').count(), 0, 'Background controls must be inert');
  await page.locator(quick).evaluate((button) => button.click());
  assert.equal((await sent('trigger')).length, 1, 'Ignore a delayed click while settings are open');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('#modal :focus').count(), 1);
  await close();
  await tap(quick);
  assert.equal((await sent('trigger')).length, 2, 'Closing a dialog must restore the MFD');
  await packet({ ...cockpit, game: { state: 'IN_GAME', menu_open: true } }, 'ship', 2);
  await nativeTap(quick);
  assert.equal((await sent('trigger')).length, 2, 'Paused session must block QCK');
  for (const state of ['FRONT_END', 'LOADING']) {
    await packet({ ...cockpit, game: { state } }, 'standby', 2);
    if ((await visible(quick)) && (await page.locator(quick).isEnabled())) await nativeTap(quick);
    assert.equal((await sent('trigger')).length, 2, state + ' must block stale cockpit actions');
  }
  await packet({ vehicle: { state: { flight: { instruments: { heading: 0 } } } } }, 'ship', 2);
  assert.doesNotMatch(await text('#readouts'), /velocity/i);
  assert.match(await text('#readouts'), /000/);
  await notify('packet', { status: 'disconnected' });
  assert.equal(await page.locator('#deck').getAttribute('data-station'), 'standby');
  assert.deepEqual(errors, []);
  console.log('Station routing, display enforcement, native touch, and input isolation passed.');
} finally {
  await browser?.close();
  server.close();
}
