import assert from 'node:assert/strict';
import { presets, swatch, applyTheme } from '../web/themes.js';
import { identify, makers, themeFor, themes } from '../web/data.js';

assert.equal(themes.length, 19);
for (const [prefix, brand] of Object.entries(makers)) {
  const id = prefix === 'xnaa' ? 'xian' : prefix;
  assert.equal(themeFor(prefix.toUpperCase() + '_Test'), id);
  assert.equal(themeFor(null, brand), id);
  const p = presets[id];
  assert.ok(p, brand + ' preset');
  for (const colour of [
    p.background,
    p.face,
    p.secondary,
    p.primary,
    p.highlight,
    p.accent,
    ...Object.values(p.semantic),
  ])
    assert.match(colour, /^#[0-9a-f]{6}$/i);
  const output = new Map(),
    el = { dataset: {}, style: { setProperty: (k, v) => output.set(k, v) } };
  applyTheme(el, id);
  assert.equal(output.get('--holo'), swatch(id));
  assert.equal(el.dataset.theme, id);
  assert.ok(p.emission > 0 && p.bloom > 0 && p.reflect > 0 && p.tempo > 0);
  assert.notEqual(p.accent, p.semantic.danger);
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
