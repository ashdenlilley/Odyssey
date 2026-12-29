import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { sample } from '../web/data.js';
import { serve } from './preview.mjs';

// Exercise both MFDs on the same page. In particular, morphing a previously
// disabled icon must preserve the state of its own switch as columns change.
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
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/models.json', (route) => route.fulfill({ json: [] }));
  await page.addInitScript(() => {
    window.sent = [];
    window.ipc = { postMessage: (message) => window.sent.push(JSON.parse(message)) };
  });
  await page.goto(url);
  const notify = (event, payload) =>
    page.evaluate(([event, data]) => window.odyssey(event, data), [event, payload]);
  const tap = (selector) => page.locator(selector).tap();
  const choose = async (name) => {
    await tap('#right [data-menu]');
    await tap('#right .page-list [data-page="' + name + '"]');
  };
  const lamps = () =>
    page
      .locator('[data-lamp]')
      .evaluateAll((buttons) => Object.fromEntries(buttons.map((b) => [b.dataset.lamp, b.className])));
  const quick = (id) =>
    page.locator('#right [data-quick=' + id + ']').evaluate((b) => b.classList.contains('lit'));
  const triggers = () => page.evaluate(() => window.sent.filter((m) => m.cmd === 'trigger'));
  await notify('init', { windows: true });
  async function layout() {
    const labels = await page.locator('#left .power-columns .column > span').allInnerTexts();
    assert.deepEqual(labels, [
      'WEAPONS',
      'THRUSTERS',
      'SHIELD',
      'QUANTUM',
      'RADAR',
      'LIFE SUPPORT',
      'COOLERS',
    ]);
    assert.ok(
      await page.locator('#left .power-columns').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
  }
  await layout();
  await choose('QCK');
  await tap('#right [data-bank=systems]');
  for (const [id, flag] of [
    ['weapons', 'wpn'],
    ['engines', 'thr'],
    ['shields', 'shld'],
  ]) {
    const column = '#left [data-system=' + id + ']';
    for (const on of [false, true]) {
      await tap(column + ' .subsystem');
      assert.equal(await page.locator(column + ' .pip.charged').count(), Number(on));
      assert.equal(await page.locator(column + ' .subsystem').getAttribute('aria-pressed'), String(on));
      assert.equal((await lamps())[flag], on ? 'NOMINAL' : 'OFF');
      assert.equal(await quick(id), on);
    }
  }
  assert.deepEqual(await triggers(), []);
  await tap('#link');
  await page.fill('input[name=passphrase]', 'test');
  await tap('#connection button');
  await tap('#modal [data-close]');

  const frame = sample();
  delete frame.pips;
  const v = frame.vehicle.state;
  const actions = [{ name: 'v_power_toggle_weapons' }];
  const packet = () => notify('packet', { status: 'connected', frame, session: 7, actions });
  const pair = async (id, on, enabled) => {
    const column = page.locator('#left [data-system=' + id + ']');
    const button = column.locator('.subsystem');
    const breaker = column.locator('.breaker');
    assert.equal(await button.getAttribute('data-action'), id);
    assert.equal(await breaker.getAttribute('data-toggle'), id);
    assert.equal(await button.getAttribute('aria-pressed'), String(on));
    assert.equal(await breaker.getAttribute('aria-checked'), String(on));
    assert.equal(await button.isEnabled(), enabled);
    assert.equal(await breaker.isEnabled(), enabled);
    assert.equal(await column.locator('.on').count(), on ? 2 : 0);
    const alignment = await breaker.locator('i').evaluate((el) => getComputedStyle(el).alignItems);
    assert.equal(alignment, on ? 'start' : 'end', id + ' thumb position');
    return button.evaluate((el) => {
      const css = getComputedStyle(el);
      return [css.color, css.background, css.borderColor];
    });
  };
  const flags = v.annunciators;
  const p = v.power;
  // Supply contradictory ordinary panel states while toggling opposite groups.
  const palette = [];
  for (const on of [true, false]) {
    p.powerplants = p.weapons = p.shield_generators = p.sensors = on;
    p.engines = p.coolers = p.shield_emitters = !on;
    flags.pwr = flags.wpn = flags.shld = flags.radr = on ? 'OFF' : 'NOMINAL';
    flags.thr = flags.cool = on ? 'NOMINAL' : 'OFF';
    await packet();
    await pair('weapons', on, true);
    palette.push(await pair('engines', !on, false));
    await pair('shields', on, false);
    for (const [id, expected] of [
      ['shield_emitters', !on],
      ['gravity_generators', p.gravity_generators],
      ['power', on],
    ]) {
      const source = page.locator('#left [data-source=' + id + ']');
      assert.equal(await source.getAttribute('aria-pressed'), String(expected));
      assert.equal(await source.isDisabled(), true);
    }
    assert.equal(await page.locator('#left [data-system=drive] strong').innerText(), 'IDLE');
    await layout();
    assert.equal(await quick('engines'), !on);
    assert.equal(await quick('weapons'), on);
    assert.equal(await quick('shields'), on);
    const bar = await lamps();
    for (const key of ['pwr', 'wpn', 'shld', 'radr']) assert.equal(bar[key], on ? 'NOMINAL' : 'OFF', key);
    for (const key of ['thr', 'cool']) assert.equal(bar[key], on ? 'OFF' : 'NOMINAL', key);
  }
  assert.notDeepEqual(palette[0], palette[1], 'Disabled icons must still distinguish on from off');
  await notify('enabled', true);
  for (const selector of ['[data-toggle=weapons]', '[data-action=weapons]']) {
    await tap('#left ' + selector);
    await pair('weapons', false, true); // Wait for telemetry instead of guessing input success.
  }
  const expected = { cmd: 'trigger', keyboard: false, name: 'v_power_toggle_weapons', session: 7 };
  assert.deepEqual(await triggers(), [expected, expected]);

  await choose('Diagnostics');
  const diagnostics = () =>
    page
      .locator('#right .stat')
      .filter({ hasText: /weapons/i })
      .innerText();
  assert.match(await diagnostics(), /switch off\s*panel nominal/i);
  for (const alert of ['MAJOR_ON', 'MINOR_ON', 'MAJOR_FLASHING', 'MINOR_FLASHING']) {
    flags.wpn = alert;
    await packet();
    assert.equal((await lamps()).wpn, alert);
    assert.match(await diagnostics(), /switch off\s*panel (major|minor)/i);
  }
  // Missing power leaves the raw annunciator intact, including an explicit OFF.
  flags.wpn = 'OFF';
  delete p.weapons;
  await packet();
  assert.equal(await page.locator('[data-system=weapons]').count(), 0);
  await pair('engines', true, false);
  assert.equal((await lamps()).wpn, 'OFF');
  delete v.power;
  await packet();
  assert.equal(await page.locator('.breaker').count(), 0);
  assert.doesNotMatch(await diagnostics(), /switch/i);
  assert.deepEqual(errors, []);
  console.log('Power switches, read-only icons, QCK indicators, warning lamps, and diagnostics passed.');
} finally {
  await browser?.close();
  server.close();
}
