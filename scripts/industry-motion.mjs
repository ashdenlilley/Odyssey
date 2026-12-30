// npm run build && node scripts/industry-motion.mjs
// Benchmark the renderer boundary without an SDK connection or UEX traffic.
// Fixed deadlines expose event-loop stalls that a self-paced feed would hide.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { serve } from './preview.mjs';
import { preview } from '../web/stations.js';
import catalogue from '../web/commodities.json' with { type: 'json' };

// Approximate one complete synchronisation at December 2026 feed counts.
// Use synthetic observations. The regular offline catalogue is sufficient
// for player searches and pairing, without recording anyone's listings.
const table = (length, build) => Array.from({ length }, (_, i) => build(i));
const updated = 1798603000;
function quotes(raw) {
  const forms = catalogue.filter((c) => !!c.is_raw === raw);
  return table(raw ? 352 : 2618, (i) => {
    const c = forms[i % forms.length];
    const id_terminal = 1 + Math.floor(i / forms.length);
    const buying = !raw && i % 3 === 0;
    return {
      id: i + 1,
      id_commodity: c.id,
      id_terminal,
      commodity_name: c.name,
      terminal_name: 'Trade centre ' + id_terminal,
      price_buy: buying ? 12000 : 0,
      price_sell: buying ? 0 : 18000,
      scu_buy: buying ? 45 : 0,
      scu_sell: buying ? 0 : 60,
      scu_sell_stock: 35,
      container_sizes: '1,2,4,8,16,24,32',
      date_modified: updated - i,
      quality: 0,
    };
  });
}
const feeds = Object.entries({
  commodities: [...catalogue, { id: 9999, name: 'Hidden resource', is_visible: 0 }],
  terminals: table(828, (i) => ({
    id: i + 1,
    name: 'Trade centre ' + (i + 1),
    code: 'TEST' + i,
    displayname: 'Cargo centre ' + i,
    type: 'commodity',
    star_system_name: 'Stanton',
    planet_name: 'ArcCorp',
    space_station_name: 'Station ' + i,
    id_orbit: (i % 40) + 1,
    id_star_system: 68,
    id_space_station: i + 1,
    id_outpost: 0,
    id_city: 0,
    is_available_live: 1,
    is_visible: 1,
    is_player_owned: 0,
    max_container_size: 32,
  })),
  prices: quotes(false),
  rawPrices: quotes(true),
  marketplace: table(3389, (i) => ({
    id: i + 1,
    id_item: 5000 + Math.floor(i / 16),
    currency: 'UEC',
    unit: 'scu',
    operation: i % 2 ? 'buy' : 'sell',
    quality_tier: Math.floor(i / 2) % 8,
    listings_count: i % 5,
    price_avg: 250000 + i,
    price_avg_week: 240000 + i,
    price_avg_month: 200000 + i,
    date_modified: updated - i,
    game_version: '5.0.0',
  })),
  refineries: table(215, (i) => ({
    id: i + 1,
    id_terminal: i + 1,
    id_commodity: 34,
    terminal_name: 'Refinery ' + i,
    star_system_name: 'Stanton',
    value: i % 5,
    date_modified: updated - i,
  })),
  distances: table(4200, (i) => ({ from: Math.floor(i / 100) + 1, to: (i % 100) + 1, distance: i % 75 })),
}).map(([key, rows]) => JSON.stringify({ [key]: rows, state: 'CURRENT', updated }));

