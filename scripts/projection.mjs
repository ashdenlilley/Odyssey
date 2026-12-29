// Self-contained WebGL regression. Ship models and a live telemetry service
// are unnecessary. Keep readbacks here, never in the projection renderer.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import { heightIndex } from '../web/landing-projection.js';

for (const value of [null, undefined, -1, NaN, Infinity]) assert.equal(heightIndex(value), null);
assert.equal(heightIndex(0), 0);
assert.equal(heightIndex(600), 1);
assert.equal(heightIndex(60000), 1);
assert(heightIndex(5) > 0 && heightIndex(5) < heightIndex(50) && heightIndex(50) < heightIndex(525));

const bundle = await build({
  bundle: true,
  write: false,
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      import { Hologram } from './web/hologram.js';
      import { Group, Mesh, BoxGeometry, MeshStandardMaterial } from 'three';
      import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
      window.make = async () => {
        const model=new Group();
        const part=(name,x,z,w,h,l)=>{
          const mesh=new Mesh(new BoxGeometry(w,h,l),new MeshStandardMaterial());
          mesh.name=name;
          mesh.position.set(x,0,z);
          model.add(mesh);
        };
        part('Hull',0,0,.39,.18,1);
        for(const i of [-1,1])part('Thruster_Main_'+(i+1),i*.16,.46,.09,.08,.18);
        const glb=await new GLTFExporter().parseAsync(model,{binary:true});
        window.fetch=async()=>new Response(glb);
        const holo=new Hologram(document.querySelector('canvas'),document.querySelector('div'));
        await holo.load('example');
        return holo;
      };
    `,
  },
});
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-webgl', '--enable-unsafe-swiftshader'],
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
  await page.setContent('<canvas></canvas><div></div>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(async () => {
    const check = (condition, message) => {
      if (!condition) throw Error(message);
    };
    const frame = () => new Promise(requestAnimationFrame);
    const settle = async () => {
      do {
        await frame();
      } while (holo.pending);
    };
    const holo = (window.holo = await window.make());
    check(holo.ship && holo.profile.nozzles.length === 2, 'Named GLB thrusters missing');
    const picture = document.createElement('canvas');
    const ctx = picture.getContext('2d', { willReadFrequently: true });
    let geometry = 0;
    const render = holo.engine.render.bind(holo.engine);
    holo.engine.render = (scene, camera) => {
      if (scene === holo.scene) geometry++;
      render(scene, camera);
      if (!holo.engine.getRenderTarget()) {
        picture.width = holo.canvas.width;
        picture.height = holo.canvas.height;
        ctx.drawImage(holo.canvas, 0, 0);
      }
    };
    const shot = () => picture.toDataURL();
    holo.set(19, [90, 210, 255], { faces: [1, 1, 1, 1] });
    holo.yaw = 0.48;
    holo.tilt = 0.73;
    holo.roll = 0.25;
    holo.zoom = 0.94;
    await settle();
    const before = shot();
    holo.boost(false, 0.8);
    check(!holo.pending, 'Output alone activated boost');
    holo.boost(true, 0.8);
    await frame();
    check(holo.jet.visible && holo.pending && shot() !== before, 'Missing 3D exhaust');
    holo.boost(false, 0);
    await settle();
    check(!holo.jet.visible && shot() === before, 'Exhaust failed to clear');

    const views = new Set();
    for (const mode of ['side', 'perspective', 'top', 'dual']) {
      const start = geometry;
      holo.landing(mode, 525);
      await settle();
      check(geometry - start === (mode === 'dual' ? 2 : 1), 'Wrong projection count for ' + mode);
      check(holo.canvas.width === 1120 && holo.canvas.height === 538, 'Landing resolution');
      const high = shot();
      views.add(high);
      const cached = geometry;
      holo.boost(true, 0.9);
      check(!holo.jet.visible && !holo.pending, 'Landing displayed boost');
      holo.landing(mode, 0);
      await settle();
      check(geometry === cached && shot() !== high, 'Height must update only the table');
      check(holo.landingView.material.uniforms.height.value === 0, 'Zero altitude lost');
      holo.landing(mode, 0);
      check(!holo.pending, 'Stationary table redrew');
      holo.boost(false, 0);
    }
    check(views.size === 4, 'Repeated landing view');
    holo.landing('dual', null);
    await settle();
    check(holo.landingView.material.uniforms.height.value === -1, 'Absent altitude showed a plane');
    const pixels = ctx.getImageData(0, 70, 1120, 412).data;
    const lit = [0, 0];
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] > 24) lit[(i >> 2) % 1120 < 560 ? 0 : 1]++;
    }
    check(
      lit.every((n) => n > 2000),
      'Empty dual projection',
    );
    holo.landing(null);
    await settle();
    check(holo.canvas.width === 840 && shot() === before, 'Cockpit camera or surface lost on exit');
    holo.landing('side', 8);
    await settle();
    await holo.load('');
    await settle();
    check(!holo.landingView.ship && !holo.jet && !holo.pending, 'Stale projection on ship exit');
  });
  assert.deepEqual(errors, []);
  console.log('PASS: landing cameras, table height, dual render cache, boost gating and cockpit restoration');
} finally {
  await browser.close();
}
