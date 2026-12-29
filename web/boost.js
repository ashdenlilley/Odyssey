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

// Each cone has a hot narrow core and a translucent expanding skirt. The
// nozzle transform follows model space, including manual bank and pitch.
export class Boost extends T.Mesh {
  constructor(ports, tint = new T.Vector3(0.04, 0.48, 1)) {
    const points = [],
      triangles = [];
    const columns = 20;
    for (const { at, radius } of ports) {
      for (const shell of [0.38, 1])
        for (let ring = 0; ring <= 10; ring++) {
          const t = ring / 10;
          for (let i = 0; i <= columns; i++) {
            const phi = (i / columns) * Math.PI * 2;
            const k = points.length / 8;
            points.push(at.x, at.y, at.z - 0.009, Math.cos(phi), Math.sin(phi), t, radius, shell);
            if (ring < 10 && i < columns) {
              const next = k + columns + 1;
              triangles.push(k, k + 1, next, k + 1, next + 1, next);
            }
          }
        }
    }
    const geometry = new T.BufferGeometry();
    const data = new T.InterleavedBuffer(new Float32Array(points), 8);
    geometry.setAttribute('position', new T.InterleavedBufferAttribute(data, 3, 0));
    geometry.setAttribute('cone', new T.InterleavedBufferAttribute(data, 3, 3));
    geometry.setAttribute('port', new T.InterleavedBufferAttribute(data, 2, 6));
    geometry.setIndex(triangles);
    const shader = new T.ShaderMaterial({
      transparent: true,
      blending: T.AdditiveBlending,
      premultipliedAlpha: true,
      side: T.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      depthTest: false,
      uniforms: { thrust: { value: 0 }, time: { value: 0 }, tint: { value: tint } },
      vertexShader: `
        attribute vec3 cone;
        attribute vec2 port;
        uniform float thrust,time;
        varying float power,tip,oscillation;
        void main(){
          float t=cone.z;
          float k=port.y;
          float phase=time*16.-t*21.+position.x*71.;
          float r=port.x*k*(1.-t*t*.88)*(1.+.23*sin(phase)*t);
          vec3 p=position+vec3(cone.xy*r,t*(.044+.173*thrust));
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
          power=(1.2-k)*(.65+.35*thrust);
          oscillation=phase;
          tip=t;
        }
      `,
      fragmentShader: `
        uniform vec3 tint;
        varying float power,tip,oscillation;
        void main(){
          float hot=power*(1.-smoothstep(.05,1.,tip))*(.78+.22*cos(oscillation));
          vec3 flame=mix(mix(vec3(.04,.48,1.),tint,.64),vec3(.74,.97,1.),.81*power);
          gl_FragColor=vec4(flame,1.)*hot;
        }
      `,
    });
    super(geometry, shader);
    this.frustumCulled = false;
    this.visible = false;
    this.renderOrder = 2;
  }
}
