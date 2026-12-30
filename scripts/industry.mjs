// End-to-end display and simulated Edge Direct contacts. No game or network access.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { serve } from './preview.mjs';
import { preview } from '../web/stations.js';
import defaults from '../web/keys.json' with { type: 'json' };
import { editNumber } from '../web/industry-keyboard.js';
import { mkdir } from 'node:fs/promises';

assert.equal(editNumber('100', 'quality', '1', false), '100');
assert.equal(editNumber('9', 'editQuality', '.', false), '9');
assert.equal(editNumber('1.23', 'quantity', '.', false), '1.23');
assert.equal(editNumber('1.23', 'quantity', '⌫', false), '1.2');
assert.equal(editNumber('2', 'quantity', '.', true), '0.');
const { server, url } = await serve();
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--enable-webgl'],
  });
  const p = await browser.newPage({ viewport: { width: 2560, height: 720 }, hasTouch: true });
  const errors = [];
  p.setDefaultTimeout(4000);
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e);
  });
  p.on('request', (r) => {
    if (!r.url().startsWith(url)) errors.push('Unexpected request ' + r.url());
  });
  await p.addInitScript(() => {
    window.sent = [];
    window.ipc = { postMessage: (msg) => window.sent.push(JSON.parse(msg)) };
  });
  await p.route('**/models.json', (r) => r.fulfill({ json: [] }));
  await p.goto(url);
  await p.waitForSelector('#left .body');
  await mkdir('screenshots', { recursive: true });
  const emit = (event, data) => p.evaluate(([e, d]) => window.odyssey(e, d), [event, data]);
  const frame = preview('ship');
  frame.game = { state: 'IN_GAME' };
  const packets = (f, session = 3) =>
    emit('packet', { status: 'connected', frame: f, session, enabled: true });
  const text = (sel) => p.locator(sel).innerText();
  const sel = (name, value) => `[data-ind="${name}"]${value == null ? '' : '[data-value="' + value + '"]'}`;
  const tap = (name, value, scope = '#industry') =>
    p
      .locator(scope + ' ' + sel(name, value))
      .first()
      .tap();
  const native = async (selector) =>
    p
      .locator(selector)
      .first()
      .evaluate((el) => {
        const box = el.getBoundingClientRect(),
          x = box.x + box.width / 2,
          y = box.y + box.height / 2;
        if (!el.contains(document.elementFromPoint(x, y))) throw Error('Obscured ' + el.outerHTML);
        for (const type of ['down', 'up'])
          window.odyssey('native_touch', { type, id: 7, x: x / innerWidth, y: y / innerHeight });
      });
  async function number(field, digits) {
    await native(sel('field', field));
    for (const c of digits) await native(sel('digit', field + '/' + c));
  }
  const keyConfig = { bindings: defaults, keys: Object.keys(defaults), defaults, enabled: true };
  await emit('init', {
    keyConfig,
    windows: true,
    frame,
    demo: false,
    connected: true,
    enabled: true,
    session: 3,
  });
  await emit('edge', { enabled: true, ready: true, signal: true });
  await packets(frame);
  await p.tap('#left [data-menu]');
  await p.tap('#left [data-page="Flight"]');
  const layout = () =>
    p.evaluate(() => ['left', 'right'].map((id) => document.getElementById(id).dataset.page));
  const initial = await layout();
  // A cancelled contact reports the current pose without altering it.
  const pose = (drag) =>
    p.locator('#gl').evaluate((canvas, drag) => {
      let saved;
      document.addEventListener('pose-change', (e) => (saved = e.detail), { once: true });
      const event = (type, x) =>
        canvas.dispatchEvent(new PointerEvent('pointer' + type, { pointerId: 31, clientX: x }));
      event('down', 1150);
      if (drag) event('move', 1270);
      event('cancel', 1270);
      return saved;
    }, drag);
  const before = await pose(false);
  const rotated = await pose(true);
  assert.notEqual(rotated.yaw, before.yaw);
  await native('#ind');
  assert.ok(await p.isVisible('#industry'));
  assert.equal(await p.locator('#industry input,#industry select').count(), 0);
  assert.ok(await p.locator('#core').evaluate((el) => el.inert));
  assert.match(await text('#ind-head'), /UNAVAILABLE/i);
  // Before the first network response, the bundled index supports all live forms.
  const timings = await p.evaluate(() => {
    const times = [];
    for (let i = 0; i < 6; i++) {
      for (const value of ['Q', 'U', 'A', 'clear']) {
        const start = performance.now();
        document.querySelector('[data-ind="letter"][data-value="' + value + '"]').click();
        const result = document.querySelector('.ind-results').innerText;
        if (value === 'A' && !/Quantainium/i.test(result)) throw Error(result);
        times.push(performance.now() - start);
      }
    }
    return times.sort((a, b) => a - b);
  });
  console.log('Cached search p95 including layout', timings.at(-2).toFixed(1), 'ms');
  assert.ok(timings.at(-2) < 100);
  for (const c of 'QUA') await native(sel('letter', c));
  assert.match(await text('.ind-results'), /quantainium \(raw\)/i);
  await tap('letter', 'clear');
  await tap('symbols');
  for (const c of '3585') await native(sel('letter', c));
  assert.match(await text('.ind-results'), /gold/i);
  await native(sel('star', 33));
  await tap('filter', '★');
  await tap('letter', 'clear');
  assert.equal(await p.locator('.ind-results [data-ind=select]').count(), 1);
  await native('.ind-results ' + sel('select', 33));
  const t = Math.floor(Date.now() / 1000);
  const price = { id_commodity: 33, date_modified: t - 172800, container_sizes: '1,2,4' };
  const data = {
    state: 'CURRENT',
    updated: t,
    downloads: { prices: t },
    terminals: [
      { id: 1, name: 'Port A', star_system_name: 'Stanton', planet_name: 'microTech' },
      { id: 2, name: 'Port B', star_system_name: 'Stanton' },
      { id: 3, name: 'Port C', star_system_name: 'Pyro' },
    ],
    prices: [
      { ...price, id_terminal: 1, price_buy: 10000, scu_buy: 11, quality: 20 },
      { ...price, id_terminal: 2, price_sell: 29000, scu_sell: 8 },
      { ...price, id_terminal: 3, price_sell: 11000, scu_sell: 4 },
    ],
    rawPrices: [{ ...price, id_commodity: 34, id_terminal: 2, price_sell: 1000 }],
    marketplace: [
      {
        id_item: 5907,
        unit: 'scu',
        currency: 'UEC',
        operation: 'sell',
        quality_tier: 6,
        listings_count: 0,
        price_avg: 23000000,
        date_modified: t,
      },
    ],
  };
  await emit('industry', data);
  await p.waitForFunction(() => window.sent.some((m) => m.cmd === 'industry_listings' && m.item === 5907));
  const listings = Array.from({ length: 6 }, (_, i) => ({
    id: i + 1,
    id_item: 5907,
    quality: 916,
    operation: i < 3 ? 'buy' : 'sell',
    type: 'item',
    currency: 'UEC',
    unit: 'scu',
    price: i < 3 ? 18000000 : 24000000,
    in_stock: 2,
    is_sold_out: 0,
    date_added: t - 3600,
    date_expiration: t + 3600,
    user_username: '<b>user' + i + '</b>',
  }));
  await emit('industry_listings', { item: 5907, listings, updated: t });
  await number('quality', '916');
  await number('quantity', '2.0');
  const right = () => text('#ind-right');
  assert.match(await right(), /58,000/);
  assert.match(await right(), /36M/);
  assert.match(await right(), /48M/);
  assert.match(await right(), /2D AGO/i);
  await tap('pane', 'Offer');
  await number('offer', '40000000');
  assert.match(await right(), /\+11.1%/);
  assert.match(await right(), /-16.7%/);
  await tap('pane', 'Listings');
  assert.match(await right(), /23,000,000/);
  assert.match(await right(), /<b>user0/i);
  assert.equal(await p.locator('#ind-right b').count(), 0);
  await tap('pane', 'Overview');
  await tap('select', 34, '#ind-centre');
  assert.match(await right(), /2,000/);
  assert.doesNotMatch(await right(), /36M/);
  await tap('select', 33, '#ind-centre');
  await tap('systems');
  await tap('system', 'Pyro');
  assert.match(await right(), /Port C/i);
  await tap('systems');
  await tap('system', 'current');
  assert.match(await right(), /Port B/i);
  await tap('add');
  await number('quality', '890');
  await tap('add');
  await tap('tab', 'Cargo');
  await number('capacity', '32');
  await number('editQuantity', '3.5');
  await tap('saveLot');
  assert.match(await text('#ind-strip'), /5.5 \/ 32 SCU/i);
  assert.match(await text('#ind-left'), /Q916/);
  assert.match(await text('#ind-left'), /Q890/);
  await tap('sold');
  assert.match(await text('#ind-strip'), /2 \/ 32 SCU/i);
  await tap('sold');
  await tap('remove');
  await tap('remove');
  assert.equal(await p.locator('[data-ind=lot]').count(), 1);
  await tap('inspectCraft');
  assert.match(await text('#ind-centre'), /blueprints/i);
  await tap('mine-tab', 'Scan');
  await tap('tab', 'Cargo');
  await tap('inspect');
  assert.match(await text(sel('field', 'quality') + ' b'), /^916$/);
  assert.match(await text(sel('field', 'quantity') + ' b'), /^2$/);
  await tap('tab', 'Routes');
  await number('budget', '40000');
  assert.match(await right(), /Gold · 4 SCU/i);
  assert.match(await right(), /76,000/);
  await number('costs', '100');
  assert.match(await right(), /Gold · 3 SCU/i);
  await tap('sort', 'roi');
  await tap('inspect');
  assert.match(await text(sel('field', 'quality') + ' b'), /^20$/);
  assert.match(await text(sel('field', 'quantity') + ' b'), /^3$/);
  await tap('tab', 'Mining');
  await number('mineMass', '1288');
  await number('mineContent', '50');
  await number('mineResistance', '10');
  await number('mineFloor', '250');
  assert.match(await right(), /PRIORITISE/i);
  await tap('mine-tab', 'Loadout');
  await tap('mine-ship', 'MOLE');
  await tap('mine-picker', 'laser/0');
  await tap('mine-part', 'Helix II');
  assert.match(await right(), /Helix II/i);
  await tap('mine-tab', 'Craft');
  assert.match(await text('#ind-centre'), /blueprints/i);
  await tap('mine-tab', 'Refine');
  await number('mineYield', '80');
  assert.match(await right(), /23,200/);
  await tap('mine-transfer', 33);
  assert.match(await text('#ind-centre'), /0.8/);
  await tap('tab', 'Market');
  await tap('refresh');
  await emit('industry', { state: 'OFFLINE', error: 'UEX offline' });
  await p.waitForSelector('#ind-head :text("OFFLINE")');
  assert.match(await right(), /Port B/i);
  await native(sel('exit'));
  assert.deepEqual(await layout(), initial);
  assert.deepEqual(await pose(false), rotated);
  assert.ok(!(await p.isVisible('#industry')));
  await native('#ind');
  Object.assign(frame.vehicle.state.annunciators, { prox: 'MAJOR_FLASHING', misl: 'MAJOR_FLASHING' });
  await packets(frame);
  for (const id of ['threat', 'proximity']) {
    assert.ok(
      await p.locator('#' + id).evaluate((el) => {
        const b = el.getBoundingClientRect();
        return (
          b.x > 910 &&
          b.right < 1730 &&
          !el.hidden &&
          el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
        );
      }),
      id + ' must stay visible',
    );
  }
  await p.screenshot({ path: 'screenshots/industry-alerts.png' });
  await emit('packet', { status: 'disconnected' });
  assert.doesNotMatch(await right(), /Port [BC]/i);
  assert.match(await text('#ind-head'), /Unreported/i);
  const pilot = preview('pilot');
  pilot.actor.vitals.oxygen.current = 2;
  await packets(pilot, 4);
  assert.match(await text('#survival'), /oxygen/i);
  await native(sel('exit'));
  await native('#away-bar [data-industry]');
  await tap('tab', 'Cargo');
  assert.equal(await p.locator('[data-ind=lot]').count(), 1);
  const checks = await p.evaluate(() => window.sent.filter((m) => m.cmd === 'industry_listings').length);
  await tap('refresh');
  await p.waitForFunction((n) => window.sent.filter((m) => m.cmd === 'industry_listings').length > n, checks);
  await emit('industry_listings', { item: 5907, error: 'Offline', updated: 0, listings: [] });
  await p.waitForFunction(() => !document.querySelector('#ind-strip').innerText.includes('48M'));
  await tap('clear');
  await tap('clear');
  assert.equal(await p.locator('[data-ind=lot]').count(), 0);
  assert.equal(await p.evaluate(() => window.sent.filter((m) => m.cmd === 'trigger').length), 0);
  assert.ok(await p.evaluate(() => window.sent.some((m) => m.cmd === 'industry_refresh')));
  assert.ok(
    await p.evaluate(() =>
      window.sent
        .filter((m) => m.cmd === 'industry_listings')
        .every((m) => Object.keys(m).sort().join(',') === 'cmd,item'),
    ),
  );
  assert.deepEqual(errors, []);
  console.log(
    'PASS: Industry touch, cached search, valuation, offers, filters, cargo, routes, mining, reconnect and live alerts',
  );
} finally {
  await browser?.close();
  server.close();
}
