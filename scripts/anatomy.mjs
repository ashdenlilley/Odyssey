import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { anatomy } from '../web/anatomy.js';
import { preview } from '../web/stations.js';
import { serve } from './preview.mjs';

for (const [name, mesh] of Object.entries(anatomy())) {
  const { position, normal } = mesh.attributes;
  assert.ok(position.array.every(Number.isFinite), name + ' vertices');
  assert.ok(normal.array.every(Number.isFinite), name + ' normals');
  assert.ok(
    mesh.index.array.every((i) => i < position.count),
    name + ' indices',
  );
  // The full figure fits the orthographic view at every possible yaw.
  for (let i = 0; i < position.count; i++) {
    assert.ok(Math.hypot(position.getX(i), position.getZ(i)) / 182 < 0.393);
    assert.ok(Math.abs(position.getY(i) / 182 - 0.5) < 0.524);
  }
  mesh.dispose();
}

// A self-contained triangular GLB exercises the optional local pilot without
// requiring the user's ship library. All GLB chunks are four-byte aligned.
function fixture() {
  const vertices = Buffer.from(new Float32Array([-0.25, 0, 0, 0.25, 0, 0, 0, 1, 0]).buffer);
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: vertices.length }],
    bufferViews: [{ buffer: 0, byteLength: vertices.length }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-0.25, 0, 0], max: [0.25, 1, 0] },
    ],
  });
  const chunk = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4, ' '));
  const words = (...values) => Buffer.from(new Uint32Array(values).buffer);
  return Buffer.concat([
    words(0x46546c67, 2, 28 + chunk.length + vertices.length, chunk.length, 0x4e4f534a),
    chunk,
    words(vertices.length, 0x004e4942),
    vertices,
  ]);
}

const { server, url } = await serve();
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--enable-webgl'],
  });
  const page = await browser.newPage({ viewport: { width: 2560, height: 720 }, hasTouch: true });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.addInitScript(() => {
    window.ipc = { postMessage() {} };
    // Retain this canvas only for readPixels in the test. The production
    // renderer discards its back buffer after each frame.
    const context = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, options) {
      if (this.id === 'pilot' && type === 'webgl2') options = { ...options, preserveDrawingBuffer: true };
      return context.call(this, type, options);
    };
  });
  let model;
  await page.route('**/models.json', (route) => route.fulfill({ json: model ? ['pilot'] : [] }));
  await page.route('**/models/pilot.glb', (route) => route.fulfill({ body: model }));
  const frame = preview('pilot');
  const notify = (event, data) =>
    page.evaluate(([event, data]) => window.odyssey(event, data), [event, data]);
  const open = async (file, expected) => {
    model = file;
    await page.goto(url);
    await notify('init', { windows: true, demo: false, frame });
    await page.waitForSelector('#pilot[data-loaded]');
    assert.equal(await page.locator('#pilot').getAttribute('data-loaded'), expected);
  };
  const scan = () =>
    page.locator('#pilot').evaluate(async (canvas) => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const gl = canvas.getContext('webgl2');
      const { width, height } = canvas;
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const blue = [0, 0, 0],
        red = [0, 0, 0];
      let brightness = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i],
          b = pixels[i + 2];
        const third = Math.floor((3 * i) / pixels.length);
        if (r > 100 && r > 1.25 * b) red[third]++;
        if (b > 100 && b > 1.25 * r) blue[third]++;
        brightness += r + b;
      }
      return { blue, red, brightness };
    });
  await open(null, 'anatomy');
  const normal = await scan();
  assert.ok(
    normal.blue.every((n) => n > 500),
    'Full neutral scan',
  );
  await notify('edge', { enabled: true, ready: true, signal: true });
  const touch = (type, x) => notify('native_touch', { type, x, y: 0.5, id: 5 });
  await touch('down', 0.5);
  await touch('move', 0.55);
  await touch('up', 0.55);
  assert.notDeepEqual(await scan(), normal, 'Dragging should rotate the pilot');
  for (let i = 0; i < 2; i++) {
    await touch('down', 0.5);
    await touch('up', 0.5);
  }
  assert.deepEqual(await scan(), normal, 'Double tap should restore the frontal view');
  const health = async (value) => {
    frame.actor.vitals.health = value;
    await notify('packet', { status: 'connected', session: 9, frame });
    return scan();
  };
  for (const current of [0, 20]) {
    const low = await health({ current, max: 200 });
    assert.ok(
      low.red.every((n) => n > 500),
      'Damage covers the whole body',
    );
  }
  assert.deepEqual(await health(null), normal, 'Missing health must clear an earlier injury');
  assert.deepEqual(
    await health({ current: 20, max: 20 }),
    normal,
    'Normalize health by its reported maximum',
  );
  await open(fixture(), 'custom');
  assert.ok((await scan()).brightness > 0);
  await open(Buffer.from('invalid model'), 'anatomy');
  assert.deepEqual(await scan(), normal);
  assert.deepEqual(errors, []);
  console.log('Anatomy bounds, rotation, overall health shading, local GLB, and fallback passed.');
} finally {
  await browser?.close();
  server.close();
}
