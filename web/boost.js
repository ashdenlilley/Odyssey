import * as T from 'three';

// Use the named, rear-facing main thruster assemblies in the local model,
// combining child primitives into one nozzle. A single aft glow is the
// fallback on ships with no usable attachments. This is a thrust cue,
// not telemetry about individual engine condition or exhaust direction.
export function nozzles(scene, center, length, depth) {
  const matches = /thruster.*main|main.*thruster|nozzle.*main|main.*nozzle|exhaust/i;
  // Several exports keep all trim meshes under a nozzle group, others
  // store one hardpoint or just the main thruster assembly itself.
  const candidates = [];
  const assemblies = new Map();
  scene.traverseVisible((node) => {
    if (!matches.test(node.name) || /dmg|damage|retro|mav|piston|wing|base|lock|panel/i.test(node.name))
      return;
    // Prefer sockets to individual moving vanes on the same nozzle.
    const priority = /hardpoint/i.test(node.name) ? 3 : /nozzle/i.test(node.name) ? 2 : 1;
    for (let parent = node.parent; parent; parent = parent.parent)
      if (assemblies.get(parent) >= priority) return;
    const box = new T.Box3().setFromObject(node);
    if (box.isEmpty()) return;
    const size = box.getSize(new T.Vector3()).multiplyScalar(1 / length);
    const at = box
      .getCenter(new T.Vector3())
      .sub(center)
      .multiplyScalar(1 / length);
    at.z = (box.max.z - center.z) / length;
    if (at.z < 0.14 || size.x > 0.46 || size.y > 0.32 || Math.min(size.x, size.y) < 0.004) return;
    const radius = T.MathUtils.clamp(Math.sqrt(size.x * size.y) * 0.35, 0.014, 0.061);
    assemblies.set(node, priority);
    candidates.push({ at, radius, priority });
  });
  const result = [];
  candidates.sort((a, b) => b.priority - a.priority || b.at.z - a.at.z);
  for (const { at, radius, priority } of candidates) {
    if (priority < candidates[0].priority) break;
    if (result.some((port) => Math.hypot(port.at.x - at.x, port.at.y - at.y) < Math.max(radius, port.radius)))
      continue;
    result.push({ at, radius });
  }
  if (!result.length) {
    result.push({ at: new T.Vector3(0, 0, (depth * 0.5) / length), radius: 0.055 });
  }
  return result;
}

// Integrate a critically damped response in milliseconds. The exact solution
// lets packet and render rates vary independently, including rapid reversals.
// It only drives the graphic. Instruments always show the actual samples.
export class BoostResponse {
  constructor() {
    this.clear();
  }
  clear() {
    const changed = !!(this.level || this.target);
    this.level = this.target = this.velocity = this.at = 0;
    return changed;
  }
  set(engaged, output, now) {
    // The demo and some profiles only supply the engagement flag.
    if (typeof engaged !== 'boolean' || (output != null && !Number.isFinite(output))) return this.clear();
    const target = engaged ? T.MathUtils.clamp(output ?? 1, 0, 1) : 0;
    if (target === this.target) return false;
    this.sample(now);
    if ((target - this.level) * this.velocity <= 0) this.velocity = 0;
    this.target = target;
    return true;
  }
  sample(now, reduced = false) {
    const dt = Math.max(0, now - this.at);
    this.at = now;
    const offset = this.level - this.target;
    if (!offset) return this.level;
    if (!reduced && dt < 250) {
      const rate = this.target ? 0.048 : 0.034;
      const step = (this.velocity + rate * offset) * dt;
      const decay = Math.exp(-rate * dt);
      const remaining = (offset + step) * decay;
      // Stop at the observed value after a retarget. A finite cutoff also
      // lets the last draw remove the exhaust and return to idle.
      if (remaining * offset > 0 && Math.abs(remaining) > 0.001) {
        this.velocity = (this.velocity - rate * step) * decay;
        this.level = this.target + remaining;
        return this.level;
      }
    }
    this.velocity = 0;
    this.level = this.target;
    return this.level;
  }
}

