import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { bakeShip } from './hologram.js';
import { anatomy } from './anatomy.js';

// Optional static, posed, self-contained GLB. No remote textures or buffers.
async function localPilot() {
  const response = await fetch('/models/pilot.glb');
  if (!response.ok) throw Error('No pilot model');
  const manager = new T.LoadingManager().setURLModifier((url) => {
    if (!/^(blob:|data:)/.test(url)) throw Error('External model resources disabled');
    return url;
  });
  const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
  return (await loader.parseAsync(await response.arrayBuffer(), '')).scene;
}

const W = 432,
  H = 576;

// One supersampled image stores cortical brightness, soft tissue density and
// the glass rim in separate channels. Max blending keeps the internal scan
// visible through the surface, avoiding a sort per joint during rotation.
function scanMaterial(layer) {
  return new T.ShaderMaterial({
    defines: { [layer]: 1 },
    side: T.DoubleSide,
    forceSinglePass: true,
    transparent: layer === 'SHELL',
    depthTest: layer !== 'SHELL',
    depthWrite: layer !== 'SHELL',
    blending: layer === 'SHELL' ? T.CustomBlending : T.NoBlending,
    blendEquation: T.MaxEquation,
    blendSrc: T.OneFactor,
    blendDst: T.OneFactor,
    vertexShader: `
      varying vec3 n, model;
      varying float z;
      void main(){
        vec4 point = modelViewMatrix * vec4(position,1.);
        n = normalMatrix * normal;
        model = position;
        z = point.z + 3.;
        gl_Position = projectionMatrix * point;
      }`,
    fragmentShader: `
      varying vec3 n, model;
      varying float z;
      void main(){
        vec3 v = normalize(n);
        if (v.z < 0.) v = -v;
        float rim = 1. - v.z;
        float light = max(0., dot(v, normalize(vec3(-.58,.72,.41))));
        float gloss = pow(light, 12.);
        #ifdef BONE
          float depth = clamp(.82 + 3.7*z, .5, 1.);
          float density = .255 + .235*light + .5*rim*rim + .29*gloss;
          // Thin orbital walls and nasal aperture absorb less than dense cortical bone.
          vec2 orbit = (vec2(abs(model.x),model.y)-vec2(3.23,169.5))/vec2(2.04,1.88);
          vec2 nose = (model.xy-vec2(0.,167.15))/vec2(.95,1.45);
          float cavity = min(dot(orbit,orbit),dot(nose,nose));
          density *= 1. - .92*smoothstep(1.,3.1,model.z)*(1.-smoothstep(.52,1.28,cavity));
          gl_FragColor = vec4(depth*density,0.,0.,1.);
        #elif defined(CUSTOM)
          gl_FragColor = vec4(.14 + .29*light + .4*gloss, .06 + .25*rim, .54*rim*rim, 1.);
        #else
          float density = .036 + .10*light + .084*gloss + .14*rim;
          gl_FragColor = vec4(0., density, .69*rim*rim, 1.);
        #endif
      }`,
  });
}

function scanner(buffer) {
  return new T.ShaderMaterial({
    uniforms: {
      image: { value: buffer.texture },
      damage: { value: 0 },
      hue: { value: new T.Vector3() },
    },
    vertexShader: `
      varying vec2 coord;
      void main() {
        coord = uv;
        gl_Position = vec4(position.xy,0.,1.);
      }`,
    fragmentShader: `
      uniform sampler2D image;
      uniform float damage;
      uniform vec3 hue;
      varying vec2 coord;

      vec3 diagonal(vec2 d) {
        return .25 * (texture2D(image,coord+d).rgb + texture2D(image,coord-d).rgb +
          texture2D(image,coord+vec2(d.x,-d.y)).rgb + texture2D(image,coord+vec2(-d.x,d.y)).rgb);
      }
      float ring(vec2 p, float r, float occupied) {
        vec2 q = p / vec2(r, .085*r);
        float side = length(q);
        float distance = abs(side-1.) * r / (1. + 10.7 * abs(q.y));
        float ink = 1. - smoothstep(.14, .94, distance);
        float front = 1. - smoothstep(-.55,.45,q.y);
        float opacity = mix(.18,.33,front) * mix(1.,.16+.2*front,occupied);
        return ink * opacity;
      }
      void main() {
        vec2 pixel = vec2(1./432.,1./576.);
        vec2 p = (coord-.5)/pixel;
        vec3 scan = texture2D(image,coord).rgb;
        vec3 nearScan = diagonal(pixel*.58);
        vec3 bloom = .64 * diagonal(pixel*1.4) + .36 * diagonal(pixel*3.2);
        float body = smoothstep(.001,.031,scan.g);
        float cortex = scan.r + .69 * max(0.,scan.r-nearScan.r);
        float surface = scan.g + scan.b;
        float edge = abs(scan.g+scan.b-nearScan.g-nearScan.b);
        float haze = dot(bloom,vec3(.21,.28,.34));
        float trace = ring(p-vec2(0.,133.),123.,body) + ring(p+vec2(0.,115.),92.,body);
        vec3 ice = mix(vec3(.39,.78,1.), normalize(hue+vec3(.01)),.1);
        vec3 tint = mix(ice,vec3(1.,.56,.19),smoothstep(.01,.48,damage));
        tint = mix(tint,vec3(1.,.17,.115),smoothstep(.48,.77,damage));
        vec3 bone = mix(vec3(.78,.92,1.),tint,.30 + .42*damage);
        vec3 glass = mix(vec3(.20,.51,.97),tint,.45 + .55*damage);
        vec3 color = bone*cortex + glass*(surface+.59*edge) + tint*(haze+trace);
        color += .15*tint*body*damage;
        color *= .971 + .029*cos(p.y*2.52);
        float alpha = clamp(max(color.r,max(color.g,color.b)) + .28*body,0.,1.);
        gl_FragColor = vec4(color,alpha);
      }`,
  });
}

