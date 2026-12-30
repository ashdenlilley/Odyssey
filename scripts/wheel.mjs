// Mouse wheel input meant for the game must not move a display nobody is using.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from '../web/stations.js';
import { serve } from './preview.mjs';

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
  await page.addInitScript(() => {
    window.sent = [];
    window.presses = [];
    window.ipc = { postMessage: (msg) => window.sent.push(JSON.parse(msg)) };
    // A wheel press left to the browser can start auto-scroll on Windows.
    addEventListener('mousedown', (e) => e.button === 1 && window.presses.push(e), true);
    // The cockpit saves this pose with the ship's layout.
    document.addEventListener('pose-change', (e) => (window.zoom = e.detail.zoom));
  });
  await page.goto(url);
  const notify = (event, data) => page.evaluate(([e, d]) => window.odyssey(e, d), [event, data]);
  await notify('init', { windows: true, autoConnect: true });
  const frame = preview('ship');
  frame.game = { state: 'IN_GAME', menu_open: false };
  await notify('packet', { status: 'connected', session: 8, frame, actions: [], canSend: true });

  const centre = async (selector) => {
    const { x, y, width, height } = await page.locator(selector).boundingBox();
    return [x + width / 2, y + height / 2];
  };
  const list = await centre('#right .scroll'),
    model = await centre('#gl'),
    left = await centre('#left .body');
  const roll = async () => {
    for (const [point, delta] of [
      [list, 240],
      [model, -240],
    ]) {
      await page.mouse.move(...point);
      await page.mouse.wheel(0, delta);
    }
    await page.waitForTimeout(300);
  };
  const drag = async (button) => {
    await page.mouse.move(...left);
    await page.mouse.down({ button });
    await page.mouse.move(left[0] - 320, left[1], { steps: 4 });
    await page.mouse.up({ button });
  };
  const state = () =>
    page.evaluate(() => ({
      screens: [...document.querySelectorAll('.mfd .body')].map((el) => el.dataset.screen),
      scroll: document.querySelector('#right .scroll').scrollTop,
      zoom: window.zoom ?? null,
    }));
  const ignored = async (when) => {
    const before = await state();
    await roll();
    await drag('middle');
    // The same press with another button already held. The drag ends over a
    // disabled control, which gets no mousedown, so go back to its start.
    await page.mouse.move(...left);
    await page.mouse.down({ button: 'right' });
    await page.mouse.down({ button: 'middle' });
    await page.mouse.up({ button: 'middle' });
    await page.mouse.up({ button: 'right' });
    assert.deepEqual(await state(), before, 'The wheel moved a display ' + when);
    const cancelled = await page.evaluate(() => window.presses.splice(0).map((e) => e.defaultPrevented));
    assert.deepEqual(cancelled, [true], 'A wheel press was not cancelled ' + when);
  };
  // Start at the top of the list so that every accepted roll shows.
  const accepted = async (when) => {
    await page.locator('#right .scroll').evaluate((el) => (el.scrollTop = 0));
    const { zoom } = await state();
    await page.mouse.click(...model);
    await roll();
    const after = await state();
    assert.ok(after.scroll > 0, 'The wheel did not scroll a list ' + when);
    assert.ok(after.zoom > (zoom ?? 0), 'The wheel did not zoom the model ' + when);
  };

  await ignored('before anyone clicked Odyssey');
  await accepted('after a left click');
  // A tap leaves the Windows pointer on the Edge. Keep clear of the last click,
  // which would make this a double-tap and reset the pose.
  await page.touchscreen.tap(model[0] + 120, model[1]);
  await ignored('after a touch');
  await accepted('after another click');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await ignored('with another window in front');
  await accepted('after returning to Odyssey');
  await notify('edge', { enabled: true, ready: true, signal: true, testing: false, bus: '1-2' });
  for (const type of ['down', 'up'])
    await notify('native_touch', { id: 5, type, x: (model[0] - 120) / 2560, y: model[1] / 720 });
  await ignored('after an Edge Direct contact');

  // Dragging with the left button remains the mouse equivalent of a swipe.
  const [first] = (await state()).screens;
  await drag('left');
  assert.notEqual((await state()).screens[0], first, 'A left drag no longer changes the page');
  assert.equal(await page.evaluate(() => window.sent.filter((m) => m.cmd === 'trigger').length), 0);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: mouse wheel ignored in flight, after touch and Edge Direct, accepted after a left click.',
  );
} finally {
  await browser?.close();
  server.close();
}
