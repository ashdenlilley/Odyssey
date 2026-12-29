import { chromium } from 'playwright-core';
import { serve } from './preview.mjs';
import { identify, themes, themeFor, sample } from '../web/data.js';
const { server, url } = await serve();
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-swiftshader', '--enable-webgl'],
});
let page;
const failed = [];
try {
  const ids = (await fetch(url + '/models.json').then((r) => r.json())).filter((id) => id !== 'pilot');
  const palette = new Set();
  if (!ids.length) throw Error('No models found');
  const frame = sample();
  delete frame.pips;
  delete frame.signatures;
  delete frame.capacity;
  for (const [index, id] of ids.entries()) {
    // Limit a software renderer's maximum accumulated memory during a batch.
    if (index % 10 === 0) {
      await page?.close();
      page = await browser.newPage({ viewport: { width: 2560, height: 720 } });
      page.on('pageerror', (e) => console.error(id, e.message));
      await page.addInitScript(() => {
        window.ipc = { postMessage() {} };
      });
      await page.goto(url);
      await page.click('#link');
      await page.fill('input[name=passphrase]', 'test-only');
      await page.click('#connection button');
      await page.click('[data-close]');
    }
    try {
      if (identify({ class_name: id.toUpperCase() }, ids) !== id) throw Error('Class mismatch');
      const code = id.toUpperCase();
      frame.vehicle.state.class_name = code;
      frame.vehicle.state.manufacturer = code.split('_')[0];
      frame.vehicle.state.name = id;
      await page.evaluate(
        (frame) => window.odyssey('packet', { frame, status: 'connected', session: 1 }),
        frame,
      );
      await page.waitForFunction((id) => document.querySelector('#gl').dataset.loaded === id, id, {
        timeout: 18000,
      });
      const prefix = id.split('_')[0];
      const expected = prefix === 'xnaa' ? 'xian' : themes.includes(prefix) ? prefix : 'mono';
      const rendered = await page.locator('#deck').getAttribute('data-theme');
      if (themeFor(id.toUpperCase()) !== expected || rendered !== expected)
        throw Error('Theme mismatch ' + rendered + ' vs ' + expected);
      palette.add(rendered);
      console.log(index + 1, id, rendered);
    } catch (e) {
      failed.push(id);
      console.error(id, e.message);
      await page.keyboard.press('Escape');
    }
  }
  console.log(ids.length, 'models checked across', palette.size, 'palettes. Failures:', failed);
  if (failed.length) process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
