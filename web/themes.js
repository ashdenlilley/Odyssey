// The review's six colours are approximations. Never derive caution or
// failure from a manufacturer's accent (e.g. Mirai magenta or Origin gold).
const status = { warn: '#ffc477', danger: '#ff796d', safe: '#72e5c3', offline: '#8e9ca8' };
const rgb = (hex) =>
  hex
    .slice(1)
    .match(/../g)
    .map((n) => parseInt(n, 16));
function preset(
  palette,
  family,
  display,
  cut,
  radius,
  grid,
  tempo,
  emission,
  bloom,
  reflect,
  ambient,
  texture,
  semantic = {},
) {
  const [background, face, secondary, primary, highlight, accent] = palette.split(' ').map((x) => '#' + x);
  return Object.freeze({
    background,
    face,
    secondary,
    primary,
    highlight,
    accent,
    family,
    display,
    cut,
    radius,
    grid,
    tempo,
    emission,
    bloom,
    reflect,
    ambient,
    texture,
    semantic: { ...status, ...semantic },
  });
}
// prettier-ignore
export const presets={
  //                               housing   label    cut radius grid ms    light spread reflection spill grain
  orig:preset('0C1016 232B36 5C7185 B4DFFF F3F8FF D9B77A','precision','Exo',14,6,50,170,.82,12,.13,.085,.036),
  aegs:preset('060D17 10263B 28678C 43C8F4 C7F3FF FF4565','military','Rajdhani',11,3,32,95,1,10,.085,.12,.051),
  anvl:preset('06110F 102A25 286A57 43DDB0 C3FFE6 FF4D53','military','Oxanium',18,3,40,105,.95,9,.07,.10,.054),
  rsi:preset('050D15 10283B 164C69 13C9F4 9DF5FF FF527D','precision','Rajdhani',12,4,28,125,1,12,.11,.145,.048),
  drak:preset('130D06 2B1C0C 85501D FF942E FFE0A2 F44832','crt','Rajdhani',5,5,78,72,1.14,15,.04,.13,.124),
  misc:preset('0B1415 1B3031 416E70 78C9C2 DFEFE7 EBB957','industrial','Exo',8,4,48,140,.9,9,.075,.10,.06),
  crus:preset('080F1D 142942 32628C 63B9F6 E0F3FF FF665C','precision','Exo',16,7,52,160,.95,11,.13,.11,.039),
  argo:preset('141108 2A2415 806722 FF761C FFDA4F FF4336','industrial','Rajdhani',14,2,40,96,1.06,10,.065,.14,.084),
  banu:preset('101B18 24382D 527D65 E0BD67 FFF1BD 74E8D3','organic','Exo',20,9,54,185,.94,15,.12,.11,.042),
  cnou:preset('13120D 2B291C 736333 E6B943 FFF0B5 F16B3C','industrial','Oxanium',10,4,42,120,.94,10,.065,.085,.07),
  grin:preset('121211 2D2B20 75652A F4CA35 FFF0A7 F57032','industrial','Rajdhani',12,2,34,98,1,9,.06,.12,.078),
  espr:preset('15090F 2C1421 753443 F34E69 FFD0D9 FFAB52','swept','Exo',16,4,46,150,1.08,13,.095,.13,.06,{danger:'#ff9673'}),
  gama:preset('100C20 231C3F 535086 A18BFF C8F8F5 55DCCB','organic','Oxanium',18,8,52,182,1,13,.13,.12,.05),
  glsn:preset('151410 2A2820 6D6543 C0AA6C EEE0B3 EC7250','crt','Rajdhani',4,3,60,106,1.08,12,.05,.10,.112),
  krig:preset('101715 2C3935 5F8276 9CE3C0 F0EEE2 E5A760','precision','Exo',8,6,37,136,.88,10,.10,.09,.045),
  mrai:preset('080923 141348 3535A0 56CDFF C7E5FF ED43C5','swept','Oxanium',20,4,32,90,1.14,14,.14,.16,.045),
  tmbl:preset('10140D 252C1D 626F40 ACCA6B E6F2B9 ED6242','military','Rajdhani',10,2,32,86,.95,8,.06,.085,.083),
  xian:preset('071611 14332A 306F58 74E8AC C5FFDF E6C75B','organic','Oxanium',22,9,56,188,.91,14,.13,.11,.05),
  // Preserve the two Odyssey-specific fallbacks outside the supplied library.
  vncl:preset('140809 2d1417 863e41 ff655c fff1e5 ffcc6e','swept','Rajdhani',19,2,38,86,1.04,11,.06,.11,.069),
  mono:preset('090c10 1b232d 55626f b3c7d8 f7fafc 74e8dd','precision','Oxanium',10,5,44,130,.83,9,.09,.08,.04)
};

export function swatch(id) {
  return rgb(presets[id].primary).join(' ');
}

// Shared by the operational deck and the isolated demo instruments. No
// stylesheet reads, and no writes on the telemetry path for unchanged themes.
export function applyTheme(el, id) {
  const p = presets[id] || presets.mono;
  el.dataset.theme = id;
  el.dataset.family = p.family;
  const props = {
    background: p.background,
    face: p.face,
    secondary: p.secondary,
    primary: p.primary,
    highlight: p.highlight,
    accent: p.accent,
    ...p.semantic,
    rgb: rgb(p.primary).join(' '),
    holo: rgb(p.primary).join(' '),
    'warning-rgb': rgb(p.semantic.warn).join(' '),
    'critical-rgb': rgb(p.semantic.danger).join(' '),
    display: p.display,
    number: p.family === 'crt' ? 'Rajdhani' : 'Oxanium',
    cut: p.cut + 'px',
    radius: p.radius + 'px',
    grid: p.grid + 'px',
    tempo: p.tempo + 'ms',
    emission: p.emission,
    bloom: p.bloom + 'px',
    reflect: p.reflect,
    ambient: p.ambient,
    texture: p.texture,
  };
  for (const [name, value] of Object.entries(props)) el.style.setProperty('--' + name, value);
  return { ...p, tint: rgb(p.primary), hot: rgb(p.semantic.danger), low: rgb(p.semantic.warn) };
}
