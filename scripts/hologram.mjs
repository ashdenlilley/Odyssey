import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { Euler, Vector3 } from 'three';
import { ShipProfile } from '../web/shields.js';
import { faces } from '../web/graphics.js';

// A bulky hull occupies all eight extremes of its local bounds. Independently
// intersect each sightline with both shield rims during simultaneous yaw,
// elevation and bank. Uniform camera zoom leaves these intersections unchanged.
const profile = new ShipProfile();
const corners = Array.from(
  { length: 8 },
  (_, i) => new Vector3(i & 1 ? 0.41 : -0.41, i & 2 ? 0.2 : -0.2, i & 4 ? 0.5 : -0.5),
);
for (const v of corners) profile.add(v);
for (const tilt of [Math.PI / 5, Math.PI / 4, 1.54]) {
  const eye = new Vector3(0, 0, 8.8).applyEuler(new Euler(-tilt, 0, 0));
  for (let n = 0; n < 96; n++) {
    const yaw = (n * Math.PI) / 48,
      roll = (n * Math.PI) / 13;
    const scale = profile.fit(tilt, yaw, 8.8, 0.041, roll);
    assert(scale > 0 && scale <= 1);
    for (const v of corners) {
      const rotated = v
        .clone()
        .multiplyScalar(scale)
        .applyEuler(new Euler(0, yaw, roll));
      rotated.z += 0.041;
      for (const side of [-1, 1]) {
        const hit = eye.clone().lerp(rotated, (eye.y - side * 0.113) / (eye.y - rotated.y));
        assert(Math.hypot(hit.x, hit.z) < 0.58 + side * 0.021 - 0.0279, 'Hull intersects a shield');
      }
    }
  }
}

// Render a generated GLB so the test is independent of the local ship library.
const bundle = await build({
  write: false,
  bundle: true,
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      import { Hologram } from './web/hologram.js';
      import { BoxGeometry, Mesh, MeshStandardMaterial } from 'three';
      import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
      window.createFixture = async () => {
        const box = new Mesh(new BoxGeometry(.32,.2,1),new MeshStandardMaterial());
        const glb = await new GLTFExporter().parseAsync(box, { binary: true });
        window.fetch = async () => new Response(glb);
        const holo = new Hologram(document.querySelector('#gl'), document.querySelector('#message'));
        await holo.load('fixture');
        return holo;
      };
    `,
  },
});
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-swiftshader', '--enable-webgl'],
});
try {
  const page = await browser.newPage({
    viewport: { width: 2560, height: 720 },
    reducedMotion: 'no-preference',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const shields = { faces: [1, 0.8, 0.7, 0.6] };
  const sectors = faces(shields);
  const echo = '<div class="self">' + sectors + '<canvas width="840" height="538" class="echo"></canvas></div>';
  await page.setContent(
    '<canvas id="gl"></canvas><div id="message"></div><div id="faces">' + sectors + '</div>' + echo + echo,
  );
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(async (shields) => {
    const holo = (window.holo = await window.createFixture());
    const [left, right] = document.querySelectorAll('.echo');
    const next = () => new Promise(requestAnimationFrame);
    const check = (ok, issue) => {
      if (!ok) throw Error(issue);
    };
    const image = (canvas) => canvas.toDataURL();
    const bearing = (heading) => holo.set(heading, [105, 204, 245], shields);
    bearing(0);
    await next();
    const initial = image(left);
    check(holo.canvas.dataset.loaded === 'fixture' && image(right) === initial, 'MFD copy unavailable');
    bearing(90);
    await next();
    const turned = image(left);
    check(turned !== initial && turned === image(right), 'Side MFD missed heading');
    const bow = new DOMPoint(0, 0, -1, 0).matrixTransform(new DOMMatrix(holo.ship.matrix.elements));
    check(bow.x > 0 && Math.abs(bow.y) < 0.0001, '90° must point right');
    for (const label of document.querySelectorAll('.sector[data-index="0"]')) {
      check(label.getAttribute('transform')?.includes('346 '), 'FWD sector failed to follow bow');
    }

    const pointer = (type, pointerId, clientX, clientY) =>
      holo.canvas.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId, clientX, clientY }));
    pointer('pointerdown', 1, 150, 200);
    pointer('pointermove', 1, 200, 220);
    pointer('pointerdown', 2, 300, 220);
    pointer('pointermove', 2, 200, 345);
    pointer('pointerup', 2, 200, 345);
    pointer('pointerup', 1, 200, 220);
    await next();
    check(holo.pose.yaw > -Math.PI / 2 && holo.pose.tilt > Math.PI / 4, 'Drag lost orbit');
    check(Math.abs(holo.pose.roll + Math.PI / 2) < 0.001 && holo.zoom > 1, 'Twist lost bank or pinch');
    check(holo.previewOrbit(), 'Demo orbit unavailable');
    holo.previewStart -= 1200;
    await next();
    check(holo.pose.roll !== holo.roll && holo.heading.target === 90, 'Orbit changed telemetry');
    holo.reset();
    await next();
    check(image(left) === turned, 'Reset lost tracked pose');
    check(!holo.deploy('INVALID'), 'Unknown release accepted');
    for (const kind of ['DECOY', 'NOISE']) {
      check(holo.deploy(kind), 'Release unavailable');
      const channel = holo.bursts.channels[kind];
      channel.started -= 300;
      await next();
      const live = image(left);
      check(holo.pose.burst && live !== turned && live === image(right), 'Burst missing from projection');
      channel.started -= 1500;
      await next();
      check(!holo.pending && image(left) === turned, 'Burst failed to clear or kept repainting');
    }
    for (let i = 0; i < 25; i++) bearing(90);
    check(!holo.pending, 'Stationary telemetry requested a redraw');
  }, shields);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => window.holo.reduced.matches);
  assert(await page.evaluate(() => !window.holo.previewOrbit() && !window.holo.deploy('NOISE')));
  assert.deepEqual(errors, []);
  console.log(
    'PASS: shield clearance, bearing and MFD synchronization, bank, pinch, preview, bursts, idle and reduced motion',
  );
} finally {
  await browser.close();
}