async function measure({ sync, packets }) {
  const result = { dispatch: [], handler: [], raf: [], feed: [], changes: 0 };
  const { frame, feeds } = window.test;
  const v = frame.vehicle.state,
    instruments = v.flight.instruments;
  const now = () => performance.now();
  const initial = now();
  let last;
  function paint() {
    const t = now();
    if (last) result.raf.push(t - last);
    last = t;
    if (t - initial < packets * 50) requestAnimationFrame(paint);
  }
  requestAnimationFrame(paint);
  if (sync) {
    // Simulate host IPC receipt and parse each dataset on the page, just
    // ahead of a scheduled packet. Include parsing in the feed time.
    feeds.forEach((json, i) =>
      setTimeout(
        () => {
          const start = now();
          window.odyssey('industry', JSON.parse(json));
          result.feed.push(now() - start);
        },
        (i + 1) * 250 - 2,
      ),
    );
  }
  await new Promise((done) => {
    for (let i = 1; i <= packets; i++)
      setTimeout(() => {
        const start = now();
        result.dispatch.push(Math.max(0, start - initial - i * 50));
        frame.header.sequence++;
        instruments.speed = 110 + i;
        instruments.heading = (2 * i) % 360;
        v.shields.faces[0] = 0.72 + 0.16 * Math.sin(i / 3);
        window.odyssey('packet', { session: 22, status: 'connected', frame: structuredClone(frame) });
        result.handler.push(now() - start);
        if (parseInt(document.querySelector('#readouts strong')?.textContent, 10) === instruments.speed)
          result.changes++;
        if (i === packets) done();
      }, i * 50);
  });
  return result;
}

const p95 = (samples) => +samples.sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1].toFixed(2);
const { server, url } = await serve();
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-webgl', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 2560, height: 720 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.ipc = { postMessage() {} };
  });
  await page.goto(url);
  await page.waitForSelector('#ind');
  const frame = preview('ship');
  frame.header = { sequence: 1 };
  frame.game = { state: 'IN_GAME' };
  delete frame.pips;
  await page.evaluate(
    ({ frame, feeds }) => {
      window.test = { frame, feeds };
      window.odyssey('init', { frame, session: 22, demo: false, connected: true, windows: true });
    },
    { frame, feeds },
  );
  await page.waitForFunction(
    () =>
      document.querySelector('#gl').dataset.loaded ||
      /folder|matching model/i.test(document.querySelector('#model-message').textContent),
  );
  console.log(
    'Chrome',
    browser.version(),
    '· 2560×720 · 20 Hz ·',
    feeds.reduce((n, s) => n + s.length, 0),
    'synthetic JSON characters per sync',
  );
  const results = [];
  for (const view of ['Cockpit', 'Industry']) {
    if (view === 'Industry') await page.tap('#ind');
    await page.evaluate(measure, { sync: false, packets: 18 }); // warm up
    const runs = [];
    for (const sync of [false, true, true, false]) {
      const run = await page.evaluate(measure, { sync, packets: 40 });
      assert.equal(run.changes, 40, 'Each packet must update the speed readout');
      assert.equal(run.feed.length, sync ? feeds.length : 0);
      runs.push(run);
    }
    for (const sync of [false, true]) {
      const samples = (key) => runs.filter((run) => !!run.feed.length === sync).flatMap((run) => run[key]);
      results.push({
        view,
        sync,
        packets: samples('handler').length,
        dispatchP95: p95(samples('dispatch')),
        handlerP95: p95(samples('handler')),
        animationP95: p95(samples('raf')),
        maxDispatch: +Math.max(...samples('dispatch')).toFixed(2),
        maxFeed: +Math.max(0, ...samples('feed')).toFixed(2),
      });
    }
  }
  console.table(results);
  console.log(
    'Times in ms. Dispatch measures lateness against scheduled packet deadlines. Animation measures rAF intervals.',
  );
  assert.deepEqual(errors, []);
  assert.match(await page.locator('#ind-head').innerText(), /CURRENT|STALE/i);
  for (const view of ['Cockpit', 'Industry']) {
    const [baseline, sync] = results.filter((r) => r.view === view);
    // Flag a half-frame p95 regression or a full missed packet deadline.
    for (const key of ['dispatchP95', 'handlerP95', 'animationP95'])
      assert.ok(
        sync[key] < baseline[key] + 1000 / 120,
        view + ' ' + key + ' regressed by at least half a 60 Hz frame',
      );
    assert.ok(sync.maxDispatch < 50, view + ' missed a 20 Hz packet deadline');
  }
} finally {
  await browser?.close();
  server.close();
}
