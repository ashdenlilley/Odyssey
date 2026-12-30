import * as T from 'three';
import { displayLight } from './projector-light.js';

// CIG face order in ship space. The camera looks towards the bow (-Z).
const angles = [0, Math.PI, -Math.PI / 2, Math.PI / 2];
const turn = 2 * Math.PI;
const halfHeight = 0.113;
const radius = 0.58;
const flare = 0.021;
const clearance = 0.028;
const cellCount = 18;
function cellFor(value) {
  return Math.min(cellCount - 1, Math.max(0, Math.floor((value + 0.5) * cellCount)));
}

// A grid of tight local boxes encloses all the original vertices. A few
// hundred boxes suffice even for capital ships with millions of vertices.
// This is constructed during the GLB bake and reused on each pose change.
export class ShipProfile {
  constructor() {
    this.bins = new Array(cellCount ** 3);
    this.boxes = [];
  }
  add({ x, y, z }) {
    const cell = cellFor(x) + cellCount * (cellFor(y) + cellCount * cellFor(z));
    const box = this.bins[cell];
    if (!box) {
      const b = (this.bins[cell] = [x, x, y, y, z, z]);
      this.boxes.push(b);
      return;
    }
    box[0] = Math.min(box[0], x);
    box[1] = Math.max(box[1], x);
    box[2] = Math.min(box[2], y);
    box[3] = Math.max(box[3], y);
    box[4] = Math.min(box[4], z);
    box[5] = Math.max(box[5], z);
  }
  fit(tilt, yaw, distance, offset, roll = 0, pitch = tilt) {
    const cy = distance * Math.sin(tilt),
      cz = distance * Math.cos(tilt);
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw);
    const cRoll = Math.cos(roll),
      sRoll = Math.sin(roll);
    // Express the freely tumbling hull in the elevated compass frame.
    const ct = Math.cos(pitch - tilt),
      st = Math.sin(pitch - tilt);
    let scale = 1;
    // Rays from the eye through each box corner must intersect both glass
    // rim planes inside their discs. Solve that quadratic for hull scale.
    // The wall flares beyond the convex hull of these two rims.
    for (const side of [-1, 1]) {
      const h = side * halfHeight,
        r = radius + side * flare - clearance;
      const u = cy - h,
        z0 = cz * h + u * offset,
        c = z0 * z0 - r * r * cy * cy;
      for (const box of this.boxes) {
        for (let i = 0; i < 8; i++) {
          const bx = box[i & 1],
            by = box[2 + ((i >> 1) & 1)],
            z = box[4 + (i >> 2)];
          // Bank about the ship's local fore-aft axis inside the shield
          // compass. Its wall stays upright for all inspection angles.
          const x = cRoll * bx - sRoll * by;
          const bank = sRoll * bx + cRoll * by;
          const depth = cos * z - sin * x;
          const y = ct * bank - st * depth;
          const px = u * (cos * x + sin * z);
          const pz = u * (st * bank + ct * depth) - cz * y;
          const a = px * px + pz * pz - r * r * y * y;
          const b = z0 * pz + r * r * cy * y;
          if ((a * scale + 2 * b) * scale + c > 0) scale = -c / (b + Math.sqrt(b * b - a * c));
        }
      }
    }
    return scale;
  }
  // Solve y*s / (1-z*s/distance) <= halfHeight for each signed corner.
  // Width is always sufficient at the default zoom on this wide display.
  fitOpen(rotation, distance, halfHeight) {
    const m = new T.Matrix4().makeRotationFromQuaternion(rotation).elements;
    let height = halfHeight;
    for (const box of this.boxes) {
      for (let i = 0; i < 8; i++) {
        const x = box[i & 1],
          y = box[2 + ((i >> 1) & 1)],
          z = box[4 + (i >> 2)];
        const up = m[1] * x + m[5] * y + m[9] * z;
        const depth = m[2] * x + m[6] * y + m[10] * z;
        height = Math.max(height, Math.abs(up) + (depth * halfHeight) / distance);
      }
    }
    return halfHeight / height;
  }
}
// The upper lip flares out, with a slight crown between the two glass edges.
// A single continuous band represents a bubble, otherwise leave small gaps.
// Coordinates on each piece are measured along the surface for the bevel.
function plates(count) {
  const span = turn / count - (count === 1 ? 0 : 0.112);
  const steps = Math.ceil(224 / count);
  const rows = 18;
  const position = [],
    surface = [],
    indices = [];
  for (let face = 0; face < count; face++) {
    for (let row = 0; row <= rows; row++) {
      const v = (2 * row) / rows - 1;
      const r = radius + flare * v + 0.018 * (1 - v * v);
      for (let col = 0; col <= steps; col++) {
        const u = col / steps - 0.5;
        const angle = angles[face] + span * u;
        const x = Math.sin(angle),
          z = -Math.cos(angle);
        // Broad, slightly squared shoulders mirror the cockpit silhouette.
        const i = position.length / 3;
        position.push(r * x * (1 + 0.15 * z * z), halfHeight * v, r * z * (1 + 0.15 * x * x));
        surface.push(span * u * radius, halfHeight * v, face);
        if (row === rows || col === steps) continue;
        const above = i + steps + 1;
        indices.push(i, above, i + 1, i + 1, above, above + 1);
      }
    }
  }
  const mesh = new T.BufferGeometry();
  mesh.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  mesh.setAttribute('surface', new T.Float32BufferAttribute(surface, 3));
  mesh.setIndex(indices);
  mesh.computeVertexNormals();
  return { mesh, width: (span * radius) / 2 };
}

