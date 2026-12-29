import * as T from 'three';
import { ShieldGlass, ShipProfile } from './shields.js';
import { Boost, nozzles } from './boost.js';
import { LandingProjection } from './landing-projection.js';
import { Countermeasures } from './countermeasures.js';
import { Heading } from './heading.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// This is the exact center viewport in the 2560 × 720 layout. Resolve four
// normal/depth samples into each displayed pixel, independent of OS scaling.
const WIDTH = 840;
const HEIGHT = 538;
const ELEVATION = Math.PI / 4;
const ZOOM = 0.82;
const DISTANCE = 8.8;
const MIN_ELEVATION = Math.PI / 5;
const MAX_ELEVATION = 1.54;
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
      px: { value: new T.Vector2(1 / buffer.width, 1 / buffer.height) },
      localFromClip: { value: new T.Matrix4() },
    },
    vertexShader: `varying vec2 st;
      void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
      uniform sampler2D normals, depth;
      uniform mat4 localFromClip;
      uniform vec3 hue;
      uniform vec2 px;
      varying vec2 st;
      float edge(vec2 uv,vec3 center,float z){
        vec3 b=texture2D(normals,uv).rgb;
        float dz=abs(texture2D(depth,uv).r-z);
        return clamp(length(b-center)*1.28+max(0.,dz-.0014)*150.,0.,1.);
      }
      vec4 sampleHull(vec2 uv){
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
        float contour=abs(fract(local.y*49.+.5)-.5);
        float scan=(1.-smoothstep(.0,.13,contour))*rim;
        float laser=clamp(.76*e+scan*.29+rim*rim*.37,0.,1.);
        float led=pow(max(0.,dot(n,normalize(vec3(-.46,.57,.68)))),46.);
        float glint=pow(max(0.,dot(n,normalize(vec3(.38,.48,.78)))),55.);
        float light=key*.24+rim*rim*.26+led*.19+glint*.18;
        // Preserve amber and red warnings. For cool hulls add a cyan/ice
        // spectral line at the lit edges and use the manufacturer in shadow.
        vec3 ice=mix(hue,vec3(.18,.97,1.),.70*smoothstep(.1,.55,hue.b-hue.r));
        vec3 ink=mix(hue,ice,clamp(.04+light*1.85+laser,0.,1.));
        ink=mix(ink,vec3(.93,1.,1.),laser*laser*.88);
        float alpha=clamp(.17+light*1.21+laser*.83,.0,1.);
        float radiance=clamp(.082+light*1.32+laser,.0,1.);
        if(c.a<.9){
          float streak=smoothstep(.26,.31,n.y)*(1.-smoothstep(.32,.48,n.y));
          ink=hue*(.14+rim*.84+streak*.27)+vec3(.83,.97,1.)*(led*.8+min(e*.15,.44));
          radiance=1.;
          alpha=1.;
        }
        return vec4(ink*radiance,alpha);
      }
      void main(){
        vec2 a=px*.5;
        vec2 b=vec2(a.x,-a.y);
        vec4 hull=sampleHull(st-a)+sampleHull(st+a)+sampleHull(st-b)+sampleHull(st+b);
        if(hull.a==0.) discard;
        float lines=.94+.06*sin(gl_FragCoord.y*2.295);
        gl_FragColor=vec4(hull.rgb*lines*.25,hull.a*.25);
      }`,
  });
}

