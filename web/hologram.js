import * as T from 'three';
import { ShieldGlass, ShipProfile } from './shields.js';
import { Boost, BoostResponse, nozzles } from './boost.js';
import { LandingProjection } from './landing-projection.js';
import { Countermeasures } from './countermeasures.js';
import { Heading } from './heading.js';
import { FlightEffects } from './flight-effects.js';
import { displayLight, ProjectorLight } from './projector-light.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// Exact centre viewport for the 2560 × 720 layout. Standard and High
// resolve four normal/depth samples per display pixel. Eco resolves one.
const WIDTH = 840;
const HEIGHT = 538;
const ELEVATION = Math.PI / 4;
const ZOOM = 0.82;
const DISTANCE = 8.8;
const MIN_ELEVATION = Math.PI / 5;
const MAX_ELEVATION = 1.54;
const ORBIT_LIMIT = Math.PI / 6;
const wrap = (radians) => radians % (2 * Math.PI);
const limitZoom = (value) => T.MathUtils.clamp(value, 0.55, 3);
const limitOrbit = (value) => T.MathUtils.clamp(value, -ORBIT_LIMIT, ORBIT_LIMIT);
// Center the GLB between the lower forward rim and the upper aft rim.
const GLASS_OFFSET = 0.041;
const surface = new T.ShaderMaterial({
  side: T.DoubleSide,
  vertexShader: `
    varying vec3 n;
    void main(){
      n=normalMatrix*normal;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
  fragmentShader: `
    varying vec3 n;
    void main(){
      vec3 v=normalize(n)*(gl_FrontFacing?1.:-1.);
      gl_FragColor=vec4(v*.5+.5,1.);
    }`,
});

// Reconstruct the surface in local ship space from the depth pass. Fine
// section lines follow the GLB when it pitches and rolls, unlike a screen
// space texture. The alpha channel preserves visibility through the hull.
export function projector(buffer) {
  return new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      normals: { value: buffer.texture },
      depth: { value: buffer.depthTexture },
      hue: { value: new T.Vector3(0.33, 0.63, 1) },
      supersample: { value: true },
      linearPass: { value: false },
      emission: { value: 1 },
      detail: { value: true },
      px: { value: new T.Vector2(1 / buffer.width, 1 / buffer.height) },
      localFromClip: { value: new T.Matrix4() },
      response: { value: new T.Vector4(1, 0, 0, 0) },
      shake: { value: new T.Vector2() },
      aft: { value: new T.Vector2() },
      bow: { value: new T.Vector2() },
    },
    vertexShader: `varying vec2 st;
      void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
      uniform sampler2D normals, depth;
      uniform mat4 localFromClip;
      uniform vec3 hue;
      uniform bool supersample,linearPass,detail;
      uniform float emission;
      uniform vec2 px, shake, aft, bow;
      uniform vec4 response;
      varying vec2 st;
      ${displayLight}
      float edge(vec2 uv,vec3 center,float z){
        vec3 b=texture2D(normals,uv).rgb;
        float dz=abs(texture2D(depth,uv).r-z);
        return clamp(length(b-center)*1.28+max(0.,dz-.0014)*150.,0.,1.);
      }
      vec4 sampleHull(vec2 uv,vec3 pigment){
        vec4 c=texture2D(normals,uv);
        if(c.a<.5) return vec4(0.);
        float z=texture2D(depth,uv).r;
        vec2 dx=vec2(px.x,0.);
        vec2 dy=vec2(0.,px.y);
        float e=edge(uv+dx,c.xyz,z)+edge(uv-dx,c.xyz,z)+edge(uv+dy,c.xyz,z)+edge(uv-dy,c.xyz,z);
        vec3 n=normalize(c.xyz*2.-1.);
        float key=max(0.,dot(n,normalize(vec3(-.6,.9,.5))));
        float rim=1.-abs(n.z);
        vec4 p=localFromClip*vec4(vec3(uv,z)*2.-1.,1.);
        vec3 local=p.xyz/p.w;
        float contour=abs(fract(local.y*44.+.5)-.5);
        float scan=detail ? (1.-smoothstep(.0,.14,contour))*rim : 0.;
        float laser=clamp((supersample?.76:.56)*e+scan*.28+rim*rim*.31,0.,1.);
        float led=pow(max(0.,dot(n,normalize(vec3(-.46,.57,.68)))),46.);
        float glint=pow(max(0.,dot(n,normalize(vec3(.38,.48,.78)))),55.);
        // A cool return on sky-facing facets and a neutral diffraction
        // core on hard edges. Keep the hull's warning tint in the midtones.
        vec3 ice=mix(pigment,vec3(.02,.73,1.),.45*smoothstep(.1,.55,hue.b-hue.r));
        vec3 edgeTint=mix(ice,vec3(.88,.98,1.),.36);
        float light=.011+.095*key*key+.11*rim*rim+.072*scan;
        float specular=.18*led+.12*glint;
        vec3 radiance=ice*light+edgeTint*(specular+laser*laser*1.36)+pigment*laser*.15;
        float alpha=clamp(.17+light*1.65+specular+laser*.83,.0,1.);
        // Warm bow-to-stern sweep on entry. Cool reverse sweep on exit.
        if(response.z!=0.) {
          float t=abs(response.z);
          float trail=1.-smoothstep(.04,.34,abs(sign(response.z)*local.z+.63-1.27*(1.-t)));
          vec3 glow=response.z>0.?vec3(1.,.47,.18):vec3(.28,.79,1.);
          radiance+=glow*(rim*.42+laser*.6)*trail*t;
        }
        return vec4(radiance,alpha);
      }
      void main(){
        vec2 a=px*.5;
        vec2 b=vec2(a.x,-a.y);
        vec2 pixel=px*(supersample?2.:1.);
        vec2 uv=st-pixel*(shake*1.75+aft*response.w*3.);
        vec3 pigment=sRGBTransferEOTF(vec4(hue,1.)).rgb;
        vec4 hull;
        if(supersample){
          hull=.25*(sampleHull(uv-a,pigment)+sampleHull(uv+a,pigment)+
                    sampleHull(uv-b,pigment)+sampleHull(uv+b,pigment));
        }else hull=sampleHull(uv,pigment);
        // Aggregate gunfire has no individual gun position or aim vector.
        // A brief forward discharge at the projected bow follows bank and yaw.
        float spark=0.;
        if(response.w>0.) {
          vec2 p=(st-bow)/pixel;
          vec2 ray=-aft/max(.001,length(aft));
          float t=dot(p,ray);
          float lateral=length(p-ray*t);
          float bloom=1./(1.+dot(p,p)*.04);
          float streak=(1.-smoothstep(.3,2.2,lateral))*smoothstep(-4.,0.,t)*
            (1.-smoothstep(.2,1.,t/(1.+30.*length(aft))));
          spark=response.w*(1.6*bloom+streak);
        }
        if(hull.a==0. && spark<.004) discard;
        float lines=detail ? .93+.07*sin(gl_FragCoord.y*2.295) : 1.;
        hull.rgb=mix(hull.rgb,vec3(1.,.05,.01)*hull.a,.78*response.y);
        vec4 light=vec4(hull.rgb*lines,hull.a)+vec4(1.,.43,.08,1.)*spark;
        light.rgb*=emission*response.x;
        light*=response.x;
        gl_FragColor=linearPass?light:toDisplay(light);
      }`,
  });
}

// An undersampled return from the far skin gives the translucent hull real
// parallax. Share the baked positions and normals, never redraw the millions
// of triangles in a capital ship to get this second layer.
function hullPoints(ship, { hue, linearPass, emission }) {
  const source = ship.geometry;
  const count = source.attributes.position.count;
  const indices = new Uint32Array(Math.min(count, 48000));
  for (let i = 0; i < indices.length; i++) indices[i] = Math.floor((i * count) / indices.length);
  const points = new T.BufferGeometry();
  points.setAttribute('position', source.attributes.position);
  points.setAttribute('normal', source.attributes.normal);
  points.setIndex(new T.BufferAttribute(indices, 1));
  const material = new T.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { hue, linearPass, emission },
    vertexShader: `
      varying float power;
      void main() {
        float z=normalize(normalMatrix*normal).z;
        power=.016+.041*(1.-abs(z))+.068*max(0.,-z);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_PointSize=1.35;
      }`,
    fragmentShader: `
      varying float power;
      uniform vec3 hue;
      uniform bool linearPass;
      uniform float emission;
      void main() {
        vec2 d=gl_PointCoord*2.-1.;
        vec3 point=linearPass ? hue*hue*.29 : hue;
        gl_FragColor=vec4(point,power*emission*max(0.,1.-dot(d,d)));
      }`,
  });
  const layer = new T.Points(points, material);
  layer.matrixAutoUpdate = false;
  layer.frustumCulled = false;
  layer.renderOrder = 1;
  return layer;
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
// A GLB in the model folder must be self-contained.
loader.manager = new T.LoadingManager().setURLModifier((url) => {
  if (!/^(blob:|data:)/.test(url)) throw new Error('External model references disabled');
  return url;
});

// These exterior GLBs have no animation. Bake the hierarchy once so moving
// a multi-thousand-part ship only needs a single indexed draw. The loader's
// normalized interleaved attributes are read through Three's accessors.
export async function bakeShip(scene, signal, profile) {
  scene.updateMatrixWorld(true);
  const box = new T.Box3();
  const tmp = new T.Box3();
  const parts = [];
  let vertices = 0,
    indices = 0;
  scene.traverseVisible((mesh) => {
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry;
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    box.union(tmp.copy(geometry.boundingBox).applyMatrix4(mesh.matrixWorld));
    vertices += geometry.attributes.position.count;
    indices += geometry.index?.count ?? geometry.attributes.position.count;
    parts.push(mesh);
  });
  const size = box.getSize(new T.Vector3());
  const length = Math.max(size.x, size.y, size.z);
  if (!(length > 0) || !Number.isFinite(length)) throw new Error('No geometry');

  const center = box.getCenter(new T.Vector3());
  const position = new T.BufferAttribute(new Float32Array(vertices * 3), 3);
  // Signed normalized bytes match the normal target's per-channel precision.
  const normal = new T.BufferAttribute(new Int8Array(vertices * 4), 4, true);
  const index = vertices < 65536 ? new Uint16Array(indices) : new Uint32Array(indices);
  const direction = new T.Matrix3();
  const v = new T.Vector3();
  let base = 0,
    offset = 0;
  let deadline = performance.now() + 7;
  for (const mesh of parts) {
    const { attributes, index: source } = mesh.geometry;
    const count = attributes.position.count;
    direction.getNormalMatrix(mesh.matrixWorld);
    for (let i = 0; i < count; i++) {
      if (((base + i) & 16383) === 0 && performance.now() >= deadline) {
        // Keep touch and telemetry responsive during large capital-ship swaps.
        if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
        else await new Promise((resolve) => setTimeout(resolve, 0));
        if (signal.aborted) return null;
        deadline = performance.now() + 7;
      }
      v.fromBufferAttribute(attributes.position, i)
        .applyMatrix4(mesh.matrixWorld)
        .sub(center)
        .multiplyScalar(1 / length);
      profile?.add(v);
      position.setXYZ(base + i, v.x, v.y, v.z);
      v.fromBufferAttribute(attributes.normal, i).applyNormalMatrix(direction);
      normal.setXYZ(base + i, v.x, v.y, v.z);
    }

    // Three normally compensates for mirrored node transforms per draw.
    // Reverse those triangles here so gl_FrontFacing still gives correct light.
    const mirrored = mesh.matrixWorld.determinant() < 0;
    const end = source?.count ?? count;
    for (let i = 0; i < end; i += 3) {
      index[offset++] = base + (source ? source.getX(i) : i);
      const b = mirrored ? i + 2 : i + 1;
      const c = mirrored ? i + 1 : i + 2;
      index[offset++] = base + (source ? source.getX(b) : b);
      index[offset++] = base + (source ? source.getX(c) : c);
    }
    base += count;
  }
  const merged = new T.BufferGeometry();
  merged.setAttribute('position', position);
  merged.setAttribute('normal', normal);
  merged.setIndex(new T.BufferAttribute(index, 1));
  merged.boundingSphere = new T.Sphere(new T.Vector3(), size.length() / (2 * length));
  if (profile) {
    profile.nozzles = nozzles(scene, center, length, size.z);
    profile.bowZ = -size.z / (2 * length);
  }
  return new T.Mesh(merged, surface);
}

export class Hologram {
  constructor(canvas, message) {
    this.canvas = canvas;
    this.heading = new Heading();
    this.exhaust = new BoostResponse();
    this.jetTint = new T.Vector3(0.04, 0.48, 1);
    this.feedback = new FlightEffects();
    this.quality = 'standard';
    this.reduceEffects = this.reduceMotion = false;
    this.bloom = 10;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.reduced.addEventListener('change', () => this.applyMotion());
    this.message = message;
    // Long lens keeps proportions legible while separating near and far glass.
    this.camera = new T.PerspectiveCamera(
      T.MathUtils.radToDeg(2 * Math.atan(0.53 / DISTANCE)),
      WIDTH / HEIGHT,
      5.6,
      13,
    );
    this.camera.position.z = DISTANCE;
    this.scene = new T.Scene();
    this.pass = new T.Scene();
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.pose = null;
      this.landingView?.invalidate();
      this.refresh();
    });
    try {
      this.engine = new T.WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: false });
      this.engine.setSize(WIDTH, HEIGHT, false);
      const rt = (this.buffer = new T.WebGLRenderTarget(2 * WIDTH, 2 * HEIGHT, {
        magFilter: T.NearestFilter,
        minFilter: T.NearestFilter,
        depthTexture: new T.DepthTexture(2 * WIDTH, 2 * HEIGHT),
      }));
      this.shader = projector(rt);
      this.glass = new ShieldGlass(WIDTH, HEIGHT, rt.texture, this.shader.uniforms);
      this.bursts = new Countermeasures();
      this.pass.add(this.glass.object, this.bursts);
      this.pass.add(new T.Mesh(new T.PlaneGeometry(2, 2), this.shader));
    } catch {
      message.textContent = '3D unavailable · Enable WebGL 2';
    }
    this.gestures();
    this.restorePose();
  }
  get still() {
    return this.reduceMotion || this.reduced.matches;
  }
  applyMotion() {
    if (this.still) {
      this.previewStart = null;
      this.bursts?.clearBursts();
      this.heading.set(this.heading.target, performance.now(), true);
      if (this.landingView) this.landingView.duration = 0;
    }
    this.refresh();
  }
  setOptics({
    quality = 'standard',
    reduceEffects = false,
    reduceMotion = false,
    emission = 1,
    bloom = 10,
    hot = [255, 121, 109],
    low = [255, 196, 119],
  } = {}) {
    if (!this.shader) return;
    const u = this.shader.uniforms;
    const exposure = T.MathUtils.clamp(emission, 0.5, 1.5);
    if (this.reduceMotion !== reduceMotion) {
      this.reduceMotion = reduceMotion;
      this.applyMotion();
    }
    const opticsKey = [quality, reduceEffects, exposure, bloom, hot, low].join('/');
    if (this.opticsKey === opticsKey) return;
    this.opticsKey = opticsKey;
    this.glass.material.uniforms.critical.value.fromArray(hot).multiplyScalar(1 / 255);
    this.glass.material.uniforms.warning.value.fromArray(low).multiplyScalar(1 / 255);
    this.reduceEffects = reduceEffects;
    this.quality = quality;
    this.bloom = bloom;
    u.emission.value = exposure;
    u.detail.value = !reduceEffects && quality !== 'eco';
    if (this.pointLayer) this.pointLayer.visible = u.detail.value;
    if (reduceEffects) this.bursts.clearBursts();
    if (!this.landingMode) this.resizeTarget(WIDTH, HEIGHT);
    this.landingView?.invalidate();
    this.refresh();
  }
  getPose() {
    const { tilt, yaw, roll, zoom, landYaw, landTilt } = this;
    return { tilt, yaw, roll, zoom, landYaw, landTilt };
  }
  restorePose(pose) {
    this.cancelGesture();
    this.previewStart = null;
    const read = (axis, fallback = 0) => (Number.isFinite(pose?.[axis]) ? pose[axis] : fallback);
    this.roll = wrap(read('roll'));
    this.yaw = wrap(read('yaw'));
    this.tilt = wrap(read('tilt', ELEVATION));
    this.zoom = limitZoom(read('zoom', ZOOM));
    this.landYaw = wrap(read('landYaw'));
    this.landTilt = limitOrbit(read('landTilt'));
    this.refresh();
  }
  poseChanged() {
    document.dispatchEvent(new CustomEvent('pose-change', { detail: this.getPose() }));
  }
  reset() {
    this.restorePose();
    this.poseChanged();
  }
  async load(id, empty = 'No matching ship model') {
    if (this.id === id && id) return;
    this.id = id;
    this.exhaust.clear();
    // Restore defaults synchronously. A saved pose or touch while a large
    // GLB is in flight must survive to the first frame of that ship.
    this.restorePose();
    this.heading = new Heading();
    this.cancel?.abort();
    this.cancel = new AbortController();
    const ticket = this.cancel;
    if (!this.engine) return;
    this.previewStart = null;
    this.bursts.clearBursts();
    this.feedback.clear();
    this.canvas.dataset.loaded = '';
    this.scene.clear();
    this.landingView?.invalidate();
    if (this.jet) {
      this.pass.remove(this.jet);
      this.jet.geometry.dispose();
      this.jet.material.dispose();
      this.jet = null;
    }
    if (this.pointLayer) {
      this.pass.remove(this.pointLayer);
      this.pointLayer.geometry.dispose();
      this.pointLayer.material.dispose();
      this.pointLayer = null;
    }
    this.ship?.geometry.dispose();
    this.pose = null;
    this.ship = null;
    this.profile = null;
    this.engine.setRenderTarget(null);
    this.engine.clear();
    for (const c of document.querySelectorAll('.echo')) {
      c.projection = null;
      c.getContext('2d').clearRect(0, 0, c.width, c.height);
    }
    this.refresh();
    if (!id) {
      this.message.textContent = empty;
      return;
    }
    this.message.textContent = 'Loading geometry';
    try {
      const res = await fetch('/models/' + id + '.glb', { signal: ticket.signal });
      if (!res.ok) throw Error('Read failed');
      const { scene } = await loader.parseAsync(await res.arrayBuffer(), '');
      if (ticket.signal.aborted) return;
      const profile = new ShipProfile();
      const ship = await bakeShip(scene, ticket.signal, profile);
      if (!ship || ticket.signal.aborted) return;
      this.profile = profile;
      this.ship = ship;
      this.scene.add(this.ship);
      this.pointLayer = hullPoints(ship, this.shader.uniforms);
      this.pointLayer.visible = this.shader.uniforms.detail.value;
      this.jet = new Boost(
        profile.nozzles,
        this.jetTint,
        this.buffer.depthTexture,
        this.shader.uniforms.supersample,
      );
      this.pass.add(this.pointLayer, this.jet);
      this.pose = null;
      this.message.textContent = '';
      this.refresh();
    } catch (e) {
      if (!ticket.signal.aborted) {
        console.error(e);
        this.message.textContent = 'Model unavailable · ' + id;
      }
    }
  }
  set(heading, rgb, shields, theme = rgb) {
    this.jetTint.fromArray(theme).multiplyScalar(1 / 255);
    const changed = this.glass?.update(shields, theme);
    const tint = rgb.join();
    const turning = this.heading.set(heading, performance.now(), this.still);
    if (this.tint === tint && (this.landingMode || (!changed && !turning))) return;
    if (this.tint !== tint) {
      this.tint = tint;
      this.shader?.uniforms.hue.value.fromArray(rgb).multiplyScalar(1 / 255);
    }
    this.refresh();
  }
  landing(mode, heightMeters, location) {
    if (!this.shader) return;
    if ((mode || null) !== (this.landingMode || null)) this.cancelGesture();
    if (!mode) {
      if (!this.landingMode) return;
      this.landingMode = null;
      this.landingView.invalidate();
      this.engine.setSize(WIDTH, HEIGHT, false);
      this.resizeTarget(WIDTH, HEIGHT);
      this.pose = null;
    } else {
      this.exhaust.clear();
      if (this.jet) this.jet.visible = false;
      this.landingView ??= new LandingProjection();
      if (
        !this.landingView.request(mode, heightMeters, performance.now(), this.still, location) &&
        this.landingMode
      )
        return;
      this.landingMode = mode;
      this.bursts.clearBursts();
      this.previewStart = null;
    }
    this.refresh();
  }
  resizeTarget(width, height) {
    const scale = this.quality === 'eco' ? 1 : 2;
    this.shader.uniforms.supersample.value = scale === 2;
    if (this.buffer.width !== width * scale || this.buffer.height !== height * scale) this.pose = null;
    this.buffer.setSize(scale * width, scale * height);
    this.shader.uniforms.px.value.set(1 / this.buffer.width, 1 / this.buffer.height);
  }
  capture(target, camera, rotation) {
    const glass = this.glass.object.visible;
    this.glass.object.visible = this.jet.visible = false;
    // LAND is an instrument. A combat transient must never freeze into
    // a cached profile or offset it from the measured reference line.
    this.shader.uniforms.response.value.set(1, 0, 0, 0);
    this.shader.uniforms.shake.value.set(0, 0);
    this.shader.uniforms.linearPass.value = false;
    this.ship.rotation.copy(rotation);
    this.ship.position.set(0, 0, 0);
    this.ship.scale.setScalar(1);
    this.renderSurface(camera);
    this.engine.setRenderTarget(target);
    this.engine.render(this.pass, camera);
    this.glass.object.visible = glass;
  }
  renderSurface(camera) {
    this.engine.setRenderTarget(this.buffer);
    this.engine.render(this.scene, camera);
    if (this.ship) {
      this.pointLayer.matrix.copy(this.ship.matrix);
      const m = this.ship.matrix.elements;
      this.shader.uniforms.aft.value.set(m[8], m[9]);
      const bow = new T.Vector3(0, 0, this.profile.bowZ).applyMatrix4(this.ship.matrixWorld).project(camera);
      this.shader.uniforms.bow.value.set(bow.x * 0.5 + 0.5, bow.y * 0.5 + 0.5);
      this.pointLayer.matrixWorldNeedsUpdate = true;
      this.shader.uniforms.localFromClip.value
        .multiplyMatrices(camera.projectionMatrix, this.ship.modelViewMatrix)
        .invert();
    }
    this.engine.setRenderTarget(null);
  }
  effects(vehicle, feedback, theme, session) {
    if (!this.shader) return;
    const scope = this.feedback.id;
    const changed = this.feedback.read(
      vehicle,
      feedback,
      session,
      performance.now(),
      this.still || this.reduceEffects || !!this.landingMode,
    );
    const cleared = (!vehicle || this.feedback.id !== scope) && this.exhaust.clear();
    if (Array.isArray(theme)) this.jetTint.fromArray(theme).multiplyScalar(1 / 255);
    if ((changed || cleared) && !this.landingMode) this.refresh();
  }
  boost(engaged, output) {
    if (!this.landingMode && this.exhaust.set(engaged, output, performance.now()) && this.ship)
      this.refresh();
  }
  deploy(kind) {
    if (
      this.landingMode ||
      !this.ship ||
      this.still ||
      this.reduceEffects ||
      !this.bursts.deploy(kind, performance.now())
    )
      return false;
    this.refresh();
    return true;
  }
  // One opt-in inspection orbit. Never inject synthetic attitude into the
  // telemetry interpolator or change the user's manual camera settings.
  previewOrbit() {
    if (this.landingMode || !this.ship || this.still) return false;
    this.previewStart = performance.now();
    this.refresh();
    return true;
  }
  stopPreview() {
    if (this.previewStart == null) return;
    this.previewStart = null;
    this.refresh();
  }
  refresh() {
    if (this.pending || !this.shader) return;
    this.pending = requestAnimationFrame(() => {
      this.pending = 0;
      // The rAF timestamp may precede an IPC sample received in this tick.
      // Use one monotonic clock for the hull, glass, and its upright labels.
      const now = performance.now();
      if (this.landingMode) {
        if (this.landingView.draw(this, now)) this.refresh();
        if (this.ship && this.canvas.dataset.loaded !== this.id) this.canvas.dataset.loaded = this.id;
        return;
      }
      let yaw = -T.MathUtils.degToRad(this.heading.sample(now)) + this.yaw;
      let tilt = this.tilt,
        roll = this.roll;
      if (this.previewStart != null) {
        const phase = (now - this.previewStart) / 4800;
        if (phase >= 1 || this.still) this.previewStart = null;
        else {
          const arc = T.MathUtils.smoothstep(phase, 0, 1) * Math.PI * 2;
          yaw -= arc;
          tilt += 0.22 * (1 - Math.cos(arc));
          roll += 0.63 * Math.sin(2 * arc);
        }
      }
      this.glass.labels(yaw, Math.sin(tilt) < 0);
      const copies = document.querySelectorAll('.echo');
      const newCopy = Array.from(copies).some((c) => c.projection !== this.pose);
      const boost = this.jet?.update(this.exhaust, now, this.still || this.reduceEffects);
      const reacting = this.feedback.apply(
        now,
        this.shader.uniforms,
        this.glass.material.uniforms,
        this.still || this.reduceEffects,
      );
      const burst = this.bursts.update(now) || boost || reacting;
      // One projection for all three displays. Only a newly opened MFD
      // needs the current frame reissued after WebGL discards its buffer.
      if (this.draw(tilt, yaw, this.zoom, roll, burst, newCopy)) {
        for (const c of copies) {
          const ctx = c.getContext('2d');
          ctx.globalCompositeOperation = 'copy';
          ctx.drawImage(this.canvas, 0, 0, c.width, c.height);
          c.projection = this.pose;
        }
      }
      if (this.ship && this.canvas.dataset.loaded !== this.id) this.canvas.dataset.loaded = this.id;
      if (
        burst ||
        this.previewStart != null ||
        (this.heading.active && (this.ship || this.glass.object.visible))
      )
        this.refresh();
    });
  }
  draw(tilt, yaw, zoom, roll = 0, burst = false, newCopy = false) {
    const prev = this.pose;
    const glass = this.glass.object.visible;
    // At high elevation the projected footprint grows taller. Compensate
    // before the pilot's manual zoom so the complete assembly stays in frame.
    // Never collapse the shield compass to an unreadable edge-on band.
    // Its elevation is independent of the ship's unrestricted pitch.
    const glassTilt = T.MathUtils.clamp(Math.asin(Math.abs(Math.sin(tilt))), MIN_ELEVATION, MAX_ELEVATION);
    if (glass) zoom *= Math.min(1, 0.53 / (0.64 * Math.sin(glassTilt) + 0.113 * Math.cos(glassTilt)));
    const moved =
      !prev ||
      prev.tilt !== tilt ||
      prev.yaw !== yaw ||
      prev.roll !== roll ||
      prev.zoom !== zoom ||
      !!prev.glass !== glass;
    if (
      !newCopy &&
      !moved &&
      !burst &&
      !prev.burst &&
      prev.thrust === this.exhaust.level &&
      prev.energy === this.feedback.energy &&
      prev.shieldPower === this.feedback.shieldPower &&
      prev.tint === this.tint &&
      prev.opticsKey === this.opticsKey &&
      prev.glass === this.glass.key
    )
      return false;
    if (moved) {
      if (this.ship) {
        this.ship.rotation.set(tilt, yaw, roll, 'XYZ');
        const offset = glass ? GLASS_OFFSET : 0;
        this.ship.position.set(0, -Math.sin(glassTilt) * offset, Math.cos(glassTilt) * offset);
        this.ship.scale.setScalar(
          glass
            ? this.profile.fit(glassTilt, yaw, DISTANCE, offset, roll, tilt)
            : this.profile.fitOpen(this.ship.quaternion, DISTANCE, 0.5 / ZOOM),
        );
        this.bursts.position.copy(this.ship.position);
        this.bursts.quaternion.copy(this.ship.quaternion);
        this.bursts.scale.copy(this.ship.scale);
        this.jet.position.copy(this.ship.position);
        this.jet.quaternion.copy(this.ship.quaternion);
        this.jet.scale.copy(this.ship.scale);
      }
      // Looking up at the keel reverses the fore/aft projection. Reflect
      // geometry, labels and per-face effects as one compass.
      const direction = Math.sin(tilt) < 0 ? -1 : 1;
      this.glass.object.rotation.set(glassTilt, direction * yaw, 0, 'XYZ');
      this.glass.object.scale.z = direction;
      if (this.camera.zoom !== zoom) {
        this.camera.zoom = zoom;
        this.camera.updateProjectionMatrix();
      }
      this.renderSurface(this.camera);
    }
    // A health or theme change can reuse the previous normal/depth pass.
    const scatter = this.shader.uniforms.detail.value && this.bloom > 0;
    this.shader.uniforms.linearPass.value = scatter;
    if (scatter) {
      this.light ??= new ProjectorLight(this.engine, WIDTH, HEIGHT);
      this.light.draw(this.engine, this.pass, this.camera, this.bloom, this.quality === 'high');
    } else this.engine.render(this.pass, this.camera);
    this.pose = {
      tilt,
      yaw,
      zoom,
      roll,
      burst,
      energy: this.feedback.energy,
      shieldPower: this.feedback.shieldPower,
      thrust: this.exhaust.level,
      tint: this.tint,
      opticsKey: this.opticsKey,
      glass: this.glass.key,
    };
    return true;
  }
  gestures() {
    const el = this.canvas,
      pointers = new Map();
    let tap, start, dragged, scale, wheel;
    this.cancelGesture = () => {
      clearTimeout(wheel);
      pointers.clear();
      tap = null;
    };
    const separation = () => {
      const [a, b] = pointers.values();
      return new T.Vector2(b.x - a.x, b.y - a.y);
    };
    const point = (e) => new T.Vector2(e.clientX, e.clientY);
    const orbit = (dx, dy) => {
      this.landYaw = wrap(this.landYaw + dx * 0.009);
      if (this.landingMode === 'perspective' || this.landingMode === 'dual')
        this.landTilt = limitOrbit(this.landTilt + dy * 0.005);
    };
    el.onpointerdown = (e) => {
      if (pointers.size >= 2) return;
      this.stopPreview();
      // Native Windows touch forwarding already owns its pointer capture.
      if (e.isTrusted) el.setPointerCapture(e.pointerId);
      if (!pointers.size) {
        start = point(e);
        scale = HEIGHT / (el.getBoundingClientRect().height || HEIGHT);
      }
      pointers.set(e.pointerId, point(e));
      dragged = pointers.size > 1;
    };
    el.onpointermove = (e) => {
      const old = pointers.get(e.pointerId);
      if (!old) return;
      const pinch = pointers.size === 2 ? separation() : null;
      const current = point(e);
      if (!dragged && start.distanceTo(current) * scale < 4) return;
      dragged = true;
      pointers.set(e.pointerId, current);
      if (pinch) {
        const next = separation();
        if (Math.min(pinch.length(), next.length()) * scale < 12) return;
        const twist = Math.atan2(pinch.cross(next), pinch.dot(next));
        if (this.landingMode) this.landYaw = wrap(this.landYaw + twist);
        else {
          this.roll = wrap(this.roll - twist);
          this.zoom = limitZoom((this.zoom * next.length()) / pinch.length());
        }
      } else {
        const dx = (current.x - old.x) * scale,
          dy = (current.y - old.y) * scale;
        if (this.landingMode) orbit(dx, dy);
        else if (e.shiftKey || e.buttons & 2) this.roll = wrap(this.roll - dx * 0.009);
        else {
          this.yaw = wrap(this.yaw + dx * 0.009);
          this.tilt = wrap(this.tilt + dy * 0.009);
        }
      }
      this.refresh();
    };
    const release = (e) => {
      if (!pointers.delete(e.pointerId) || pointers.size) return;
      if (!dragged && e.type === 'pointerup') {
        const now = performance.now();
        if (!tap || now - tap.at > 330 || tap.point.distanceTo(start) * scale > 42) {
          tap = { at: now, point: start };
          return;
        }
        const pose = this.getPose();
        this.restorePose(
          this.landingMode
            ? { ...pose, landYaw: 0, landTilt: 0 }
            : { landYaw: this.landYaw, landTilt: this.landTilt },
        );
      }
      tap = null;
      this.poseChanged();
    };
    el.onpointerup = el.onpointercancel = el.onlostpointercapture = release;
    el.oncontextmenu = (e) => e.preventDefault();
    el.onwheel = (e) => {
      e.preventDefault();
      this.stopPreview();
      const delta = (e.deltaY || e.deltaX) * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? HEIGHT : 1);
      if (this.landingMode) orbit(delta * 0.5, 0);
      else if (e.shiftKey) this.roll = wrap(this.roll - delta * 0.003);
      else this.zoom = limitZoom(this.zoom * Math.exp(-delta * 0.001));
      this.refresh();
      clearTimeout(wheel);
      wheel = setTimeout(() => this.poseChanged(), 160);
    };
  }
}
