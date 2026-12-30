// Full UI timing alongside simulated 20 Hz packets. The hardware target is
// 60 Hz. This records browser callbacks, not physical display scanout.
import { chromium } from 'playwright-core';
import { serve } from './preview.mjs';
import defaults from '../web/keys.json' with { type: 'json' };
import { preview } from '../web/stations.js';
import assert from 'node:assert/strict';
const { server, url } = await serve();
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-webgl', '--enable-unsafe-swiftshader'],
  });
  const p = await browser.newPage({ viewport: { width: 2560, height: 720 }, hasTouch: true });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => {
    window.ipc = { postMessage() {} };
    const levels = { min: 0, max: 6, current: 4 };
    localStorage.setItem(
      'odyssey',
      JSON.stringify({
        cockpit: {
          allocations: {
            class_orig_600i: { weapons: levels, engines: levels, shields: levels },
          },
        },
      }),
    );
  });
  await p.goto(url);
  await p.waitForSelector('#left .body');
  const frame = preview('ship');
  frame.header = { sequence: 1 };
  frame.game = { state: 'IN_GAME' };
  delete frame.pips;
  await p.evaluate(
    ({ frame, bindings }) => {
      window.frame = frame;
      const keyConfig = { enabled: true, bindings, keys: Object.keys(bindings).filter((id) => bindings[id]) };
      window.odyssey('init', { frame, keyConfig, windows: true, demo: false, connected: true, session: 22 });
    },
    { frame, bindings: defaults },
  );
  assert.equal(await p.locator('#left .pip-lamps .lit').count(), 12);
  await p.waitForFunction(
    () =>
      document.querySelector('#gl').dataset.loaded ||
      document.querySelector('#model-message').textContent.includes('folder'),
  );
  for (const mode of ['combat', 'transit', 'landing']) {
    const stats = await p.evaluate(async (mode) => {
      const f = window.frame,
        v = f.vehicle.state,
        i = v.flight.instruments;
      const render = () => {
        const k = ++f.header.sequence;
        i.heading = (k * 1.75) % 360;
        i.speed = mode === 'transit' ? 40200550 : 130 + k / 100;
        v.master_mode = { mode: mode === 'transit' ? 'NAVIGATION' : 'SCM', spooled: true };
        v.quantum_travel =
          mode === 'transit'
            ? {
                state: 'TRAVELING',
                destination: { display_name: 'New Babbage' },
                eta_seconds: 360 - k / 20,
                remaining_distance_m: (360 - k / 20) * i.speed,
              }
            : { state: 'IDLE' };
        const fight = mode === 'combat';
        f.force_feedback = { gunfire: fight ? 0.75 : 0, stick_shaker: fight ? 0.3 : 0 };
        i.boost.engaged = fight;
        i.boost.output = fight ? 0.88 : 0;
        v.shields.faces[0] = 0.7 + 0.2 * Math.sin(k / 3);
        if (mode === 'landing') {
          v.flight.state.gear = 'DEPLOYED';
          i.radar_altitude = 225 - k * 0.2;
          i.vertical_speed_indicator = -4;
        }
        window.odyssey('packet', { frame: structuredClone(f), session: 22, status: 'connected' });
      };
      render();
      const timer = setInterval(render, 50);
      await new Promise((r) => setTimeout(r, 850));
      const times = [];
      await new Promise((finish) => {
        const step = () => {
          const t = performance.now();
          times.push(t);
          if (t - times[0] < 3000) requestAnimationFrame(step);
          else finish();
        };
        requestAnimationFrame(step);
      });
      clearInterval(timer);
      const d = times
        .slice(1)
        .map((x, j) => x - times[j])
        .sort((a, b) => a - b);
      return {
        fps: +((d.length * 1000) / (times.at(-1) - times[0])).toFixed(1),
        p95: +d[Math.floor(0.95 * d.length)].toFixed(1),
        over25: d.filter((v) => v > 25).length,
        arrival: document.querySelector('#deck').dataset.quantum,
        land: document.querySelector('#deck').dataset.landing,
      };
    }, mode);
    console.log(mode, stats);
    assert.equal(stats.arrival, String(mode === 'transit'));
    assert.equal(stats.land, String(mode === 'landing'));
    assert.ok(stats.fps >= 55 && stats.p95 < 25);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.close();
}
