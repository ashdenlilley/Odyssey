// npm run motion · Chrome with hardware WebGL 2 and a local ODYSSEY_MODELS folder.
// Only the desktop IPC boundary is replaced. No connection to Star Citizen.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { maker, title } from '../web/data.js';
import { preview } from '../web/stations.js';
import { serve } from './preview.mjs';

const ships = ['anvl_arrow', 'orig_600i', 'rsi_polaris'];
const viewport = { width: 2560, height: 720 };

function instrument() {
  window.ipc = { postMessage() {} };
  // The hull and anatomy render into normal/depth targets. Count a changed pose
  // when its indexed geometry is drawn and then projected to the canvas.
  // This measures WebGL submissions, not monitor scanout. No GPU readbacks.
  const proto = WebGL2RenderingContext.prototype;
  const matrices = new WeakSet();
  const states = new WeakMap();
  const { getUniformLocation, uniformMatrix4fv, bindFramebuffer, drawElements } = proto;
  proto.getUniformLocation = function (program, name) {
    const loc = getUniformLocation.call(this, program, name);
    if (loc && name === 'modelViewMatrix') matrices.add(loc);
    return loc;
  };
  proto.bindFramebuffer = function (target, buffer) {
    bindFramebuffer.call(this, target, buffer);
    if (target === this.READ_FRAMEBUFFER) return;
    if (!states.has(this)) states.set(this, {});
    states.get(this).offscreen = !!buffer;
  };
  proto.uniformMatrix4fv = function (loc, transpose, matrix, ...rest) {
    uniformMatrix4fv.call(this, loc, transpose, matrix, ...rest);
    const state = states.get(this);
    if (state?.offscreen && matrices.has(loc)) state.matrix = matrix.join(',');
  };
  proto.drawElements = function (...args) {
    drawElements.apply(this, args);
    const trace = window.trace;
    if (!trace) return;
    trace.calls++;
    if (trace.id !== this.canvas.id) return;
    const state = states.get(this);
    if (!state.offscreen && trace.draws) trace.draws.push(performance.now());
    if (state.offscreen) state.pose = state.matrix;
    else if (state.pose && state.pose !== trace.last) {
      trace.poses.push(performance.now());
      trace.last = state.pose;
    }
  };
}

async function measure(id) {
  const pilot = id === 'pilot';
  const frame = window.packet.frame;
  const canvas = document.getElementById(id);
  const { x, y, width, height } = canvas.getBoundingClientRect();
  const drag = (type, t) =>
    canvas.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 17,
        pointerType: 'touch',
        bubbles: true,
        clientX: x + width * (0.1 + 0.8 * t),
        clientY: y + height / 2,
      }),
    );
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const charges = new Set();
  let tick = 0;
  const feed = setInterval(() => {
    tick++;
    if (pilot) {
      frame.actor.vitals.heart_rate = 80 + Math.round(9 * Math.sin(tick / 6));
      frame.actor.environment.external_temperature = 18 + tick / 10;
    } else {
      const { flight, shields } = frame.vehicle.state;
      flight.instruments.heading = (315 + 3 * tick) % 360;
      flight.instruments.speed = 120 + tick;
      flight.instruments.quantum_fuel = 0.95 - tick * 0.001;
      shields.faces = shields.faces.map((_, i) => 0.66 + 0.31 * Math.sin(tick / 9 + i));
      shields.level = shields.faces.reduce((sum, n) => sum + n, 0) / shields.faces.length;
    }
    window.odyssey('packet', window.packet);
    if (!pilot && window.trace) charges.add(document.getElementById('faces').textContent);
  }, 50);
  // Allow texture upload, shader compilation and interpolation to settle.
  await pause(400);
  const initial = tick;
  const trace = (window.trace = { id, calls: 0, poses: [], raf: [] });
  const start = performance.now();
  if (pilot) drag('pointerdown', 0);
  await new Promise((resolve) => {
    function next() {
      const now = performance.now();
      trace.raf.push(now);
      const t = (now - start) / 3000;
      if (t >= 1) return resolve();
      if (pilot) drag('pointermove', t);
      requestAnimationFrame(next);
    }
    requestAnimationFrame(next);
  });
  clearInterval(feed);
  if (pilot) drag('pointerup', 1);
  window.trace = null;
  // Maintain normal cadence while the latest turn settles. A gap over
  // 200 ms is a tracking reset, so keep sending unchanged packets.
  // The final face recharge sweeps for 460 ms after the last delta.
  for (let i = 0; i < 12; i++) {
    await pause(50);
    window.odyssey('packet', window.packet);
  }
  window.trace = { calls: 0 };
  for (let i = 0; i < 8; i++) {
    await pause(50);
    window.odyssey('packet', window.packet);
  }
  await pause(50);
  const idle = window.trace.calls;
  window.trace = null;
  return { ...trace, packets: tick - initial, charges: charges.size, idle };
}

function metrics(times) {
  assert(times.length > 1, 'Too few WebGL draws or animation callbacks');
  const gaps = times
    .slice(1)
    .map((t, i) => t - times[i])
    .sort((a, b) => a - b);
  const ms = (p) => +gaps[Math.ceil(gaps.length * p) - 1].toFixed(1);
  return {
    frames: times.length,
    fps: +((1000 * gaps.length) / (times.at(-1) - times[0])).toFixed(1),
    medianMs: ms(0.5),
    p95Ms: ms(0.95),
    missed60Hz: gaps.reduce((sum, delta) => sum + Math.max(0, Math.round(delta * 0.06) - 1), 0),
  };
}

