import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { themes } from '../web/data.js';
import { presets } from '../web/themes.js';
import { serve } from './preview.mjs';

const { server, url } = await serve();
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-swiftshader', '--enable-webgl'],
});
try {
  await mkdir('screenshots', { recursive: true });
  const page = await browser.newPage({ viewport: { width: 2560, height: 720 }, hasTouch: true });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.sent = [];
    window.ipc = { postMessage: (m) => window.sent.push(JSON.parse(m)) };
  });
  // The schematic works even on a fresh install with no private assets.
  await page.route('**/models.json', (route) => route.fulfill({ json: [] }));
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  const tap = (selector) => page.locator(selector).tap();
  const choose = (key, value) => tap(`#showcase [data-${key}="${value}"]`);
  const bench = page.locator('#showcase');
  const quality = async (value) => {
    await choose('resolution', value);
    assert.equal(await bench.getAttribute('data-quality'), value);
    const optics = await bench.locator('.exam-glass').evaluate((el) => el.style.getPropertyValue('--optics'));
    assert.equal(
      optics.startsWith('url('),
      value !== 'eco' && (await bench.getAttribute('data-effects')) !== 'reduced',
    );
  };
  const shot = (name) =>
    page.screenshot({ path: 'screenshots/showcase-' + name + '.png', animations: 'disabled' });
  const active = () =>
    page.evaluate(() => ({
      theme: document.querySelector('#deck').dataset.theme,
      state: localStorage.getItem('odyssey'),
      left: document.querySelector('#left').innerHTML,
      right: document.querySelector('#right').innerHTML,
      sends: window.sent.filter((m) => ['trigger', 'save_keys', 'save_settings', 'enable'].includes(m.cmd)),
    }));
  async function fits(label) {
    const overflow = await bench.evaluate((el) =>
      [
        el,
        ...el.querySelectorAll(
          'button,.exam-bank,.exam-schematic,.exam-top,.exam-centre,.exam-panel,.body,.tabs',
        ),
      ]
        .filter((e) => {
          if (!e.clientWidth || !e.clientHeight) return false;
          const r = e.getBoundingClientRect();
          // The shared MFD casing extends outwards. Validate its entire rim
          // against the viewport while checking the interior controls below.
          const rim = e.matches('.mfd')
            ? Math.max(0, -parseFloat(getComputedStyle(e, '::before').top) || 0)
            : 0;
          const margin = (rim * r.width) / e.offsetWidth;
          return (
            r.top < margin - 0.5 ||
            r.left < margin - 0.5 ||
            r.right > innerWidth - margin + 0.5 ||
            r.bottom > innerHeight - margin + 0.5 ||
            e.scrollWidth > e.clientWidth + rim + 2 ||
            e.scrollHeight > e.clientHeight + rim + 2
          );
        })
        .map((e) => [
          e.className,
          e.innerText.slice(0, 44),
          e.scrollWidth - e.clientWidth,
          e.scrollHeight - e.clientHeight,
        ]),
    );
    assert.deepEqual(overflow, [], label + ' overflow: ' + JSON.stringify(overflow));
  }
  await tap('#setup');
  await tap('[data-open="showcase"]');
  const before = await active();
  assert.equal(await bench.locator('[data-maker]').count(), themes.length + 1);
  assert.equal(await bench.locator('.meter').count(), 3);
  assert.equal(await bench.locator('.exam-ship').count(), 1);
  await page.evaluate(() => document.fonts.ready);
  for (const id of ['mono', ...themes]) {
    await choose('maker', id);
    assert.equal(await bench.getAttribute('data-theme'), id);
    assert.equal(await bench.getAttribute('data-family'), presets[id].family);
    assert.equal(
      await bench.evaluate((el) => getComputedStyle(el).getPropertyValue('--primary').trim().toLowerCase()),
      presets[id].primary.toLowerCase(),
    );
    if (id === 'orig' || id === 'drak' || process.argv.includes('--all')) await shot(id);
    await fits(id);
  }
  // A pip is one lamp. A four-band mask previously made each step look like four.
  for (const state of ['.charged', ':not(.charged)']) {
    const button = bench.locator('.pip' + state).first();
    assert.equal(await button.getAttribute('aria-pressed'), String(state === '.charged'));
    const lamp = await button.evaluate((el) => {
      const s = getComputedStyle(el, '::after');
      return [s.maskImage, s.backgroundImage, s.height];
    });
    assert.equal(lamp[0], 'none');
    assert.doesNotMatch(lamp[1], /repeating-/);
    assert.ok(parseFloat(lamp[2]) > 0);
  }
  await choose('maker', 'aegs');
  for (const q of ['eco', 'high', 'standard']) {
    await quality(q);
    for (const [index, label] of ['Nominal', 'Caution', 'Critical', 'Offline'].entries()) {
      await choose('test', index);
      assert.equal((await bench.locator('.exam-scale').textContent()).trim(), label);
      assert.equal(await bench.locator('[data-power="2"]').getAttribute('aria-pressed'), String(index !== 3));
      await fits(q + ' ' + label);
      if (q === 'high' && index === 2) await shot('alert');
    }
  }
  await choose('pip', '2,1');
  assert.equal(await bench.getAttribute('data-fixture'), '0');
  await choose('sheet', 'Configuration');
  const switchEl = bench.locator('[data-sim-switch="gear"]');
  const initial = await switchEl.getAttribute('aria-checked');
  await switchEl.tap();
  assert.notEqual(await switchEl.getAttribute('aria-checked'), initial);
  await choose('tab', 'HUD');
  await fits('HUD switches');
  await shot('controls');
  await choose('lamp', 'shld');
  assert.equal(await bench.locator('[data-sheet].selected').textContent(), 'Diagnostics');
  await fits('Diagnostics');
  await page.setViewportSize({ width: 1366, height: 768 });
  await choose('maker', 'mrai');
  await fits('scaled Mirai');
  await tap('#showcase [data-return]');
  await page.locator('[data-open="showcase"]').waitFor();
  assert.equal(await bench.count(), 0);
  assert.deepEqual(await active(), before, 'Preview altered cockpit or sent commands');
  assert.deepEqual(errors, []);
  console.log(
    'PASS: isolated showcase, 20 styles, four shield states, three quality modes, real Power and Configuration controls, diagnostics and scaled layout.',
  );
} finally {
  await browser.close();
  server.close();
}