function material(width, height, hull, { linearPass, emission, detail }) {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      linearPass,
      emission,
      detail,
      divisions: { value: 20 },
      hull: { value: hull },
      charges: { value: new T.Vector4() },
      wave: { value: new T.Vector4(0, 0, 0, 0) },
      fracture: { value: new T.Vector4(0, 0, 0, 0) },
      energy: { value: 1 },
      tint: { value: new T.Vector3() },
      critical: { value: new T.Vector3(1, 0.475, 0.427) },
      warning: { value: new T.Vector3(1, 0.769, 0.467) },
      halfSize: { value: new T.Vector2(0, halfHeight) },
      center: { value: new T.Vector2(width / 2, height / 2) },
    },
    vertexShader: `
      attribute vec3 surface;
      uniform vec4 charges, wave, fracture;
      varying vec3 eye, n;
      varying vec2 local;
      varying float charge, pulse, split;
      void main(){
        local=surface.xy;
        int face=int(surface.z);
        charge=charges[face];
        pulse=wave[face];
        split=fracture[face];
        vec4 p=modelViewMatrix*vec4(position,1.);
        eye=-p.xyz;
        n=normalMatrix*normal;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `
      uniform vec2 halfSize,center;
      uniform sampler2D hull;
      uniform vec3 tint,critical,warning;
      uniform float energy,emission,divisions;
      uniform bool linearPass,detail;
      ${displayLight}
      varying vec3 eye,n;
      varying vec2 local;
      varying float charge, pulse, split;
      float lobe(float position,float width){
        float f=position/width;
        return 1./(1.+f*f);
      }
      void main(){
        // Chamfer the two open ends. A single bubble has no end seam.
        vec2 inset=halfSize-abs(local);
        if(divisions>79.) inset.x=1.;
        float d=min(min(inset.x,inset.y),(inset.x+inset.y-.021)*.7071);
        float aa=max(.001,fwidth(d));
        float coverage=smoothstep(0.,aa,d);
        float bevel=1.-smoothstep(.0,.017,d);
        float rim=1.-smoothstep(0.,max(.005,aa*2.3),d);
        float inner=lobe(d-.012,max(.0009,aa*.38));
        if(charge<0. || coverage<=0.)discard;
        vec3 view=normalize(eye);
        vec3 N=normalize(n);
        if(dot(N,view)<0.) N=-N;
        float fresnel=pow(1.-clamp(dot(view,N),0.,1.),3.);
        vec3 R=reflect(-view,N);
        float vertical=local.y/halfSize.y;
        vec3 hue=charge<.505 ? critical : charge<.845 ? warning : tint;
        // Reflected light strips, a polished raised edge and a recessed
        // secondary lip give the transparent plate two distinct interfaces.
        float sx=R.x-.19*R.z;
        float soft=lobe(sx+.58,.14)+.66*lobe(sx-.70,.15);
        float strip=lobe(sx+.67,.024)+lobe(sx-.61,.016);
        float window=lobe(R.z+.71-.14*R.x,.12);
        float reflected=.19*soft+.36*fresnel+.13*window;
        if(detail) reflected+=.24*strip;
        float strength=.23+.77*charge;
        hue=sRGBTransferEOTF(vec4(hue,1.)).rgb;
        vec3 pearl=mix(hue,vec3(.89,.97,1.),.68);
        vec3 light=mix(hue,vec3(.72,.94,1.),.19);
        float flash=.5+.35*R.x+.25*R.z;
        float lip=lobe(d-.006,max(.001,aa*.42));
        float polished=rim*(.60+flash)+inner*.41+lip*.26+bevel*.22;

        // Reconstruct the instrument graticule in a displaced ray through
        // the bevel. A second, wider ray reflects the hull's normal target.
        vec3 ray=refract(-view,N,1./1.49);
        vec2 plane=gl_FragCoord.xy-center+ray.xy*(23.+24.*bevel+9.*vertical);
        vec2 grid=abs(mod(plane+16.,32.)-16.);
        float lines=1.-smoothstep(.1,1.35,min(grid.x,grid.y));
        float ring=length(plane/vec2(1.31,1.));
        float circles=lobe(ring-165.,.75)+lobe(ring-234.,.75);
        vec2 lookup=plane*(.48-.27*vertical)+ray.xy*43.+R.xy*27.;
        vec2 sampleUV=.5+lookup/(2.*center);
        vec2 blur=1.1/center;
        vec2 alt=vec2(blur.x,-blur.y);
        float ghost=0.;
        if(detail){
          vec4 image=(texture2D(hull,sampleUV-blur)+texture2D(hull,sampleUV+blur)+
                      texture2D(hull,sampleUV-alt)+texture2D(hull,sampleUV+alt))*.25;
          ghost=image.a*(.05+.10*abs(image.g-.5));
        }
        float caustic=lobe(abs(vertical)-.86+.04*R.x,.04);
        vec3 color=hue*(.110+.072*vertical)+pearl*(reflected*reflected*.96+polished*polished*1.32);
        color+=light*(.065*lines+.061*circles+ghost+caustic*.138);
        float alpha=.22+.075*vertical+.12*abs(vertical)+reflected+.49*fresnel;
        alpha+=.51*bevel+.38*rim+.19*inner+.21*caustic+.30*ghost;
        // Surface-space charge scale. Each face has equal divisions and
        // the uncharged portion stays visibly hollow, even in monochrome.
        float x=(local.x/halfSize.x*.5+.5)*divisions;
        float filled=clamp(charge*divisions-floor(x),0.,1.);
        float track=abs(local.y-halfSize.y+.029);
        float mask=1.-smoothstep(.003,.003+aa,track);
        float cells=1.-smoothstep(.30,.45,abs(fract(x)-.5));
        float ticks=cells*mask*smoothstep(.009,.023,d);
        color+=light*ticks*(.08+.77*filled);
        alpha+=.60*ticks;
        if(charge<.845){
          float hatch=abs(fract((local.x-local.y)*33.)-.5);
          float caution=(1.-smoothstep(.08,.18,hatch))*smoothstep(.036,.05,d);
          if(charge>=.505)caution*=1.-smoothstep(.054,.067,d);
          color+=hue*caution*.37;
          alpha+=.23*caution;
        }
        // The packet supplies a face, never an impact coordinate. Spread
        // loss over the full plate and sweep recharge from bottom to top.
        if(pulse>0.) {
          float band=lobe(vertical-1.15+2.3*pulse,.17);
          color+=vec3(.42,1.,.83)*(.2*pulse+.75*band);
          alpha+=.44*band;
        } else if(pulse<0.) {
          color+=vec3(1.,.32,.16)*(-pulse)*(.48+.86*polished);
          strength=max(strength,-.8*pulse);
        }
        if(split>0.) {
          // Fracture in each panel's own curved surface coordinates.
          vec2 uv=local*vec2(17.,14.);
          uv.x+=.47*uv.y;
          uv+=.14*sin(uv.yx*3.);
          vec2 cell=floor(uv);
          float side=fract(sin(dot(cell,vec2(47.1,23.6)))*3793.);
          vec2 f=fract(uv);
          float seam=abs(f.x-mix(f.y,1.-f.y,step(.5,side)));
          float crack=min(seam,min(f.y,1.-f.y));
          float edge=1.-smoothstep(.01,.065,crack);
          color+=vec3(1.,.67,.36)*split*edge;
          alpha+=edge*.6;
          strength*=mix(1.,.16+.84*step(side,split),4.*split*(1.-split));
        }
        // Premultiply naturally via normal alpha blending in the linear
        // target. The direct path needs display conversion before blending.
        color*=emission;
        float opacity=coverage*strength*energy*clamp(alpha,.15,.97);
        gl_FragColor=vec4(linearPass?color:toDisplay(vec4(color,1.)).rgb,opacity);
      }`,
  });
}

export class ShieldGlass {
  constructor(width, height, hull, optics) {
    this.material = material(width, height, hull, optics);
    this.object = new T.Mesh(new T.BufferGeometry(), this.material);
    this.object.visible = false;
    this.key = '';
  }
  update(shields, rgb) {
    const values = shields?.faces?.length ? shields.faces : [shields?.level];
    const valid = [1, 2, 4].includes(values.length) && values.some(Number.isFinite);
    const levels = values.map((v) =>
      Number.isFinite(v) ? Math.round(T.MathUtils.clamp(v, 0, 1) * 100) : -100,
    );
    const key = valid ? levels.join('/') + ':' + rgb.join() : '';
    if (key === this.key) return false;
    this.key = key;
    this.object.visible = valid;
    if (!valid) return true;
    const u = this.material.uniforms;
    if (this.count !== levels.length) {
      this.count = levels.length;
      this.object.geometry.dispose();
      const { mesh, width } = plates(this.count);
      this.object.geometry = mesh;
      u.halfSize.value.x = width;
      u.divisions.value = 80 / this.count;
    }
    u.tint.value.fromArray(rgb).multiplyScalar(1 / 255);
    for (let i = 0; i < levels.length; i++) u.charges.value.setComponent(i, levels[i] / 100);
    return true;
  }
  // Follow the local sector normal in screen space. Keep labels upright
  // and inset diagonals to leave room for the corner instrument readouts.
  labels(yaw, inverted = false) {
    if (!this.object.visible) return;
    const sectors = document.querySelectorAll('#faces .sector, .self .sector');
    for (const el of sectors) {
      const i = Number(el.dataset.index);
      const text = el.querySelector('text');
      if (!text || !Number.isInteger(i)) continue;
      const angle = this.count === 1 ? 0 : angles[i] - yaw;
      const x = Math.sin(angle),
        y = -Math.cos(angle) * (inverted && this.count !== 1 ? -1 : 1);
      const px = Math.round(x * (346 - 150 * y * y));
      let py = y * (225 - 28 * x * x) + 7;
      if (py < -120 && el.closest('.self')) {
        // Leave the two upper corners free for shield and hull readings.
        py = T.MathUtils.lerp(py, -120, T.MathUtils.smoothstep(Math.abs(px), 42, 112));
      }
      py = Math.round(py);
      const transform =
        'translate(' +
        (px - Number(text.getAttribute('x'))) +
        ' ' +
        (py - Number(text.getAttribute('y'))) +
        ')';
      if (el.getAttribute('transform') !== transform) el.setAttribute('transform', transform);
    }
  }
}
