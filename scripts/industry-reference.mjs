// Release-time compiler for local Star Citizen Wiki API exports. See docs/industry-data.md.
// No installer, application build or test makes reference-data requests.
import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const dir = process.argv[2];
assert(dir, 'Pass the Star Citizen Wiki API snapshot folder');
const read = async (file) => JSON.parse(await readFile(join(dir, file), 'utf8')).data;
const { code } = await read('version.json');
assert(/^\d+\.\d+\.\d+-LIVE\.\d+$/.test(code));

const minerals = {};
for (const item of await read('commodities.json')) {
  const modes = [];
  if (item.has_ship_mineables) modes.push('ship');
  if (item.has_ground_vehicle_mineables) modes.push('roc');
  if (item.has_fps_mineables) modes.push('hand');
  if (!modes.length) continue;
  const name = item.name.replace(/^Raw /, '').replace(/ \((Raw|R|Ore)\)$/, '');
  const locations = {};
  for (const loc of item.locations) {
    if (!loc.entries.some((e) => e.resource_kind === 'mineable')) continue;
    const system = loc.system.replace(/ System$/, '');
    (locations[system] ??= []).push(loc.name);
  }
  assert(item.density_g_per_cc > 0 && Object.keys(locations).length);
  minerals[name] = { modes, density: item.density_g_per_cc, locations };
}
assert(minerals.Gold && minerals.Quantainium);

const lasers = {};
for (const item of await read('lasers.json')) {
  if (!/_S[12]$/.test(item.class_name) || /test/i.test(item.class_name)) continue;
  assert.equal(item.version, code);
  const laser = item.mining_laser;
  const name = item.class_name.includes('Hyun') ? 'Hyūn' : item.name.replace(' Mining Laser', '');
  lasers[name] = {
    size: item.size,
    watts: laser.laser_power.max,
    slots: laser.module_slots ?? 0,
    resistance: laser.modifier_map.resistance ?? 0,
    instability: laser.modifier_map.laser_instability ?? 0,
  };
}
assert(lasers.Pitman && lasers['Helix II']);
const modules = {};
for (const item of await read('modules.json')) {
  assert.equal(item.version, code);
  const mod = item.mining_modifier;
  if (
    !['Active', 'Passive'].includes(mod.type) ||
    item.name === 'ROC Module' ||
    !item.name.endsWith(' Module')
  )
    continue;
  modules[item.name.replace(/ Module$/, '')] = {
    power: mod.power_modifier ?? 0,
    resistance: mod.modifier_map.resistance ?? 0,
    instability: mod.modifier_map.laser_instability ?? 0,
    duration: mod.duration || 0,
  };
}

const recipes = {};
let count = 0;
const files = (await readdir(join(dir, 'blueprints'))).filter((f) => f.endsWith('.json')).sort();
for (const file of files) {
  const blueprint = await read(join('blueprints', file));
  assert.equal(blueprint.game_version, code);
  assert.equal(file, blueprint.uuid + '.json');
  if (
    !blueprint.output_name?.trim() ||
    !blueprint.requirement_groups.length ||
    blueprint.requirement_groups.some((g) => g.required_count > g.children.length)
  )
    continue;
  count++;
  const uses = new Map();
  function visit(input, choice = false, effects = []) {
    if (input.kind === 'group') {
      for (const child of input.children)
        visit(
          child,
          choice || input.required_count < input.children.length,
          input.modifiers.map((m) => m.label),
        );
      return;
    }
    const { name, min_quality: min } = input;
    const amount = input.quantity_scu ?? input.quantity;
    assert(name && amount > 0 && Number.isInteger(min) && min >= 0 && min <= 1000);
    // Multiple slots can require the same material. Sum only mandatory inputs
    // with identical units. The strictest quality qualifies for every slot.
    const key = [name, input.kind, choice ? uses.size : 'required'].join('/');
    const use = uses.get(key) ?? {
      name,
      quality: 0,
      amount: 0,
      effects: new Set(),
      choice,
      item: input.kind === 'item',
    };
    use.quality = Math.max(use.quality, min);
    use.amount += amount;
    for (const effect of effects) if (effect) use.effects.add(effect);
    uses.set(key, use);
  }
  for (const group of blueprint.requirement_groups) visit(group);
  for (const use of uses.values()) {
    (recipes[use.name] ??= []).push([
      blueprint.output_name,
      use.quality,
      +use.amount.toFixed(6),
      use.item ? 'items' : 'SCU',
      [...use.effects].join(' / '),
      ...(use.choice ? [true] : []),
    ]);
  }
}
assert(recipes.Gold && recipes.Agricium && count > 1000);
for (const list of Object.values(recipes)) list.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en'));
const literal = (value) => JSON.stringify(value);
const object = (entries) =>
  '{\n' + entries.map(([name, value]) => '  ' + literal(name) + ': ' + value).join(',\n') + '\n}';
const rows = (record) => object(Object.entries(record).map(([name, row]) => [name, literal(row)]));
const indexed = object(
  Object.entries(recipes)
    .sort()
    .map(([name, list]) => [name, '[\n    ' + list.map(literal).join(',\n    ') + '\n  ]']),
);
await writeFile(
  new URL('../web/industry-reference.js', import.meta.url),
  `// Generated by scripts/industry-reference.mjs from https://api.star-citizen.wiki/.
// Game facts © Cloud Imperium. See docs/industry-data.md for attribution and limitations.
export const version = ${literal(code)};
export const blueprintCount = ${count};
export const minerals = ${rows(minerals)};
export const lasers = ${rows(lasers)};
export const modules = ${rows(modules)};
// Rows are [output, minimum quality, amount, unit, affected stats, optional choice].
export const recipes = ${indexed};
`,
);
