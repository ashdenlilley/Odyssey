// Self-contained WebGL regression. Ship models and a live telemetry service
// are unnecessary. Keep readbacks here, never in the projection renderer.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import { groundPalette, heightIndex } from '../web/landing-projection.js';
import { FlightEffects } from '../web/flight-effects.js';
import { BoostResponse } from '../web/boost.js';

const place = (name) => ({ hierarchy: [{ display_name: 'Stanton' }, { display_name: name }] });
assert.notEqual(groundPalette(place('Lorville')).color, groundPalette(place('New Babbage')).color);
assert.equal(groundPalette(null).name, '');
assert.deepEqual(groundPalette(place('Yela')), groundPalette(place('Yela')));

const fx = new FlightEffects();
const vehicle = { shields: { faces: [1, 1, 1, 1] } };
assert.equal(fx.read(vehicle, null, 1, 0, false), false);
vehicle.shields.faces[0] = 0;
assert.equal(fx.read(vehicle, null, 2, 80, false), false, 'Compared across sessions');
vehicle.shields.faces[0] = 1;
assert.equal(fx.read(vehicle, null, 2, 900, false), false, 'Compared across stale feed');
vehicle.power = { shield_generators: false };
vehicle.shields.faces[0] = 0;
fx.read(vehicle, null, 2, 950, false);
assert(!fx.events.length, 'Power off triggered fracture');
vehicle.shields.faces[0] = 1;
fx.read(vehicle, null, 2, 1000, true);
assert(!fx.events.length && !fx.active && fx.shieldPower < 1, 'Reduced motion failed');

