import assert from 'node:assert/strict';
import { compareOffer, market, pairedCommodity, qualityTier } from '../web/market.js';
import { manifest, updateLots } from '../web/manifest.js';
import { routes } from '../web/routes.js';

for (const [tier, values] of [
  [0],
  [1, 499],
  [500, 599],
  [600, 699],
  [700, 799],
  [800, 899],
  [900, 949],
  [950, 1000],
].entries()) {
  for (const q of values) {
    assert.equal(qualityTier(q), tier);
    assert.equal(qualityTier(String(q)), tier);
  }
}
for (const invalid of [null, undefined, '', ' ', -1, 1001, 1.5, NaN, false])
  assert.equal(qualityTier(invalid), null);

const ice = { id: 125, name: 'Ice (Raw)', is_raw: 1 };
const compressed = { id: 101, name: 'Pressurized Ice' };
assert.equal(pairedCommodity(ice, { commodities: [ice, compressed] }), compressed);
assert.equal(pairedCommodity(compressed, { commodities: [ice, compressed] }), ice);
const now = 1800000000;
const gold = { id: 33, id_item: 5907, id_parent: 34, is_refined: 1, is_illegal: 0 };
const ore = { id: 34, id_item: 5908, is_raw: 1, is_illegal: 0 };
const tin = { id: 35, id_item: 5909, is_illegal: 1 };
const terminals = ['A', 'B', 'C', 'D', 'E', 'F'].map((name, i) => ({
  id: i + 1,
  name,
  id_orbit: i + 10,
  star_system_name: i === 2 ? 'Pyro' : 'Stanton',
  is_player_owned: i === 4 ? 1 : 0,
  is_available_live: i === 5 ? 0 : 1,
}));
function price(terminal, commodity, sell, demand, buy = 0, stock = 0) {
  return {
    id_terminal: terminal,
    id_commodity: commodity.id,
    price_sell: sell,
    scu_sell: demand,
    price_buy: buy,
    scu_buy: stock,
    container_sizes: '1,2,4,8,16,24,32',
    date_modified: now - 120,
  };
}
const quote = { id_item: gold.id_item, currency: 'UEC', unit: 'scu', operation: 'sell' };
const summaries = [
  { ...quote, quality_tier: 6, listings_count: 0, price_avg: '500' },
  { ...quote, quality_tier: 6, operation: 'buy', listings_count: 2, price_avg: '475' },
  { ...quote, quality_tier: 5 },
  { ...quote, quality_tier: 6, unit: 'unit' },
];
const data = {
  terminals,
  commodities: [gold, ore, tin],
  prices: [
    price(1, gold, 120, 10),
    price(2, gold, 110, 10),
    price(3, gold, 130, 1),
    price(4, gold, 0, 0, 80, 16),
    price(5, gold, 999, 10),
    price(6, gold, 999, 10),
    price(1, tin, 40, 10),
    price(2, tin, 100, 10),
  ],
  rawPrices: [price(2, ore, 10, null)],
  marketplace: summaries,
  listings: new Map(),
};
const lot = { commodity: gold.id, quantity: 2, quality: 916 };
const run = (ads, values = {}) =>
  market({ ...data, listings: new Map([[gold.id_item, ads]]) }, { ...lot, ...values }, '', now);
assert.equal(pairedCommodity(gold, data), ore);
assert.equal(pairedCommodity(ore, data), gold);
assert.equal(pairedCommodity(tin, data), null);
assert.equal(pairedCommodity(gold, { commodities: [gold, ore, { id: 36, id_parent: 33, is_raw: 1 }] }), null);
const npc = run([]);
assert.deepEqual(
  npc.sales.map((row) => row.price_sell),
  [130, 120, 110],
);
assert.equal(npc.sales[0].limited, true);
assert.equal(npc.sell.total, 240);
assert.equal(npc.buy.total, 160);
assert.equal(npc.sell.terminal.name, 'A');
assert.equal(market(data, lot, 'Pyro').sell, null);
assert.equal(market(data, { ...lot, quantity: 1 }, 'Pyro').sell.total, 130);
assert.equal(run([], { commodity: ore.id }).sell.total, 20);
assert.equal(run([], { quantity: 0 }).sell.total, null);
assert.deepEqual(
  npc.summaries.map((s) => s.price_avg),
  [null, 475],
);
assert.equal(npc.summaries[0].price_avg_month, 500);
assert.equal(npc.quick, null);
assert.equal(npc.patient, null);