// An undersampled return from the far skin gives the translucent hull real
// parallax. Share the baked positions and normals, never redraw the millions
// of triangles in a capital ship to get this second layer.
function hullPoints(ship, hue) {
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
    uniforms: { hue },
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
      void main() {
        vec2 d=gl_PointCoord*2.-1.;
        gl_FragColor=vec4(hue,power*max(0.,1.-dot(d,d)));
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
  if (profile) profile.nozzles = nozzles(scene, center, length, size.z);
  return new T.Mesh(merged, surface);
}

export class Hologram {
  constructor(canvas, message) {
    this.canvas = canvas;
    this.heading = new Heading();
    this.thrust = 0;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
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
      this.glass = new ShieldGlass(WIDTH, HEIGHT, rt.texture);
      this.bursts = new Countermeasures();
      this.pass.add(this.glass.object, this.bursts);
      this.pass.add(new T.Mesh(new T.PlaneGeometry(2, 2), this.shader));
    } catch {
      message.textContent = '3D unavailable · Enable WebGL 2';
    }
    this.reset();
    this.gestures();
  }
  reset() {
    this.previewStart = null;
    this.roll = 0;
    this.yaw = 0;
    this.tilt = ELEVATION;
    this.zoom = ZOOM;
    this.refresh();
  }
  async load(id, empty = 'No matching ship model') {
    if (this.id === id && id) return;
    this.id = id;
    this.heading = new Heading();
    this.cancel?.abort();
    this.cancel = new AbortController();
    const ticket = this.cancel;
    if (!this.engine) return;
    this.previewStart = null;
    this.bursts.clearBursts();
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
      this.pointLayer = hullPoints(ship, this.shader.uniforms.hue);
      this.jet = new Boost(profile.nozzles);
      this.pass.add(this.pointLayer, this.jet);
      this.pose = null;
      this.message.textContent = '';
      this.reset();
    } catch (e) {
      if (!ticket.signal.aborted) {
        console.error(e);
        this.message.textContent = 'Model unavailable · ' + id;
      }
    }
  }
  set(heading, rgb, shields, theme = rgb) {
    const changed = this.glass?.update(shields, theme);
    const tint = rgb.join();
    const turning = this.heading.set(heading, performance.now(), this.reduced.matches);
    if (this.tint === tint && (this.landingMode || (!changed && !turning))) return;
    if (this.tint !== tint) {
      this.tint = tint;
      this.shader?.uniforms.hue.value.fromArray(rgb).multiplyScalar(1 / 255);
    }
    this.refresh();
  }
  landing(mode, heightMeters) {
    if (!this.shader) return;
    if (!mode) {
      if (!this.landingMode) return;
      this.landingMode = null;
      this.landingView.invalidate();
      this.engine.setSize(WIDTH, HEIGHT, false);
      this.resizeTarget(WIDTH, HEIGHT);
      this.pose = null;
    } else {
      this.landingView ??= new LandingProjection();
      if (
        !this.landingView.request(mode, heightMeters, performance.now(), this.reduced.matches) &&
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
    this.buffer.setSize(2 * width, 2 * height);
    this.shader.uniforms.px.value.set(1 / this.buffer.width, 1 / this.buffer.height);
  }
  capture(target, camera, rotation) {
    const glass = this.glass.object.visible;
    this.glass.object.visible = this.jet.visible = false;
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
      this.pointLayer.matrixWorldNeedsUpdate = true;
      this.shader.uniforms.localFromClip.value
        .multiplyMatrices(camera.projectionMatrix, this.ship.modelViewMatrix)
        .invert();
    }
    this.engine.setRenderTarget(null);
  }
  boost(engaged, output) {
    const level = engaged === true ? (Number.isFinite(output) ? T.MathUtils.clamp(output, 0, 1) : 1) : 0;
    if (this.thrust === level) return;
    this.thrust = level;
    if (!this.landingMode && this.ship) this.refresh();
  }
  deploy(kind) {
    if (this.landingMode || !this.ship || this.reduced.matches || !this.bursts.deploy(kind, performance.now()))
      return false;
    this.refresh();
    return true;
  }
  // One opt-in inspection orbit. Never inject synthetic attitude into the
  // telemetry interpolator or change the user's manual camera settings.
  previewOrbit() {
    if (this.landingMode || !this.ship || this.reduced.matches) return false;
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
        if (phase >= 1 || this.reduced.matches) this.previewStart = null;
        else {
          const arc = T.MathUtils.smoothstep(phase, 0, 1) * Math.PI * 2;
          yaw -= arc;
          tilt += 0.22 * (1 - Math.cos(arc));
          roll += 0.63 * Math.sin(2 * arc);
        }
      }
      if (this.glass.object.visible) tilt = T.MathUtils.clamp(tilt, MIN_ELEVATION, MAX_ELEVATION);
      this.glass.labels(yaw);
      const copies = document.querySelectorAll('.echo');
      const newCopy = Array.from(copies).some((c) => c.projection !== this.pose);
      const boost = this.jet && this.thrust > 0 && !this.reduced.matches;
      if (this.jet) {
        this.jet.visible = this.thrust > 0;
        this.jet.material.uniforms.thrust.value = this.thrust;
        this.jet.material.uniforms.time.value = boost ? now / 1000 : 0;
      }
      const burst = this.bursts.update(now) || boost;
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
    if (glass) zoom *= Math.min(1, 0.53 / (0.64 * Math.sin(tilt) + 0.113 * Math.cos(tilt)));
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
      prev.thrust === this.thrust &&
      prev.tint === this.tint &&
      prev.glass === this.glass.key
    )
      return false;
    if (moved) {
      if (this.ship) {
        this.ship.rotation.set(tilt, yaw, roll, 'XYZ');
        const offset = glass ? GLASS_OFFSET : 0;
        this.ship.position.set(0, -Math.sin(tilt) * offset, Math.cos(tilt) * offset);
        this.ship.scale.setScalar(glass ? this.profile.fit(tilt, yaw, DISTANCE, offset, roll) : 1);
        this.bursts.position.copy(this.ship.position);
        this.bursts.quaternion.copy(this.ship.quaternion);
        this.bursts.scale.copy(this.ship.scale);
        this.jet.position.copy(this.ship.position);
        this.jet.quaternion.copy(this.ship.quaternion);
        this.jet.scale.copy(this.ship.scale);
      }
      this.glass.object.rotation.set(tilt, yaw, 0, 'XYZ');
      if (this.camera.zoom !== zoom) {
        this.camera.zoom = zoom;
        this.camera.updateProjectionMatrix();
      }
      this.renderSurface(this.camera);
    }
    // A health or theme change can reuse the previous normal/depth pass.
    this.engine.render(this.pass, this.camera);
    this.pose = { tilt, yaw, zoom, roll, burst, thrust: this.thrust, tint: this.tint, glass: this.glass.key };
    return true;
  }
  gestures() {
    const el = this.canvas,
      pointers = new Map();
    let lastTap = 0,
      start,
      dragged;
    const separation = () => {
      const [a, b] = pointers.values();
      return new T.Vector2(b[0] - a[0], b[1] - a[1]);
    };
    const zoom = (value) => {
      this.zoom = T.MathUtils.clamp(value, 0.55, 3);
      this.refresh();
    };
    el.onpointerdown = (e) => {
      if (this.landingMode || pointers.size >= 2) return;
      this.stopPreview();
      // Native Windows touch forwarding already owns its pointer capture.
      if (e.isTrusted) el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, (start = [e.clientX, e.clientY]));
      dragged = pointers.size > 1;
    };
    el.onpointermove = (e) => {
      if (this.landingMode) return;
      const old = pointers.get(e.pointerId);
      if (!old) return;
      const pinch = pointers.size === 2 ? separation() : null;
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch) {
        const next = separation();
        if (pinch.length() < 12 || next.length() < 12) return;
        this.roll -= Math.atan2(pinch.cross(next), pinch.dot(next));
        zoom((this.zoom * next.length()) / pinch.length());
      } else {
        const dx = e.clientX - old[0],
          dy = e.clientY - old[1];
        this.yaw += dx * 0.009;
        this.tilt = this.glass?.object.visible
          ? T.MathUtils.clamp(this.tilt + dy * 0.008, MIN_ELEVATION, MAX_ELEVATION)
          : T.MathUtils.clamp(this.tilt + dy * 0.008, -1.55, 1.57);
        if (Math.hypot(start[0] - e.clientX, start[1] - e.clientY) > 5) dragged = true;
        this.refresh();
      }
    };
    el.onpointerup = (e) => {
      if (!pointers.delete(e.pointerId) || this.landingMode) return;
      if (!dragged) {
        const now = Date.now();
        if (now - lastTap < 330) this.reset();
        lastTap = now;
      }
    };
    el.onpointercancel = el.onlostpointercapture = (e) => pointers.delete(e.pointerId);
    el.onwheel = (e) => {
      if (this.landingMode) return;
      e.preventDefault();
      this.stopPreview();
      if (e.shiftKey) {
        this.roll -= (e.deltaY || e.deltaX) * 0.003;
        this.refresh();
      } else zoom(this.zoom * Math.exp(-e.deltaY * 0.001));
    };
  }
}