const { server, url } = await serve();
let browser;
try {
  const ids = await fetch(url + '/models.json').then((r) => r.json());
  if (ids.includes('aegs_idris_p_fw_25')) ships.push('aegs_idris_p_fw_25');
  for (const ship of ships)
    assert(ids.includes(ship), 'Missing ' + ship + '.glb in ODYSSEY_MODELS or ~/Developer/SCmodels');
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-webgl'] });
  const page = await browser.newPage({ viewport, hasTouch: true, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.addInitScript(instrument);
  await page.goto(url);
  const renderer = await page.evaluate(() => {
    const gl = document.getElementById('gl').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
  });
  console.log('Chrome', browser.version(), '2560×720', renderer);
  assert(
    renderer && !/swiftshader|llvmpipe|software|basic render driver/i.test(renderer),
    'Hardware WebGL 2 required',
  );
  await page.tap('#link');
  await page.fill('input[name=passphrase]', 'test-only');
  await page.tap('#connection button');
  await page.tap('[data-close]');
  const rows = [];
  for (const scene of [...ships, 'pilot']) {
    const pilot = scene === 'pilot';
    const frame = preview(pilot ? 'pilot' : 'ship');
    delete frame.pips;
    delete frame.capacity;
    delete frame.signatures;
    if (!pilot) {
      Object.assign(frame.vehicle.state, {
        name: scene === 'aegs_idris_p_fw_25' ? 'Aegis Idris-P' : title(scene),
        manufacturer: maker(scene),
        class_name: scene === 'aegs_idris_p_fw_25' ? 'AEGS_Idris_P' : scene.toUpperCase(),
      });
      frame.vehicle.state.flight.instruments.heading = 315;
    }
    await page.evaluate((frame) => {
      window.packet = { status: 'connected', session: 1, frame };
      window.odyssey('packet', window.packet);
    }, frame);
    await page.waitForFunction(
      (id) =>
        id === 'pilot'
          ? ['custom', 'anatomy'].includes(document.getElementById('pilot').dataset.loaded)
          : document.getElementById('gl').dataset.loaded === id,
      scene,
    );
    const run = page.evaluate(measure, pilot ? 'pilot' : 'gl');
    if (!pilot) {
      await page.waitForFunction(() => window.trace?.raf?.length >= 25);
      for (const name of ['QCK', 'Configuration']) {
        await page.tap('#right [data-menu]');
        await page.tap('#right [data-page="' + name + '"]');
        await page.waitForSelector('#right [data-screen="' + name + '"]');
      }
      assert(await page.evaluate(() => !!window.trace?.raf), 'MFD taps finished outside measurement');
    }
    const { raf, poses, packets, charges, idle } = await run;
    if (!pilot) assert(charges > packets / 2, scene + ' shield charge did not update');
    rows.push(
      { scene, packets, source: 'rAF', ...metrics(raf), idle },
      { scene, packets, source: 'changed pose', ...metrics(poses), idle },
    );
    assert.equal(idle, 0, scene + ' redrew with unchanged telemetry');
    assert(poses.length > packets, scene + ' motion stalled at telemetry rate');
  }
  // Entire UI, including both panels and the normal live IPC handler.
  // Measure the final projection quad since LAND caches static hull geometry.
  for (const scene of ['orig_600i', 'aegs_idris_p_fw_25'].filter((id) => ids.includes(id))) {
    const frame = preview('ship');
    Object.assign(frame.vehicle.state, {
      name: title(scene),
      class_name: scene.toUpperCase(),
      manufacturer: maker(scene),
    });
    await page.evaluate((frame) => {
      window.packet = { status: 'connected', session: 2, frame };
      window.odyssey('packet', window.packet);
    }, frame);
    await page.waitForFunction((id) => document.querySelector('#gl').dataset.loaded === id, scene);
    await page.tap('#land');
    await page.tap('[data-view-id=dual]');
    const { packets, draws, idle } = await page.evaluate(async () => {
      const sleep = (t) => new Promise((r) => setTimeout(r, t));
      const i = window.packet.frame.vehicle.state.flight.instruments;
      i.vertical_speed_indicator = -3.7;
      i.radar_altitude = 74;
      let count = 0;
      const interval = setInterval(() => {
        count++;
        i.radar_altitude -= 0.185;
        i.heading = (i.heading + 0.1) % 360;
        window.odyssey('packet', structuredClone(window.packet));
      }, 50);
      await sleep(550);
      const start = count;
      const trace = (window.trace = { id: 'gl', draws: [], poses: [], calls: 0 });
      await sleep(3000);
      clearInterval(interval);
      window.trace = null;
      await sleep(350);
      const idle = (window.trace = { id: 'gl', draws: [], poses: [], calls: 0 });
      for (let j = 0; j < 8; j++) {
        window.odyssey('packet', structuredClone(window.packet));
        await sleep(50);
      }
      window.trace = null;
      return { packets: count - start, draws: trace.draws, idle: idle.calls };
    });
    rows.push({ scene, packets, source: 'dual LAND', ...metrics(draws), idle });
    assert(draws.length > packets, scene + ' stalled at telemetry rate');
    assert.equal(idle, 0, scene + ' landing projection redrew at rest');
    await page.tap('#land');
  }
  console.table(rows);
  console.log(
    'Changed poses are WebGL submissions. Missed 60 Hz slots are estimated from intervals. Idle counts GL draws during 8 repeated packets.',
  );
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.close();
}
