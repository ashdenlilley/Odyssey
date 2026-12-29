import * as T from 'three';

const W = 1120,
  H = 538;
const labels = { side: '0° PROFILE', top: '90° TOP' };

// Decorative cartographic colours, never a reading of the terrain or of
// landing safety. Prefer the closest known place in the actor's hierarchy.
const surfaces = [
  [/microtech|newbabbage/, 0x83ddff],
  [/hurston|lorville/, 0xffac6b],
  [/crusader|orison/, 0xffafd8],
  [/arccorp|area18/, 0xad9cff],
  [/daymar|calliope/, 0xffd497],
  [/yela|lyria|euterpe/, 0xa7baff],
  [/cellin|wala|clio/, 0x69efdb],
  [/aberdeen|^ita$|magda/, 0xecbc70],
  [/pyro|ruinstation/, 0xff8651],
  [/stanton/, 0xa4cbf6],
];
export function groundPalette(location) {
  const places = [...(location?.hierarchy || [])].reverse();
  if (location?.jurisdiction) places.push(location.jurisdiction);
  const name = places.find((p) => p?.display_name)?.display_name || '';
  for (const place of places) {
    for (const field of [place?.display_name, place?.id]) {
      if (!field) continue;
      const id = String(field)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
      const known = surfaces.find(([pattern]) => pattern.test(id));
      if (known) return { name, color: known[1] };
    }
  }
  // A stable tint keeps other locations distinguishable without guessing
  // what kind of ground the ship is approaching.
  const key = places.find((p) => p?.id)?.id || name;
  if (!key) return { name: '', color: 0x9eb6cb };
  const n = Array.from(String(key)).reduce((v, c) => (v * 31 + c.codePointAt(0)) >>> 0, 0);
  return { name, color: new T.Color().setHSL((n % 360) / 360, 0.8, 0.7).getHex(T.LinearSRGBColorSpace) };
}

const marks = [0, 2, 5, 10, 20, 50, 100, 200, 350, 600];
// A logarithmic ruler devotes the lower two thirds to the last 100 m.
export function heightIndex(meters) {
  if (!Number.isFinite(meters) || meters < 0) return null;
  return Math.min(1, Math.log1p(meters / 4) / Math.log1p(600 / 4));
}

// Fit an entire revolution at the current camera elevation. Fitting the
// current silhouette alone would make a long ship swell nose-on, and move
// its contact point relative to the reference plane as it turns.
function framing(kind, width, profile, hasHeight, left, yaw, elevation) {
  const quarter = kind === 'perspective',
    side = kind === 'side';
  const rotation = new T.Euler(
    side ? 0 : quarter ? elevation : Math.PI / 2,
    yaw + (side ? -Math.PI / 2 : quarter ? -Math.PI / 4 : 0),
  );
  const distance = 8.8;
  const sin = Math.sin(rotation.x),
    cos = Math.cos(rotation.x);
  let extent = 0,
    lower = Infinity,
    upper = -Infinity;
  // Every occupied cell sweeps a thin annulus about Y. The extremal
  // projected heights occur at its nearest and farthest points.
  for (const b of profile.boxes) {
    const r = Math.hypot(Math.max(-b[0], b[1]), Math.max(-b[4], b[5]));
    for (let j = 2; j <= 3; j++) {
      const depth = distance - b[j] * sin;
      const scale = quarter ? distance / Math.sqrt(depth * depth - (r * cos) ** 2) : 1;
      extent = Math.max(extent, r * scale);
      lower = Math.min(lower, (b[j] * cos - r * sin) * (quarter ? distance / (depth - r * cos) : 1));
      upper = Math.max(upper, (b[j] * cos + r * sin) * (quarter ? distance / (depth + r * cos) : 1));
    }
  }
  const span = upper - lower;
  const inset = left && hasHeight ? 76 : 0;
  const available = width - inset;
  const maxH = !hasHeight ? 390 : side ? 218 : quarter ? 310 : 385;
  const scale = Math.min((available * (side ? 0.8 : 0.83)) / (2 * extent), maxH / span);
  const cx = width * 0.5 + inset * 0.5;
  const cy = !hasHeight ? 255 : side ? 238 + scale * span * 0.5 : quarter ? 306 : 262;
  const camera = quarter
    ? new T.PerspectiveCamera(
        T.MathUtils.radToDeg(2 * Math.atan(H / (2 * scale * distance))),
        width / H,
        5.6,
        13,
      )
    : new T.OrthographicCamera(
        -width / (2 * scale),
        width / (2 * scale),
        H / (2 * scale),
        -H / (2 * scale),
        5.6,
        13,
      );
  camera.position.z = distance;
  camera.setViewOffset(width, H, width * 0.5 - cx, cy - H * 0.5 - scale * (upper + lower) * 0.5, width, H);
  return { camera, rotation };
}