function ad(id, operation = 'sell', value = 24) {
  return {
    ...quote,
    id,
    operation,
    quality: '916',
    price: String(value * 1e6),
    in_stock: 2,
    is_sold_out: 0,
    type: 'item',
    date_added: now - 120,
    date_expiration: now + 600,
  };
}
const sample = [
  ad(1, 'buy', 18),
  ad(2, 'buy', 17),
  ad(3, 'buy', 16),
  ad(4),
  ad(5, 'sell', 22),
  ad(6, 'sell', 26),
];
const marketQuote = run(sample);
assert.equal(marketQuote.buyerMatch, 'Exact');
assert.equal(marketQuote.buyerEvidence, 'Moderate');
assert.equal(marketQuote.bid, 18000000);
assert.equal(marketQuote.ask, 22000000);
assert.equal(marketQuote.median, 24000000);
assert.equal(marketQuote.quick, 36000000);
assert.equal(marketQuote.patient, 48000000);
const compare = compareOffer(40000000, marketQuote);
assert.equal(compare.quick.toFixed(1), '11.1');
assert.equal(compare.patient.toFixed(1), '-16.7');
assert.match(compare.assessment, /quick sale/);
assert.equal(compareOffer(40000000, npc).quick, null);
assert.equal(run(sample, { quantity: 3 }).quick, 53000000); // two at 18M, one at 17M
assert.equal(run(sample, { quantity: 7 }).quick, null);
assert.equal(run(sample, { quality: 945 }).sellerMatch, 'Band');
assert.equal(run(sample, { quality: 950 }).sellerMatch, 'None');
assert.equal(run(sample, { quality: null }).sellerEvidence, 'Unavailable');
assert.equal(run([...sample, { ...ad(7), quality: 945 }], { quality: 945 }).sellers.length, 1);
assert.equal(run([...sample, ad(7), ad(8)]).sellerEvidence, 'Strong');
assert.equal(run(sample.slice(0, 2)).quick, null);
assert.equal(run(sample.map((x) => ({ ...x, user_username: 'pilot' }))).buyerEvidence, 'Limited');
assert.equal(run(sample.map((x) => ({ ...x, date_added: now - 31 * 86400 }))).patient, null);
assert.equal(run(sample.map((x) => ({ ...x, in_stock: 0 }))).sellerEvidence, 'Limited');
assert.equal(run([ad(1), ad(2), ad(3, 'sell', 100)]).patient, null);
const invalid = [
  { type: 'service' },
  { is_sold_out: 1 },
  { date_expiration: now },
  { date_added: now + 1 },
  { price: '0' },
  { price: -1 },
  { price: 'NaN' },
  { currency: 'USD' },
  { unit: 'cscu' },
  { in_stock: -1 },
  { id_item: ore.id_item },
  { quality: null },
  { quality: '1001' },
  { operation: 'rent' },
];
assert.equal(run([...invalid.map((x, i) => ({ ...ad(i + 10), ...x })), ad(1), ad(1)]).sellers.length, 1);

// The same ore and mineral, and different exact qualities, remain separate.
// The best single stop need not be the highest quote for the first lot.
let lots = updateLots([], 'add', lot);
lots = updateLots(lots, 'add', { ...lot, quality: 921 });
lots = updateLots(lots, 'add', { ...lot, commodity: tin.id });
assert.equal(lots.length, 3);
assert.equal(updateLots(lots, 'add', { ...lot, quantity: -1 }), lots);
assert.equal(updateLots(lots, 'add', { ...lot, quality: '' }), lots);
assert.equal(updateLots(lots, 'add', { ...lot, quality: '0' }).at(-1).quality, 0);
assert.equal(updateLots(lots, 'edit', { id: 1, quality: 1001 }), lots);
const live = { ...data, listings: new Map([[gold.id_item, sample]]) };
const cargo = manifest(live, lots, 32, 'Stanton', now);
assert.equal(cargo.used, 6);
assert.equal(cargo.remaining, 26);
assert.equal(cargo.npc, 680);
assert.equal(cargo.best.terminal.name, 'B');
assert.equal(cargo.best.total, 640);
assert.equal(cargo.extra, 40);
assert.equal(cargo.player, 96000000);
assert.equal(cargo.premium, 96000000 - 480); // only lots with both estimates
assert.equal(cargo.unpriced, 1);
assert.equal(cargo.unpricedNpc, 0);
const changed = updateLots(lots, 'edit', { id: 2, quantity: 2.25 });
assert.equal(changed[1].quantity, 2.25);
assert.equal(lots[1].quantity, 2);
const sold = updateLots(changed, 'sold', changed[1]);
assert.equal(manifest(live, sold, 32, 'Stanton', now).used, 4);
assert.equal(manifest(live, sold, null).remaining, null);
assert.equal(updateLots(sold, 'sold', 2)[1].sold, false);
assert.equal(updateLots(sold, 'remove', 2).length, 2);
assert.deepEqual(updateLots(sold, 'clear'), []);
const split = manifest(data, lots.slice(0, 2), 4);
assert.equal(split.npc, 490); // C has only one SCU of demand across both lots
assert.equal(split.extra, 10);
assert.equal(split.rows[0].stops.length, 2);
assert.equal(split.player, null);
const mixed = updateLots([lots[0]], 'add', { ...lot, commodity: ore.id });
const station = manifest(
  {
    ...data,
    rawPrices: [price(4, ore, 10, null)],
    terminals: terminals.map((t) => ([1, 4].includes(t.id) ? { ...t, id_space_station: 1 } : t)),
  },
  mixed,
  32,
  'Stanton',
);
assert.equal(station.best.total, 260);
const unavailable = manifest(data, lots, 32, 'Pyro');
assert.equal(unavailable.best, null);
assert.equal(unavailable.extra, null);
assert.equal(unavailable.unpricedNpc, 3);
assert.equal(unavailable.npc, null);
const partial = manifest(data, updateLots(lots, 'edit', { id: 2, quantity: 1 }), 32, 'Pyro');
assert.equal(partial.rows[0].npc, null);
assert.equal(partial.rows[1].npc, 130);
assert.equal(partial.npc, 130);

