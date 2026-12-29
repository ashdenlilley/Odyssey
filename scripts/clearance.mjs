import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { bakeShip } from '../web/hologram.js';
import { ShipProfile } from '../web/shields.js';
import { readdir, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { join } from 'node:path';
globalThis.self = globalThis;
const dir = process.env.ODYSSEY_MODELS || join(homedir(), 'Developer', 'SCmodels');
const models = (await readdir(dir))
  .filter((f) => /^[\w-]+\.glb$/i.test(f) && f.toLowerCase() !== 'pilot.glb')
  .sort();
assert.ok(models.length, 'No models to check');
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const abort = new AbortController();
let worst = 1;
let elapsed = 0;
let count = 0;
for (const file of models) {
  const raw = await readFile(join(dir, file));
  const { scene } = await loader.parseAsync(
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
    '',
  );
  const profile = new ShipProfile();
  const mesh = await bakeShip(scene, abort.signal, profile);
  const v = mesh.geometry.attributes.position.array;
  const offset = 0.041;
  let min = 1,
    minScale = 1;
  for (const pitch of [0, 36, 45, 68, 88, 112, 180, 225, 270, 345]) {
    const angle = (pitch * Math.PI) / 180;
    const tilt = Math.min(1.54, Math.max(Math.PI / 5, Math.asin(Math.abs(Math.sin(angle))))),
      ct = Math.cos(angle - tilt),
      st = Math.sin(angle - tilt),
      cy = 8.8 * Math.sin(tilt),
      cz = 8.8 * Math.cos(tilt);
    // A second sweep banks the hull inside the same compass. Sample
    // different local bank angles at each azimuth and elevation.
    for (let step = 0; step < 720; step += 15) {
      const i = step % 360;
      const yaw = (i * Math.PI) / 180,
        roll = step < 360 ? 0 : ((pitch + 7 * i) * Math.PI) / 180,
        cr = Math.cos(roll),
        sr = Math.sin(roll),
        c = Math.cos(yaw),
        s = Math.sin(yaw);
      const t = performance.now();
      const k = profile.fit(tilt, yaw, 8.8, offset, roll, angle);
      elapsed += performance.now() - t;
      count++;
      assert(k > 0 && k <= 1);
      minScale = Math.min(minScale, k);
      // Check every vertex at one representative azimuth for each elevation.
      if (i !== (pitch === 36 ? 15 : pitch === 45 ? 0 : pitch === 68 ? 135 : 240)) continue;
      for (const side of [-1, 1]) {
        const y = side * 0.113,
          r = 0.58 + side * 0.021;
        for (let j = 0; j < v.length; j += 3) {
          const bx = cr * v[j] - sr * v[j + 1];
          const bank = sr * v[j] + cr * v[j + 1];
          const depth = v[j + 2] * c - bx * s;
          const by = ct * bank - st * depth;
          const f = (cy - y) / (cy - k * by);
          const x = f * k * (bx * c + v[j + 2] * s);
          const z = f * (k * (st * bank + ct * depth) + offset) + (1 - f) * cz;
          min = Math.min(min, r - Math.sqrt(x * x + z * z));
        }
      }
    }
  }
  console.log(file, v.length / 3, profile.boxes.length, minScale.toFixed(4), min.toFixed(6));
  assert(min >= 0.02795);
  worst = Math.min(worst, min);
  mesh.geometry.dispose();
}
console.log(
  'Verified',
  models.length,
  'GLBs and',
  count,
  'poses; actual min clearance',
  worst,
  'average fit ms',
  elapsed / count,
);