function graphics() {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const overlay = new T.CanvasTexture(canvas);
  overlay.generateMipmaps = false;
  overlay.minFilter = T.LinearFilter;
  return overlay;
}

function letter(overlay, modes, hasHeight, angle, name) {
  const ctx = overlay.image.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  const line = (x, y, u, v, power = 1) => {
    ctx.strokeStyle = 'rgba(255,255,255,' + power + ')';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 0.5, y + 0.5);
    ctx.lineTo(u + 0.5, v + 0.5);
    ctx.stroke();
  };
  if (modes.length > 1) line(W * 0.5, 48, W * 0.5, H - 48, 0.3);
  ctx.textAlign = 'left';
  for (const [i, kind] of modes.entries()) {
    const x = (W / modes.length) * i + 25;
    ctx.fillStyle = '#fff';
    ctx.font = '650 18px Oxanium, sans-serif';
    ctx.letterSpacing = '1.8px';
    ctx.fillText(labels[kind] || angle + '° PERSPECTIVE', x + 31, 35);
    line(x, 28, x + 19, 28);
    line(x, 32, x + 12, 32, 0.55);
  }
  if (hasHeight && name) {
    ctx.textAlign = 'right';
    ctx.font = '600 16px Oxanium, sans-serif';
    ctx.letterSpacing = '1.2px';
    ctx.fillStyle = '#fff';
    let text = name.toUpperCase().slice(0, 50);
    while (ctx.measureText(text).width > 240) text = text.slice(0, -1);
    ctx.fillText(text + (text.length < name.length ? '…' : ''), W - 26, 35);
  }
  if (hasHeight) {
    ctx.textAlign = 'right';
    ctx.font = '650 15px Oxanium, sans-serif';
    ctx.letterSpacing = '0px';
    ctx.fillStyle = '#fff';
    ctx.fillText('M', 52, 73);
    for (const h of marks) {
      const y = Math.round(475 - heightIndex(h) * 376);
      ctx.fillText(h === 600 ? '600+' : h, 51, y + 5);
      line(60, y, 74, y, 0.86);
    }
    for (let i = 0; i <= 80; i++) {
      const y = Math.round(475 - (i * 376) / 80);
      line(68, y, 74, y, 0.45);
    }
    line(75, 99, 75, 475, 0.36);
  }
  overlay.needsUpdate = true;
}