// At 20 Hz the displayed thrust should progress between packets. Duplicate
// readings must not restart the ramp, and frame rate must not change its shape.
const boost = new BoostResponse();
assert.equal(boost.set(false, 0.9, 0), false);
assert.equal(boost.set(true, 0.8, 0), true);
const ignition = boost.sample(16);
assert(ignition > 0 && ignition < 0.8);
assert.equal(boost.set(true, 0.8, 50), false);
const mid = boost.sample(66);
assert(mid > ignition && mid < 0.8);
const sparse = new BoostResponse();
sparse.set(true, 0.8, 0);
assert(Math.abs(sparse.sample(66) - mid) < 1e-8);
boost.set(true, 0.2, 66);
assert.equal(boost.level, mid);
const falling = boost.sample(82);
assert(falling < mid && falling > 0.2);
boost.set(false, 0.8, 82);
assert(boost.sample(101) > 0 && boost.level < falling);
assert.equal(boost.sample(350), 0);
boost.set(true, undefined, 400);
assert.equal(boost.sample(401, true), 1);
boost.set(false, 0, 402);
assert.equal(boost.sample(403, true), 0);
boost.set(true, 1.1, 404);
assert.equal(boost.sample(800), 1);
boost.set(undefined, undefined, 801);
assert.equal(boost.level, 0, 'A missing feed must clear immediately');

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
    let geometry = 0,
      cameraScale;
    const render = holo.engine.render.bind(holo.engine);
    holo.engine.render = (scene, camera) => {
      if (scene === holo.scene) {
        geometry++;
        cameraScale = camera.projectionMatrix.elements[0];
      }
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
    const cachedHull = geometry;
    holo.boost(false, 0.8);
    check(!holo.pending, 'Output alone activated boost');
    holo.boost(true, 0.8);
    await frame();
    check(holo.jet.visible && holo.pending && shot() !== before, 'Missing 3D exhaust');
    const ignition = shot();
    await frame();
    check(shot() !== ignition, 'Plume did not advance between telemetry packets');
    holo.boost(false, 0);
    await settle();
    check(!holo.jet.visible && shot() === before, 'Exhaust failed to clear');
    check(geometry === cachedHull, 'Exhaust redrew the ship geometry');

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
    const saved = holo.getPose();
    const pointer = (type, x, y, shiftKey = false) =>
      holo.canvas.dispatchEvent(
        new PointerEvent('pointer' + type, {
          pointerType: 'touch',
          pointerId: 5,
          clientX: x,
          clientY: y,
          shiftKey,
        }),
      );
    const drag = (dx, dy, shift = false) => {
      pointer('down', 50, 50, shift);
      pointer('move', 50 + dx, 50 + dy, shift);
      pointer('up', 50 + dx, 50 + dy, shift);
    };
    let persisted = 0;
    document.addEventListener('pose-change', () => persisted++);
    drag(380, 375);
    drag(384, 0, true);
    await settle();
    check(
      holo.pose.tilt > Math.PI && holo.pose.yaw > Math.PI && holo.pose.roll < -Math.PI,
      'A shield or gesture clamped the XYZ orbit',
    );
    check(holo.glass.object.visible && holo.glass.object.scale.z === -1, 'Keel view lost its shield compass');
    check(persisted === 2, 'Expected one save per completed gesture');
    holo.restorePose(saved);
    await settle();
    check(shot() === before, 'Restoring a saved pose changed the image');
    const location = (display_name) => ({ hierarchy: [{ display_name }] });
    holo.landing('dual', 80, location('Lorville'));
    await settle();
    const desert = shot(),
      count = geometry;
    holo.landing('dual', 80, location('New Babbage'));
    await settle();
    check(geometry === count && shot() !== desert, 'Location tint failed or redrew both hulls');
    const ice = shot();
    const priorScale = cameraScale;
    drag(198, 0);
    await settle();
    check(shot() !== ice && geometry === count + 2, 'Landing drag failed to spin dual cameras');
    check(cameraScale === priorScale, 'Azimuth changed the perceived size of the model');
    drag(0, 73);
    await settle();
    check(holo.landYaw !== 0 && holo.landTilt !== 0 && holo.ship.rotation.z === 0, 'Landing ground banked');
    check(
      holo.landingView.targetHeight > 0 &&
        holo.landingView.material.uniforms.height.value === holo.landingView.targetHeight,
      'Landing orbit changed radar height',
    );
    for (let i = 0; i < 2; i++) {
      pointer('down', 45, 45);
      pointer('up', 45, 45);
    }
    await settle();
    check(!holo.landYaw && !holo.landTilt && shot() === ice, 'Landing double tap did not restore the preset');
    holo.landing(null);
    await settle();
    check(shot() === before, 'LAND gestures altered cockpit pose');
    const prior = geometry;
    const v = {
      health: 1,
      shields: { faces: [1, 0.5, 1, 1] },
      flight: { instruments: { atmospheric_density: 0 } },
    };
    holo.effects(v, null, [65, 203, 255], 1);
    v.shields.faces = [0, 0.8, 0.6, 1];
    v.health = 0.94;
    v.flight.instruments.atmospheric_density = 0.2;
    holo.effects(v, { gunfire: 0.8, stick_shaker: 0.6 }, [65, 203, 255], 1);
    await frame();
    const u = holo.glass.material.uniforms;
    check(
      u.fracture.value.x > 0 && u.wave.value.y > 0 && u.wave.value.z < 0 && u.wave.value.w === 0,
      'Wrong face effects',
    );
    const response = holo.shader.uniforms.response.value;
    check(response.y > 0 && response.z > 0 && response.w > 0, 'Hull impact, entry or recoil absent');
    check(holo.pending && geometry === prior && shot() !== before, 'Transient bypassed cached projection');
    v.flight.instruments.atmospheric_density = 0;
    holo.effects(v, null, [65, 203, 255], 1);
    await frame();
    check(response.z < 0, 'Atmospheric exit failed to reverse the sweep');
    holo.effects(null);
    await settle();
    check(shot() === before && geometry === prior, 'Stale effects after disconnect');
    holo.effects(v, null, [65, 203, 255], 2);
    holo.boost(true, 0.6);
    await frame();
    holo.effects(v, null, [65, 203, 255], 3);
    await frame();
    check(!holo.jet.visible && !holo.pending, 'Boost lingered across a new session');
    holo.boost(true, 0.75);
    await frame();
    holo.landing('side', 8);
    await settle();
    check(!holo.jet.visible && !holo.exhaust.target, 'Landing retained active boost');
    await holo.load('');
    await settle();
    check(!holo.landingView.ship && !holo.jet && !holo.pending, 'Stale projection on ship exit');
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(async () => {
    const { holo } = window;
    holo.landing(null);
    await holo.load('example');
    holo.boost(true, 0.6);
    await new Promise(requestAnimationFrame);
    if (holo.pending || !holo.jet.visible || holo.jet.material.uniforms.time.value !== 0)
      throw Error('Reduced motion should show a steady exhaust without continuous draws');
    holo.boost(false, 0);
    await new Promise(requestAnimationFrame);
    if (holo.pending || holo.jet.visible) throw Error('Reduced motion animated the exhaust release');
  });
  assert.deepEqual(errors, []);
  console.log(
    'PASS: XYZ inversion, LAND spin, location colour, projection cache, feedback, boost and cockpit restoration',
  );
} finally {
  await browser.close();
}
