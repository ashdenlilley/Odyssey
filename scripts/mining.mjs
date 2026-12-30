import assert from 'node:assert/strict';
import commodities from '../web/commodities.json' with { type: 'json' };
import { numericUI } from '../web/industry-ui.js';
import { recipes, version } from '../web/industry-reference.js';
import {
  bestRefinery,
  crackability,
  craftingUses,
  miningAction,
  miningAssessment,
  miningDefaults,
  miningInfo,
  miningPanels,
} from '../web/mining.js';

const find = (name) => commodities.find((c) => c.name === name);
const gold = find('Gold'),
  ore = find('Gold (Ore)');
const data = {
  commodities,
  mining: [],
  crafting: [],
  marketplace: [],
  listings: new Map(),
  terminals: [{ id: 2, name: 'Trader', star_system_name: 'Stanton' }],
  prices: [{ id_commodity: gold.id, id_terminal: 2, price_sell: 11000 }],
  rawPrices: [{ id_commodity: ore.id, id_terminal: 2, price_sell: 2500 }],
  refineries: [
    { id_commodity: ore.id, star_system_name: 'Stanton', terminal_name: 'Alpha', value: 3 },
    { id_commodity: ore.id, star_system_name: 'Pyro', terminal_name: 'Beta', value: 5 },
    { id_commodity: gold.id, star_system_name: 'Pyro', terminal_name: 'Other', value: 10 },
  ],
};
assert.match(version, /^5\.0\./);
assert.deepEqual(miningInfo(ore, data).signatures, [3585]);
assert.ok(miningInfo(find('Quantainium (Raw)'), data).hazard);
assert.ok(miningInfo(find('Quantainium'), data).aliases.includes('Quantanium'));
for (const [name, mode] of [
  ['Gold', 'ship'],
  ['Feynmaline', 'roc'],
  ['Hadanite', 'hand'],
]) {
  const info = miningInfo(find(name), data);
  assert.ok(info.modes.includes(mode) && info.locations.length);
}
assert.equal(bestRefinery(data, ore, 'Stanton').value, 3);
assert.equal(bestRefinery(data, ore, '').value, 5);
assert.equal(bestRefinery(data, ore, 'Nyx'), null);
const s = { ...miningDefaults, quality: '916', quantity: '1.25', capacity: '32' };
const ctx = {
  s,
  data,
  commodity: gold,
  free: 4,
  system: 'Stanton',
  ship: 'Prospector',
  ui: numericUI(s),
  select: (id) => {
    ctx.commodity = commodities.find((c) => c.id === id);
  },
};
const action = (key, value) => miningAction(s, 'mine-' + key, value, ctx);
const scan = () => miningAssessment(ctx);
assert.equal(scan().recommendation, 'UNKNOWN');
assert.equal(scan().recovery, null);
assert.equal(crackability(s).result, 'Unknown');
Object.assign(s, { mineMass: '10000', mineContent: '25', mineDensity: '500', mineFloor: '3000' });
assert.equal(scan().recovery, 5);
assert.equal(scan().amount, 4);
assert.equal(scan().rawValue, 10000);
assert.equal(scan().net, null);
assert.equal(scan().recommendation, 'SKIP');
Object.assign(s, { mineYield: '80', mineFees: '150', mineCosts: '50' });
assert.equal(scan().output, 3.2);
assert.equal(scan().net, 35000);
assert.equal(scan().unit, 8750);
assert.equal(scan().recommendation, 'PRIORITISE');
assert.equal(scan().refinedQuote.quick, null);
s.quality = '0';
assert.equal(scan().recovery, 5);
assert.equal(scan().output, 3.2);
assert.equal(s.quantity, '1.25');
s.mineFloor = '7000';
assert.equal(scan().recommendation, 'EXTRACT');
s.mineFloor = '8000';
assert.equal(scan().recommendation, 'LOW PRIORITY');
s.mineFloor = '';
assert.equal(scan().recommendation, 'UNKNOWN');
s.mineContent = '101';
assert.equal(scan().recovery, null);
s.mineContent = '25';
s.mineYield = '101';
assert.equal(scan().output, null);
s.mineYield = '80';
ctx.free = 0;
assert.equal(scan().recommendation, 'SKIP');
ctx.free = null;
assert.equal(scan().recommendation, 'UNKNOWN');
ctx.free = 4;
action('transfer', ore.id);
assert.equal(ctx.commodity.id, ore.id);
assert.equal(s.mineSource, 'Lot');
assert.equal(s.quantity, '4');
assert.equal(scan().output, 3.2);
action('transfer', gold.id);
assert.equal(s.quantity, '3.2');
assert.equal(scan().rawValue, null);
assert.equal(scan().net, 35200); // No second yield or fees on a processed lot.

action('ship', 'MOLE');
assert.equal(s.mineHeads.length, 3);
s.mineResistance = '0';
s.mineInstability = '50';
assert.equal(crackability(s).result, 'Unknown');
function equip(target, part) {
  action('picker', target);
  action('part', part);
}
equip('laser/0', 'Arbor MH2');
assert.equal(crackability(s).result, 'Likely');
s.mineMass = '14500';
assert.equal(crackability(s).result, 'Borderline');
s.mineMass = '25000';
assert.equal(crackability(s).result, 'Additional power required');
equip('laser/2', 'Arbor MH2');
assert.equal(crackability(s).heads, 2);
assert.equal(crackability(s).result, 'Likely');
s.mineResistance = '60';
const before = crackability(s);
equip('gadget', 'Sabir');
assert.ok(crackability(s).delivered > before.delivered);
assert.ok(crackability(s).instability > before.instability);
equip('mod/2/1', 'Rieger-C3');
assert.equal(crackability(s).watts, 6525);
s.mineResistance = '101';
assert.equal(crackability(s).result, 'Unknown');
action('ship', 'Golem');
assert.deepEqual(s.mineHeads, [{ laser: 'Pitman', mods: [] }]);

assert.ok(craftingUses(gold, 916, data).length > 0);
assert.match(craftingUses(ore, 916, data)[0], /^Refine/);
assert.deepEqual(craftingUses(gold, null, data), []);
assert.ok(craftingUses(find('Copper'), 800, data).length > craftingUses(find('Copper'), 799, data).length);
for (const rows of Object.values(recipes)) {
  for (const [name, q, qty, unit] of rows) {
    assert.ok(name && q >= 0 && q <= 1000 && qty > 0 && ['SCU', 'items'].includes(unit));
  }
}
const extras = {
  ...data,
  mining: [{ id_commodity: gold.id, signatures: [5432], density: 250 }],
  crafting: [{ id_commodity: gold.id, name: 'A <test>', quality: 916, effect: '<img>' }],
};
assert.deepEqual(miningInfo(gold, extras).signatures, [5432]);
assert.equal(miningInfo(gold, extras).density, 250);
assert.deepEqual(craftingUses(gold, 915, extras), []);
assert.deepEqual(craftingUses(gold, 916, extras), ['A <test>']);
action('tab', 'Craft');
const html = miningPanels({ ...ctx, data: extras })[1];
assert.ok(html.includes('&lt;test&gt;') && !html.includes('<img>'));
for (const commodity of commodities) {
  for (const tab of ['Scan', 'Loadout', 'Refine', 'Craft']) {
    action('tab', tab);
    assert.doesNotMatch(miningPanels({ ...ctx, commodity }).join(''), /NaN|undefined|Infinity/);
  }
}
console.log('Mining estimates, loadouts, refining, blueprint requirements and catalogue panels passed.');