// Reproject a reference grid into the view ray. The table and the mirrored
// underside move with radar height. Neither represents a detected pad,
// terrain slope, landing gear clearance or a collision prediction.
function instrument(ship, overlay) {
  return new T.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    uniforms: {
      craft: { value: ship.texture },
      overlay: { value: overlay },
      height: { value: -1 },
      mode: { value: 0 },
      hue: { value: new T.Vector3() },
      terrain: { value: new T.Vector3() },
      elevation: { value: 0.7071068 },
    },
    vertexShader: `
      varying vec2 st;
      void main(){ st=uv; gl_Position=vec4(position.xy,0.,1.); }
    `,
    fragmentShader: `
      uniform sampler2D craft,overlay;
      uniform float height;
      uniform int mode;
      uniform vec3 hue,terrain;
      uniform float elevation;
      varying vec2 st;
      float pulse(float x,float width){
        x/=width;
        return 1./(1.+x*x);
      }
      float lattice(vec2 p){
        vec2 d=abs(fract(p+.5)-.5)/max(fwidth(p),vec2(.00001));
        return 1.-smoothstep(.05,1.05,min(d.x,d.y));
      }
      vec3 table(vec2 screen, vec2 pos, float w, bool side, bool plan){
        float base=side?238.:mix(180.,259.,smoothstep(.25,.71,elevation));
        float ground=plan?262.:mix(base,side?78.:mix(60.,109.,smoothstep(.25,.71,elevation)),height);
        vec2 p=pos-vec2(0.,ground);
        float angle=side?.155:plan?1.:elevation;
        float slope=side?1./240.:plan?0.:1./710.;
        float perspective=max(.22,1.-p.y*slope);
        vec2 field=vec2(p.x,p.y/angle)/perspective;
        float radius=side?w*.41:plan?min(232.,w*.39)*mix(1.,.72,height):min(w*.42,324.);
        float aspect=side?1.26:plan?1.:1.27;
        vec2 local=field*vec2(1.,aspect);
        float rho=length(local);
        float d=rho-radius;
        float dd=max(fwidth(rho),1.);
        float theta=atan(local.y,local.x);
        float screenMask=smoothstep(0.,30.,screen.y)*smoothstep(0.,28.,538.-screen.y);
        float soft=(1.-smoothstep(.62,1.48,rho/radius));
        float fade=soft*screenMask;
        float tick=abs(fract(theta*22.918312+.5)-.5);
        float notch=abs(fract(theta*1.909859+.5)-.5);
        float ticks=(1.-smoothstep(.027,.106,tick))*(1.-smoothstep(4.,7.,abs(d+13.)));
        float beacon=1.-smoothstep(.044,.061,notch);
        float rim=pulse(d/dd,.72)+.48*pulse((d+5.)/dd,.64);
        float lip=pulse((d+18.)/dd,.64)*(.3+.7*beacon);
        float streak=pulse(d/dd,6.);
        float glass=(rim*.79+lip*.78+streak*.16+ticks*.32)*(.62+.4*beacon);
        // The near lip has thickness and a narrow, brighter return.
        if(!plan){
          float lower=length(vec2(local.x,(p.y+9.)*aspect/(angle*perspective)))-radius;
          glass+=smoothstep(.0,20.,-p.y)*(.34*pulse(lower/dd,.82)+.08*pulse((lower+d)/(2.*dd),4.));
        }
        float radial=pulse((rho-.63*radius)/dd,.76)+.76*pulse((rho-.32*radius)/dd,.6);
        float spacing=side?42.:32.;
        float grid=lattice(field/spacing);
        float fine=lattice(field/(spacing*.25));
        vec2 dots=abs(fract(field/spacing+.5)-.5);
        float nodes=1.-smoothstep(.01,.055,length(dots));
        float axis=1.-smoothstep(.3,1.65,min(abs(p.x),abs(p.y)));
        float bed=(.08+.065*grid+.035*fine+.16*nodes+.17*radial+.17*axis)*fade;
        float edge=(1.-smoothstep(.88,.98,abs(pos.x)/(w*.5)));
        vec3 ice=mix(terrain,vec3(.93,.98,1.),.24);
        vec3 result=(bed*terrain+glass*ice*screenMask)*edge;
        if(!plan){
          vec2 mirrorUV=vec2(st.x,(ground-1.28*p.y)/538.);
          vec4 reflection=texture2D(craft,mirrorUV);
          result+=reflection.rgb*.21*soft*smoothstep(.0,8.,-p.y)*(1.-height);
          float fall=1.-smoothstep(0.,1.,abs(p.x)/(radius*.8));
          float beam=fall*max(0.,1.-abs(p.y-35.)/155.)*.095;
          float line=1.-smoothstep(.3,1.55,abs(p.y));
          result+=terrain*beam+ice*line*.28*edge;
          // Short dotted witness lines measure the projected gap. On
          // touchdown the chevrons meet without claiming a gear state.
          float span=abs(pos.x)-w*.442;
          float gap=base-ground;
          float endpoint=min(abs(p.y),abs(p.y-gap));
          float baseline=(1.-smoothstep(.3,1.5,endpoint))*(1.-smoothstep(7.,9.,abs(span)));
          float drop=(1.-smoothstep(.25,1.3,abs(span)))*step(0.,p.y)*step(p.y,gap);
          float dash=smoothstep(.3,.7,sin(screen.y*.9));
          float pointer=(1.-smoothstep(.5,2.,abs(abs(span)-p.y)))*(1.-smoothstep(3.,6.,abs(p.y)));
          result+=ice*(.48*baseline+.65*drop*dash+.72*pointer);
          result+=terrain*.24*pulse(span,6.)*pulse(p.y,5.);
        }
        return result;
      }
      void main(){
        vec2 screen=st*vec2(1120.,538.);
        float width=mode==3?560.:1120.;
        bool left=screen.x<width;
        bool side=mode==0||(mode==3&&left);
        bool plan=mode==2;
        float offset=(left&&height>=0.)?38.:0.;
        vec2 pos=vec2(mod(screen.x,width)-width*.5-offset,screen.y);
        vec3 color=vec3(0.);
        if(height>=0.){
          color=table(screen,pos,width-2.*offset,side,plan);
          color*=smoothstep(76.,126.,screen.x);
          float sy=63.+height*376.;
          float x=screen.x-77.;
          float y=abs(screen.y-sy);
          float triangle=step(.0,x)*step(x,13.)*(1.-smoothstep(x*.60,x*.60+1.,y));
          float rail=step(63.,screen.y)*step(screen.y,sy)*(1.-smoothstep(.5,1.6,abs(x)));
          color+=mix(hue,vec3(.9,1.,1.),.74)*(triangle+rail*.68);
          color+=hue*pulse(x,4.)*pulse(y,6.);
        }
        vec4 ship=texture2D(craft,st);
        color=color*(1.-ship.a*.78)+ship.rgb;
        float text=texture2D(overlay,st).a;
        vec3 type=screen.x>820. && screen.y>490. ? terrain : mix(hue,vec3(.95,1.,1.),.7);
        color=mix(color,type,text);
        gl_FragColor=vec4(color,max(ship.a,max(color.r,max(color.g,color.b))));
      } `,
  });
}