// The core, sheath, halo and luminous nozzle mouths share a single indexed
// draw, including on ships with many engines. No particles or texture uploads.
export class Boost extends T.Mesh {
  constructor(ports, tint, depth, supersample = { value: true }) {
    const points = [],
      triangles = [];
    const columns = 20;
    for (const [i, { at, radius }] of ports.entries()) {
      const phase = (i * 2.399963 + at.x * 5 + at.y * 9) % (Math.PI * 2);
      for (let layer = 0; layer < 5; layer++) {
        const rings = layer >= 3 ? 1 : 16;
        for (let ring = 0; ring <= rings; ring++) {
          const t = ring / rings;
          for (let j = 0; j < columns; j++) {
            const phi = (j / columns) * Math.PI * 2;
            const k = points.length / 9;
            points.push(at.x, at.y, at.z, Math.cos(phi), Math.sin(phi), t, radius, layer, phase);
            if (ring < rings) {
              const next = j + 1 === columns ? k + 1 - columns : k + 1;
              triangles.push(k, next, k + columns, next, next + columns, k + columns);
            }
          }
        }
      }
    }
    const geometry = new T.BufferGeometry();
    const data = new T.InterleavedBuffer(new Float32Array(points), 9);
    geometry.setAttribute('position', new T.InterleavedBufferAttribute(data, 3, 0));
    geometry.setAttribute('cone', new T.InterleavedBufferAttribute(data, 3, 3));
    geometry.setAttribute('port', new T.InterleavedBufferAttribute(data, 3, 6));
    geometry.setIndex(triangles);
    const shader = new T.ShaderMaterial({
      transparent: true,
      blending: T.AdditiveBlending,
      premultipliedAlpha: true,
      side: T.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        thrust: { value: 0 },
        time: { value: 0 },
        tint: { value: tint },
        hull: { value: depth },
        supersample,
      },
      vertexShader: `
        attribute vec3 cone, port;
        uniform float thrust, time;
        varying vec2 disk;
        varying float layer, tip, flow, facing, filament, drift;
        void main(){
          layer=port.y;
          tip=cone.z;
          vec2 radial=cone.xy;
          float seed=port.z;
          float t=tip;
          float drive=sqrt(thrust);
          float wake=time*13.-t*18.+seed;
          float wave=sin(wake)*.62+sin(wake*.5+t*2.+time*3.)*.38;
          float cell=t*21.+.64*wave;
          // Fluid bands move downstream. A smaller stationary contraction
          // repeats along the bright inner stream.
          flow=cell;
          drift=wake;
          float width=layer<.5?.42:(layer<1.5?.9:1.56);
          float scale=layer<.5?1.:(layer<1.5?.88:.71);
          float radius=port.x*width*(.72+.28*drive)*(1.-.96*t*t);
          radius*=1.+t*.14*wave+(layer<.5?.26:.08)*cos(cell);
          float lengthZ=(.049+.19*thrust)*scale*(1.+.025*wave*t);
          vec3 p=position+vec3(radial*radius,t*lengthZ-.003);
          p.xy+=port.x*t*t*.09*vec2(wave,sin(wake*.5));
          // Integer angular harmonics keep the streaks continuous across
          // the seam when the ship is rotated over the pilot's shoulder.
          float angle=atan(radial.y,radial.x);
          filament=.5+.3*sin(angle*4.+wake*.5)+.2*cos(angle*7.-wake);
          vec3 normal=normalize(normalMatrix*vec3(radial,0.));
          facing=dot(normal,normalize(-(modelViewMatrix*vec4(p,1.)).xyz));
          disk=radial*t;
          if(layer>2.5) p=position+vec3(disk*port.x*1.32,.001);
          vec4 view=modelViewMatrix*vec4(p,1.);
          // A soft, lens-facing glow surrounds the physical nozzle disk.
          if(layer>3.5){
            view=modelViewMatrix*vec4(position,1.);
            view.xy+=disk*port.x*2.65*length(modelViewMatrix[0].xyz);
          }
          gl_Position=projectionMatrix*view;
        }
      `,
      fragmentShader: `
        uniform vec3 tint;
        uniform float thrust;
        uniform sampler2D hull;
        uniform bool supersample;
        varying vec2 disk;
        varying float layer, tip, flow, facing, filament, drift;
        void main(){
          // Keep nozzle occlusion aligned to the hull in both resolutions.
          vec2 uv=gl_FragCoord.xy*(supersample?2.:1.)/vec2(textureSize(hull,0));
          float dz=gl_FragCoord.z-texture2D(hull,uv).r;
          float exposure=1.-.94*smoothstep(.0001,.0014,dz);
          vec3 cold=mix(vec3(.015,.37,1.),tint,.49);
          vec3 hot=vec3(.84,.98,1.);
          vec3 light;
          if(layer>3.5){
            light=cold*.32*exp(-5.8*dot(disk,disk));
          }else if(layer>2.5){
            float r=length(disk);
            float ring=1.-smoothstep(.015,.095,abs(r-.63));
            light=hot*(.88*exp(-5.*r*r)+.42*ring)+cold*.48*(1.-smoothstep(.45,1.,r));
          }else{
            float core=1.-step(.5,layer);
            float glow=layer<.5?.5:(layer<1.5?.225:.09);
            float compression=.5-.5*cos(flow);
            float band=max(0.,cos(drift));
            float pulse=.56+.83*compression*compression;
            float falloff=1.-smoothstep(.09,1.,tip);
            float edge=.035+.965*smoothstep(.0,.85,abs(facing));
            float streak=.63+.52*filament+.31*band*band;
            vec3 color=mix(cold,hot,core*(.33+.58*falloff));
            light=color*glow*falloff*edge*streak*mix(1.,pulse,core);
          }
          light*=sqrt(thrust)*exposure;
          gl_FragColor=vec4(light,max(max(light.r,light.g),light.b));
        }
      `,
    });
    super(geometry, shader);
    this.frustumCulled = false;
    this.visible = false;
    this.renderOrder = 2;
  }
  update(response, now, reduced) {
    const level = response.sample(now, reduced);
    this.visible = level > 0;
    const u = this.material.uniforms;
    u.thrust.value = level;
    // Wrap on a whole number of cycles to keep the flow smooth on long runs.
    u.time.value = reduced ? 0 : (now / 1000) % (4 * Math.PI);
    return !reduced && (this.visible || response.target > 0);
  }
}