const options = { capacity: 32, budget: 500, maxSize: 32, costs: 20, systems: [], legal: 'legal' };
const find = (params = {}, extra = {}) => routes({ ...data, ...extra }, { ...options, ...params });
const first = find()[0];
assert.equal(first.quantity, 6);
assert.equal(first.investment, 480);
assert.equal(first.profit, 220);
assert.equal(first.roi, (100 * 220) / 480);
assert.equal(find({ capacity: 2.9 })[0].quantity, 2);
assert.equal(find({ budget: 5000 })[0].quantity, 10);
assert.equal(find({ budget: 0 }).length, 0);
assert.equal(find({ budget: 20 }).length, 0);
assert.equal(find({ maxSize: 0 }).length, 0);
assert.equal(find({ start: 3 }).length, 0);
assert.equal(find({ start: 'D' }).length, 3);
assert.equal(find({ systems: ['Pyro'] }).length, 0);
assert.equal(find({ systems: ['Stanton'] }).length, 2);
assert.equal(find({ sort: 'roi', costs: 0 })[0].to.id_terminal, 3);
assert.equal(find({ sort: 'distance' }, { distances: [{ from: 11, to: 13, distance: 6 }] })[0].distance, 6);
const packedOrigin = { ...price(4, gold, 0, 0, 80, 64), container_sizes: '16,24,32' };
const packedDest = { ...price(1, gold, 120, 64), container_sizes: '16,24' };
const max = { budget: 10000, capacity: 57 };
const packed = { prices: [packedOrigin, packedDest] };
assert.equal(find(max, packed)[0].quantity, 56);
assert.equal(find({ ...max, maxSize: 16 }, packed)[0].quantity, 48);
assert.equal(find({ ...max, maxSize: 8 }, packed).length, 0);
assert.equal(find(max, { prices: [packedOrigin, { ...packedDest, container_sizes: '4' }] }).length, 0);
const regulated = { prices: [price(4, tin, 0, 0, 20, 3), price(1, tin, 40, 20)] };
assert.equal(find({}, regulated).length, 0);
assert.equal(find({ legal: 'restricted' }, regulated)[0].quantity, 3);
assert.equal(find({ legal: 'all' }, regulated)[0].quantity, 3);
const unknown = { prices: [price(4, gold, 0, 0, 80, null), price(2, gold, 100, null)] };
assert.deepEqual(find({}, unknown)[0].warnings, ['Stock unknown', 'Demand unknown']);
assert.equal(find({}, { prices: [price(4, gold, 0, 0, 80, 0), price(2, gold, 100, null)] }).length, 0);
assert.equal(find({}, { prices: [price(4, gold, 0, 0, 80, 2), price(2, gold, 100, 0)] }).length, 0);
const fresh = {
  prices: [
    ...data.prices,
    { ...price(2, gold, 90, 4), date_modified: now },
    { ...price(4, gold, 0, 0, 80, 3), date_modified: now },
  ],
};
assert.equal(find({ sort: 'freshness' }, fresh)[0].reported, now);
console.log('Industry market, cargo and trade route checks passed');