export class LandingProjection {
  constructor() {
    this.target = new T.WebGLRenderTarget(W, H, { depthBuffer: false });
    this.overlay = graphics();
    this.material = instrument(this.target, this.overlay);
    this.scene = new T.Scene();
    this.scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), this.material));
    this.camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
    this.camera.position.z = 1;
  }
  request(mode, meters, now, reduced, location) {
    const place = groundPalette(location);
    const changed = this.place?.color !== place.color || this.place?.name !== place.name;
    this.place = place;
    const index = heightIndex(meters);
    if (mode === this.mode && this.targetHeight === index) return changed;
    const interpolate =
      this.mode === mode && this.targetHeight != null && index != null && now - this.at < 500 && !reduced;
    this.origin = interpolate ? this.level(now) : index;
    this.targetHeight = index;
    this.duration = interpolate ? T.MathUtils.clamp(now - this.at, 42, 150) : 0;
    this.at = now;
    this.mode = mode;
    return true;
  }
  level(now) {
    if (!this.duration) return this.targetHeight;
    return T.MathUtils.lerp(this.origin, this.targetHeight, Math.min(1, (now - this.at) / this.duration));
  }
  draw(holo, now) {
    const { engine, ship, profile, shader } = holo;
    const modes = this.mode === 'dual' ? ['side', 'perspective'] : [this.mode];
    const width = W / modes.length;
    const elevation = Math.PI / 4 + holo.landTilt;
    const angle = Math.round(T.MathUtils.radToDeg(elevation));
    const letters = JSON.stringify([
      this.mode,
      this.targetHeight != null,
      angle,
      this.place.name,
      this.place.color,
    ]);
    const key = [this.mode, this.targetHeight != null, holo.tint, holo.landYaw, elevation].join(':');
    const level = this.level(now) ?? -1;
    const updated = key !== this.key || this.ship !== ship;
    const moving = this.duration > 0 && now - this.at < this.duration;
    if (!updated && this.letters === letters && level === this.material.uniforms.height.value) return moving;
    if (this.letters !== letters) {
      this.letters = letters;
      letter(this.overlay, modes, this.targetHeight != null, angle, this.place.name);
      const rgb = this.place.color;
      this.material.uniforms.terrain.value
        .set(rgb >> 16, (rgb >> 8) & 255, rgb & 255)
        .multiplyScalar(1 / 255);
    }
    if (updated) {
      this.key = key;
      this.ship = ship;
      this.material.uniforms.elevation.value = Math.sin(elevation);
      this.material.uniforms.mode.value = ['side', 'perspective', 'top', 'dual'].indexOf(this.mode);
      this.material.uniforms.hue.value.copy(shader.uniforms.hue.value);
      // Cache the shaded ship once per view. During a descent only the
      // inexpensive table quad needs updating, including in dual view.
      if (holo.canvas.width !== W || holo.canvas.height !== H) engine.setSize(W, H, false);
      holo.resizeTarget(width, H);
      this.target.scissorTest = true;
      for (const [i, kind] of modes.entries()) {
        this.target.viewport.set(i * width, 0, width, H);
        this.target.scissor.copy(this.target.viewport);
        if (ship) {
          const { camera, rotation } = framing(
            kind,
            width,
            profile,
            this.targetHeight != null,
            i === 0,
            holo.landYaw,
            elevation,
          );
          holo.capture(this.target, camera, rotation);
        } else {
          engine.setRenderTarget(this.target);
          engine.clear();
        }
      }
      engine.setRenderTarget(null);
    }
    this.material.uniforms.height.value = level;
    engine.render(this.scene, this.camera);
    return moving;
  }
  invalidate() {
    this.duration = 0;
    this.at = -Infinity;
    this.key = null;
    this.ship = null;
  }
}
