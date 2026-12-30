import * as T from 'three';

// Filmic shoulder for the transparent SDR canvas. Scale all channels
// together so an overloaded port shield can't turn white or change hue.
export const displayLight = `
  float peak(vec3 v){return max(v.r,max(v.g,v.b));}
  vec4 toDisplay(vec4 light){
    float excess=max(0.,peak(light.rgb)-.65);
    light.rgb*=1.-excess*excess/((.35+excess)*max(.65,peak(light.rgb)));
    vec4 pixel=sRGBTransferOETF(light);
    pixel.a=clamp(max(pixel.a,peak(pixel.rgb)),0.,1.);
    return pixel;
  }
`;

const vertexShader = `
  varying vec2 st;
  void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}
`;

function screen(uniforms, fragmentShader) {
  return new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms,
    vertexShader,
    fragmentShader,
  });
}

// Reuse the same downsampling filter at each scale. The first level
// extracts only hot features. Subsequent levels diffuse their light with
// the source texture's bilinear filter, without blurring the main image.
const scatter = `
  uniform sampler2D source;
  uniform vec2 stepUV;
  uniform bool extract;
  varying vec2 st;
  vec3 readLight(vec2 uv){
    vec3 c=texture2D(source,uv).rgb;
    return extract ? c*smoothstep(.16,.56,max(c.r,max(c.g,c.b))) : c;
  }
  void main(){
    vec2 a=stepUV, b=vec2(a.x,-a.y);
    vec2 c=vec2(a.x,0.), d=vec2(0.,a.y);
    vec3 corners=readLight(st+a)+readLight(st-a)+readLight(st+b)+readLight(st-b);
    vec3 sides=readLight(st+c)+readLight(st-c)+readLight(st+d)+readLight(st-d);
    gl_FragColor=vec4(.0625*corners+.125*sides+.25*readLight(st),1.);
  }
`;
const combine = `
  uniform sampler2D image, nearGlow, farGlow, spill;
  uniform bool wide;
  varying vec2 st;
  ${displayLight}
  void main(){
    vec4 light=texture2D(image,st);
    light.rgb+=.115*texture2D(nearGlow,st).rgb+.085*texture2D(farGlow,st).rgb;
    if(wide) light.rgb+=.053*texture2D(spill,st).rgb;
    gl_FragColor=toDisplay(light);
  }
`;

export class ProjectorLight {
  constructor(renderer, width, height) {
    // Use linear half-float intermediates when renderable. On other
    // adapters the identical filter can run in a normalised 8-bit buffer.
    const hdr =
      renderer.extensions.has('EXT_color_buffer_float') ||
      renderer.extensions.has('EXT_color_buffer_half_float');
    const target = (scale) =>
      new T.WebGLRenderTarget(Math.ceil(width / scale), Math.ceil(height / scale), {
        type: hdr ? T.HalfFloatType : T.UnsignedByteType,
        depthBuffer: false,
      });
    this.image = target(1);
    this.levels = [target(2), target(4), target(8)];
    this.stepUV = new T.Vector2();
    this.blur = screen(
      { source: { value: null }, stepUV: { value: this.stepUV }, extract: { value: true } },
      scatter,
    );
    this.output = screen(
      {
        image: { value: this.image.texture },
        nearGlow: { value: this.levels[0].texture },
        farGlow: { value: this.levels[1].texture },
        spill: { value: this.levels[2].texture },
        wide: { value: false },
      },
      combine,
    );
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.blur);
    this.quad.frustumCulled = false;
  }

  draw(renderer, scene, camera, radius, wide) {
    const { image, levels, quad, blur, output } = this;
    renderer.setRenderTarget(image);
    renderer.render(scene, camera);
    quad.material = blur;
    const spacing = T.MathUtils.clamp(radius / 10, 0.6, 1.55);
    for (let i = 0; i < (wide ? 3 : 2); i++) {
      const source = i ? levels[i - 1] : image;
      blur.uniforms.source.value = source.texture;
      blur.uniforms.extract.value = i === 0;
      const step = i ? 1.55 * spacing : 1;
      this.stepUV.set(step / source.width, step / source.height);
      renderer.setRenderTarget(levels[i]);
      renderer.render(quad, camera);
    }
    output.uniforms.wide.value = wide;
    output.uniforms.spill.value = levels[wide ? 2 : 1].texture;
    quad.material = output;
    renderer.setRenderTarget(null);
    renderer.render(quad, camera);
  }
}