export class Pilot {
  constructor(canvas, warn) {
    this.canvas = canvas;
    this.warn = warn;
    this.yaw = 0;
  }
  async init(custom) {
    try {
      const engine = (this.engine = new T.WebGLRenderer({ canvas: this.canvas, alpha: true }));
      engine.setSize(W, H, false);
      this.canvas.addEventListener('webglcontextrestored', () => this.draw());
      const camera = (this.camera = new T.OrthographicCamera(-0.393, 0.393, 0.524, -0.524, 0.1, 6));
      camera.position.z = 3;
      this.scene = new T.Scene();
      this.output = new T.Scene();
      this.buffer = new T.WebGLRenderTarget(W * 2, H * 2);
      this.shader = scanner(this.buffer);
      this.output.add(new T.Mesh(new T.PlaneGeometry(2, 2), this.shader));
      if (custom) {
        try {
          const mesh = await bakeShip(await localPilot(), new AbortController().signal);
          mesh.geometry.computeBoundingBox();
          const bounds = mesh.geometry.boundingBox.getSize(new T.Vector3());
          mesh.scale.setScalar(Math.min(1, 0.74 / Math.hypot(bounds.x, bounds.z)));
          mesh.material = scanMaterial('CUSTOM');
          this.scene.add(mesh);
        } catch {
          this.warn('Cannot read pilot.glb · Using built-in anatomy');
        }
      }
      const source = this.scene.children.length ? 'custom' : 'anatomy';
      if (source === 'anatomy') {
        const { skin, bone } = anatomy();
        const body = new T.Group();
        body.scale.setScalar(1 / 182);
        body.position.y = -0.5;
        body.add(new T.Mesh(bone, scanMaterial('BONE')), new T.Mesh(skin, scanMaterial('SHELL')));
        this.scene.add(body);
      }
      this.drag();
      this.draw();
      this.canvas.dataset.loaded = source;
    } catch (e) {
      this.canvas.dataset.loaded = 'error';
      this.warn('Pilot hologram unavailable');
      console.error(e);
    }
  }
  set(custom, tint, health = null) {
    const damage = Number.isFinite(health) ? 1 - T.MathUtils.clamp(health, 0, 1) : 0;
    if (this.tint === tint && this.damage === damage) return;
    this.tint = tint;
    this.damage = damage;
    if (!this.loading) this.loading = this.init(custom);
    else this.draw();
  }
  draw() {
    if (this.scheduled || !this.scene?.children.length) return;
    this.scheduled = requestAnimationFrame(() => {
      this.scheduled = null;
      this.scene.rotation.y = this.yaw;
      this.shader.uniforms.hue.value.fromArray(this.tint).multiplyScalar(1 / 255);
      this.shader.uniforms.damage.value = this.damage;
      this.engine.setRenderTarget(this.buffer);
      this.engine.render(this.scene, this.camera);
      this.engine.setRenderTarget(null);
      this.engine.render(this.output, this.camera);
    });
  }
  reset() {
    this.yaw = 0;
    this.draw();
  }
  drag() {
    const canvas = this.canvas;
    let start,
      prevTap = -Infinity;
    canvas.onpointerdown = (e) => {
      if (start) return;
      if (e.isTrusted) canvas.setPointerCapture(e.pointerId);
      start = { x: e.clientX, angle: this.yaw, id: e.pointerId };
    };
    canvas.onpointermove = (e) => {
      if (!start || start.id !== e.pointerId) return;
      this.yaw = start.angle + (e.clientX - start.x) * 0.012;
      this.draw();
    };
    canvas.onpointerup = (e) => {
      if (start?.id !== e.pointerId) return;
      if (Math.abs(e.clientX - start.x) < 5) {
        if (performance.now() - prevTap < 330) this.reset();
        prevTap = performance.now();
      }
      start = null;
    };
    canvas.onpointercancel = () => {
      start = null;
    };
  }
}
