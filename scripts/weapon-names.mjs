// Release-time import of local Star Citizen Wiki API item pages. See docs/telemetry.md.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

const classes = new Map();
const totals = new Map();
let version;
for (const path of process.argv.slice(2)) {
  const { data, meta } = JSON.parse(await readFile(path, 'utf8'));
  const type = data[0].type;
  assert(['WeaponGun', 'WeaponMining'].includes(type));
  version ??= data[0].version;
  assert.match(version, /^\d+\.\d+\.\d+-LIVE\.\d+$/);
  totals.set(type, meta.total);
  for (const item of data) {
    assert.equal(item.version, version);
    assert.equal(item.type, type);
    const key = item.class_name.toUpperCase();
    assert.match(key, /^[A-Z0-9_]+$/);
    assert(!classes.has(key), 'Duplicate weapon class ' + key);
    assert(Number.isInteger(item.size) && item.size >= 0);
    const name =
      key === 'MINING_LASER_GAMA_HYUN_S1' ? 'Hyūn Mining Laser' : item.name.trim().replace(/\s+/g, ' ');
    assert(name && !name.includes('_'), 'Missing display name for ' + key);
    classes.set(key, [name, item.size]);
  }
}
assert.equal(classes.size, totals.get('WeaponGun') + totals.get('WeaponMining'), 'Incomplete item pages');
const rows = [...classes.keys()].sort().filter((key) => !key.includes('_TEST_'));
const lines = rows.map((key) => '  ' + JSON.stringify(key) + ': ' + JSON.stringify(classes.get(key)));
await writeFile('web/weapon-names.json', '{\n' + lines.join(',\n') + '\n}\n');
console.log(version, rows.length, 'weapon classes');
