import * as T from 'three';

// These symbols visualize a release only. The API does not report ejection
// ports, trajectories, distances, or the position of a hostile missile.
const duration = { DECOY: 1100, NOISE: 1400 };
function burst(kind) {
  const decoy = kind === 'DECOY';
  const geometry = new T.BufferGeometry();
  const count = decoy ? 8 * 108 : 620;
  const samples = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    samples[3 * i] = i;
    samples[3 * i + 1] = Math.abs(Math.sin(i * 93.231) * 31575.33) % 1;
    samples[3 * i + 2] = (i * 0.61803398875) % 1;
  }
  geometry.setAttribute('position', new T.BufferAttribute(samples, 3));
  const shader = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: T.AdditiveBlending,
    premultipliedAlpha: true,
    defines: decoy ? { DECOY: 1 } : {},
    uniforms: { time: { value: 0 } },
    vertexShader: `
      uniform float time;
      varying float glow, scale;
      varying vec2 tangent;
      void main(){
        float index=position.x;
        float strength=position.y;
        float angle=position.z*6.2831853;
        vec3 point;
        #ifdef DECOY
          // Paired flares diverge from the aft section. Older samples trail
          // the hot head, leaving a thin cooling wake behind each flare.
          float pair=floor(index/216.);
          float side=mod(floor(index/108.),2.)*2.-1.;
          float age=mod(index,108.)/107.;
          float elapsed=time*1.24-pair*.074;
          float life=elapsed-age*.36;
          vec3 launcher=vec3(side*.065,.02,.28);
          vec3 velocity=vec3(side*(.96-.16*pair),.32-.22*pair,.31+.14*pair);
          point=launcher+velocity*life+vec3(0.,-.26*life*life,.0);
          point+=vec3(cos(angle),sin(angle),0.)*.011*age*age;
          glow=step(0.,life)*(1.-smoothstep(.48,1.,elapsed))*pow(1.-age,2.);
          scale=age==0.?38.:mix(5.8,2.,age);
          tangent=vec2(1.,0.);
        #else
          // Noise blooms as an expanding volume of tumbling metallic flecks.
          float t=max(0.,time-.1*strength);
          float radius=(.095+.51*t)*sqrt((index+.5)/620.);
          vec3 scatter=vec3(cos(angle),sin(angle),2.*strength-1.);
          point=vec3(0.,.01,.30+t*.39)+radius*scatter;
          angle+=time*(strength-.5)*9.;
          tangent=vec2(cos(angle),sin(angle));
          glow=(.44+.56*pow(abs(cos(angle*2.)),6.))*(1.-smoothstep(.21,1.,time));
          scale=2.+6.*strength;
        #endif
        gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);
        gl_PointSize=scale;
      }`,
    fragmentShader: `
      varying float glow,scale;
      varying vec2 tangent;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float r=dot(p,p);
        if(r>1.||glow<.002)discard;
        #ifdef DECOY
          float hot=scale>20.?1.:0.;
          float falloff=exp(-r*(hot>.5?9.:5.));
          float core=exp(-r*92.);
          float flare=exp(-abs(p.y)*42.)*(1.-r)*hot;
          vec3 color=vec3(1.,.31,.055)*falloff+vec3(1.,.93,.66)*(core+flare*.7);
          gl_FragColor=vec4(color,max(color.r,color.g))*glow*(.6+hot*.4);
        #else
          float shard=dot(p,tangent);
          float streak=exp(-shard*shard*35.-r*2.);
          float core=exp(-r*14.);
          vec3 color=vec3(.18,.86,1.)*(streak+.25*exp(-r*3.))+core;
          gl_FragColor=vec4(color,color.b)*glow*.85;
        #endif
      }`,
  });
  const object = new T.Points(geometry, shader);
  object.frustumCulled = false;
  object.visible = false;
  object.renderOrder = 5;
  return object;
}

export class Countermeasures extends T.Group {
  constructor() {
    super();
    this.channels = { DECOY: burst('DECOY'), NOISE: burst('NOISE') };
    this.add(...Object.values(this.channels));
  }
  deploy(kind, now) {
    if (kind !== 'DECOY' && kind !== 'NOISE') return false;
    const channel = this.channels[kind];
    channel.started = now;
    channel.visible = true;
    return true;
  }
  update(now) {
    let active = false;
    for (const kind of ['DECOY', 'NOISE']) {
      const channel = this.channels[kind];
      if (!channel.visible) continue;
      const t = (now - channel.started) / duration[kind];
      channel.visible = t < 1;
      channel.material.uniforms.time.value = t;
      active ||= channel.visible;
    }
    return active;
  }
  clearBursts() {
    for (const object of this.children) object.visible = false;
  }
}
