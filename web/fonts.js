import oxanium from '@fontsource-variable/oxanium/files/oxanium-latin-wght-normal.woff2';
import exo from '@fontsource-variable/exo-2/files/exo-2-latin-wght-normal.woff2';
import rajdhani from '@fontsource/rajdhani/files/rajdhani-latin-700-normal.woff2';

for (const [family, url, weight] of [
  ['Oxanium', oxanium, '200 800'],
  ['Exo', exo, '100 900'],
  ['Rajdhani', rajdhani, '700'],
]) {
  const font = new FontFace(family, 'url(' + url + ')', { weight });
  document.fonts.add(font);
  font.load();
}
