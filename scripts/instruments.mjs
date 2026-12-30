import { chromium } from 'playwright-core';
import { serve } from './preview.mjs';
import { sample, identify, themes } from '../web/data.js';
import { compass, fuelPercent } from '../web/instruments.js';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const idris = 'aegs_idris_p_fw_25';
const files = ['aegs_idris_m', idris];
for (const name of [
  'AEGS_Idris_P',
  'AEGS_Idris_P_Collector_Military',
  'Idris-P',
  'Aegis Idris P',
  'AEGS_IdrisP',
  'AEGS_Idris_P_FW_25',
]) {
  assert.equal(identify({ class_name: name }, files), idris, name);
  assert.equal(identify({ name, manufacturer: 'Aegis Dynamics' }, files), idris, name);
}
assert.equal(identify({ class_name: 'AEGS_Idris_M' }, files), 'aegs_idris_m');
assert.equal(identify({ class_name: 'AEGS_Idris_P' }, ['aegs_idris_m']), '');
assert.equal(identify({ class_name: 'AEGS_Idris_P' }, [...files, 'aegs_idris_p']), 'aegs_idris_p');
assert.equal(identify({ class_name: 'AEGS_Idris_Phantom' }, files), '');
assert.equal(compass(-0.1), '359.9');
assert.equal(compass(359.99), '000.0');
assert.equal(fuelPercent(undefined), null);
assert.equal(fuelPercent(0.0002), '<0.1%');
assert.equal(fuelPercent(0.9998), '>99.9%');
const { server, url } = await serve();
let browser;
try {
  await mkdir('screenshots', { recursive: true });
  const ids = await fetch(url + '/models.json').then((r) => r.json());
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-webgl', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 2560, height: 720 }, hasTouch: true });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.ipc = { postMessage() {} };
  });
  await page.goto(url);
  const tap = (s) => page.locator(s).tap();
  const text = (s) => page.locator(s).innerText();
  await tap('#link');
  await page.fill('[name=passphrase]', 'test-only');
  await tap('#connection button');
  await tap('[data-close]');
  const frame = sample(),
    v = frame.vehicle.state,
    i = v.flight.instruments;
  delete frame.pips;
  delete frame.capacity;
  delete frame.signatures;
  Object.assign(v, {
    name: 'Aegis Idris-P',
    class_name: 'AEGS_Idris_P',
    manufacturer: 'Aegis Dynamics',
    quantum_travel: null,
  });
  frame.header = { sequence: 0 };
  const send = async () => {
    frame.header.sequence++;
    await page.evaluate(
      (frame) => window.odyssey('packet', { frame, session: 1, status: 'connected' }),
      frame,
    );
  };
  await send();
  if (ids.includes(idris)) {
    await page.waitForFunction((id) => document.querySelector('#gl').dataset.loaded === id, idris);
    assert.equal(await page.locator('#deck').getAttribute('data-theme'), 'aegs');
    await tap('#ship');
    await page.fill('#filter', 'Idris-P');
    assert.ok(await page.locator('[data-model="' + idris + '"]').isVisible());
    await tap('[data-close]');
  }
  const choose = async (side, name) => {
    await tap('#' + side + ' [data-menu]');
    await tap('#' + side + ' [data-page="' + name + '"]');
  };
  await choose('left', 'Flight');
  await choose('right', 'Quantum Travel');
  for (const [heading, fuel, bearing, percent] of [
    [359.6, 0.724, '359.6', '72.4%'],
    [359.8, 0.721, '359.8', '72.1%'],
    [360, 0, '000.0', '0%'],
    [0.1, null, '000.1', null],
    [72.3, 1, '072.3', '100%'],
    [90.3, 0.91234, '090.3', '91.2%'],
  ]) {
    i.heading = heading;
    i.quantum_fuel = fuel;
    await send();
    assert.equal(await text('#readouts>div:nth-child(2) strong'), bearing + '°');
    assert.ok(await page.locator('.bearing-tape').isVisible());
    assert.ok((await text('#left')).includes(bearing));
    const meter = '#meters [data-meter=quantum]';
    if (percent !== null) {
      assert.equal(await text(meter + ' strong'), percent);
      assert.ok((await text('#left')).includes(percent));
      assert.ok((await text('#right')).includes(percent));
      const width = await page.locator(meter + ' .track i').evaluate((el) => parseFloat(el.style.width));
      assert.ok(Math.abs(width - fuel * 100) < 0.001);
    } else {
      assert.equal(await page.locator(meter).count(), 0);
      assert.doesNotMatch(await text('#right'), /quantum fuel/i);
    }
  }
  await tap('#link');
  await tap('[data-open=signals]');
  assert.match(await text('#signals'), /0\.912340/);
  assert.match(await text('#signals'), /90\.300°/);
  if (ids.includes(idris)) assert.ok((await text('#signals')).includes(idris + '.glb'));
  assert.ok(
    await page.locator('#signals').evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
    'Signals should fit the Edge',
  );
  await page.screenshot({ path: 'screenshots/signals.png' });
  await tap('[data-close]');
  if (ids.includes(idris)) await page.screenshot({ path: 'screenshots/idris-p.png' });
  await tap('#setup');
  await tap('[data-track]');
  i.heading = 18.1;
  i.quantum_fuel = 0.6702;
  v.quantum_travel = { state: 'SPOOLING', spool_ratio: 0.34, calibration_ratio: 0.2 };
  await send();
  assert.ok((await text('#readouts')).includes('018.1°'));
  assert.match(await text('#right'), /67\.0%/);
  assert.match(await text('#right'), /34%/);
  i.quantum_fuel = 0.9999;
  i.hydrogen_fuel = 1;
  v.health = 1;
  v.shields.level = 1;
  await send();
  for (const theme of themes) {
    await page.evaluate((theme) => window.odyssey('init', { theme }), theme);
    const overflow = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#meters,.meter,.meter strong'))
        .filter((x) => x.scrollWidth > x.clientWidth + 1)
        .map((x) => x.innerText),
    );
    assert.deepEqual(overflow, [], theme);
  }
  v.flight.instruments = null;
  await send();
  assert.doesNotMatch(await text('#readouts'), /heading/i);
  assert.ok(await page.locator('.bearing-tape').isHidden());
  assert.doesNotMatch(await text('#right'), /quantum fuel/i);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: same-ship fractional telemetry, north crossing, empty vs missing tank, missing drive, independent tracking, live Signals and Idris-P matching.',
  );
} finally {
  await browser?.close();
  server.close();
}
