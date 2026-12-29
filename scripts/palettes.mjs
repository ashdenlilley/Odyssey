import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { identify, makers, themeFor, themes } from '../web/data.js';

const css = (await readFile(new URL('../web/style.css', import.meta.url), 'utf8')).replace(/['"]/g, '');
assert.equal(themes.length, 19);
for (const [prefix, brand] of Object.entries(makers)) {
  const id = prefix === 'xnaa' ? 'xian' : prefix;
  assert.equal(themeFor(prefix.toUpperCase() + '_Test'), id);
  assert.equal(themeFor(null, brand), id);
  assert.ok(css.includes('[data-swatch=' + id + ']'), brand + ' swatch');
  if (id !== 'orig') assert.ok(css.includes('#deck[data-theme=' + id + ']'), brand + ' deck rule');
}
assert.equal(themeFor('', 'Roberts Space Industries'), 'rsi');
assert.equal(themeFor('', 'Musashi Industrial and Starflight Concern'), 'misc');
assert.equal(themeFor('', 'unknown'), 'mono');
assert.equal(
  identify({ manufacturer: 'Aopoa', name: 'San’tok.yāi' }, ['xian_nox', 'xnaa_santokyai']),
  'xnaa_santokyai',
);
console.log(
  'Automatic selection and swatch rules cover',
  Object.keys(makers).length,
  'ship prefixes and',
  themes.length,
  'manufacturer palettes.',
);
