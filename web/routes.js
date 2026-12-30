import { available } from './market.js';

const boxes = [1, 2, 4, 8, 16, 24, 32];
const positive = (value) => Number.isFinite(value) && value > 0;
const normalize = (name) =>
  String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

function atOrigin(row, start) {
  if (!start || start === 'ALL') return true;
  const terminal = row.terminal;
  if (typeof start === 'number') return terminal.id === start;
  const query = normalize(start);
  return (
    query &&
    [
      row.terminal_name,
      terminal.name,
      terminal.code,
      terminal.displayname,
      terminal.city_name,
      terminal.outpost_name,
      terminal.space_station_name,
      terminal.planet_name,
      terminal.moon_name,
    ].some((name) => name && normalize(name).includes(query))
  );
}

function accepted(row, maxSize) {
  const max = Math.min(maxSize, row.terminal.max_container_size || Infinity);
  const reported = row.container_sizes ? String(row.container_sizes).split(',').map(Number) : null;
  return boxes.filter((size) => size <= max && (!reported || reported.includes(size)));
}

// Find the largest whole-box load both terminals can handle. With UEX's
// sizes only 16+24 and 24+32 can beat simply repeating the smallest box.
function packed(limit, sizes) {
  if (!sizes.length) return 0;
  const smallest = sizes[0];
  const other = sizes.find((size) => size % smallest);
  let best = Math.floor(limit / smallest) * smallest;
  if (other) {
    // Any further combination repeats a remainder modulo the smallest box.
    for (let n = 1; n < smallest && n * other <= limit; n++) {
      const rest = limit - n * other;
      best = Math.max(best, n * other + Math.floor(rest / smallest) * smallest);
    }
  }
  return best;
}

function travel(a, b, distances) {
  const from = a.id_orbit,
    to = b.id_orbit;
  if (from && from === to) return { distance: 0, proximity: 'Same orbit' };
  const distance =
    from && to ? (distances.get(from + '/' + to) ?? distances.get(to + '/' + from) ?? null) : null;
  let proximity = 'Unknown';
  if (a.star_system_name && b.star_system_name) {
    if (a.star_system_name !== b.star_system_name) proximity = 'Cross system';
    else if (a.planet_name && a.planet_name === b.planet_name) proximity = 'Same planet';
    else proximity = 'In system';
  }
  return { distance, proximity };
}

const tiers = ['Same orbit', 'Same planet', 'In system', 'Cross system', 'Unknown'];
function rank(sort, a, b) {
  if (sort === 'roi') return b.roi - a.roi;
  if (sort === 'freshness') return b.reported - a.reported;
  if (sort === 'distance') {
    if (a.distance == null && b.distance == null)
      return tiers.indexOf(a.proximity) - tiers.indexOf(b.proximity);
    return (a.distance ?? Infinity) - (b.distance ?? Infinity);
  }
  return 0;
}

export function routes(data, options) {
  const { start, systems = [], legal = 'legal', sort = 'profit' } = options;
  const capacity = +options.capacity,
    budget = +options.budget,
    maxSize = +(options.maxSize ?? 32);
  const costs = +(options.costs ?? 0);
  if (
    !positive(capacity) ||
    !positive(maxSize) ||
    !positive(budget) ||
    !Number.isFinite(costs) ||
    costs < 0 ||
    costs >= budget
  )
    return [];

  const groups = new Map();
  for (const commodity of data.commodities) {
    if (!available(commodity)) continue;
    if (legal === 'legal' && commodity.is_illegal !== 0) continue;
    if (legal === 'restricted' && commodity.is_illegal !== 1) continue;
    groups.set(commodity.id, { commodity, origins: [], destinations: [] });
  }
  const terminals = new Map(data.terminals.map((t) => [t.id, t]));
  const distances = new Map((data.distances ?? []).map((d) => [d.from + '/' + d.to, d.distance]));
  for (const price of data.prices) {
    const group = groups.get(price.id_commodity);
    const terminal = terminals.get(price.id_terminal);
    if (!group || !available(terminal)) continue;
    if (systems.length && !systems.includes('ALL') && !systems.includes(terminal.star_system_name)) continue;
    const row = { ...price, terminal };
    row.sizes = accepted(row, maxSize);
    if (!row.sizes.length) continue;
    if (positive(row.price_buy) && atOrigin(row, start)) group.origins.push(row);
    if (positive(row.price_sell)) group.destinations.push(row);
  }

  const result = [];
  for (const { commodity, origins, destinations } of groups.values()) {
    for (const from of origins) {
      const room = Math.min(capacity, (budget - costs) / from.price_buy, from.scu_buy ?? Infinity);
      if (room < 1) continue;
      for (const to of destinations) {
        if (from.id_terminal === to.id_terminal || to.price_sell <= from.price_buy) continue;
        const sizes = from.sizes.filter((size) => to.sizes.includes(size));
        // scu_sell is forecast demand. scu_sell_stock is the inventory
        // already held at the destination and cannot stand in for it.
        const quantity = packed(Math.min(room, to.scu_sell ?? Infinity), sizes);
        const investment = quantity * from.price_buy;
        const profit = quantity * to.price_sell - investment - costs;
        if (quantity <= 0 || profit <= 0 || !Number.isFinite(profit)) continue;
        const warnings = [];
        if (from.scu_buy == null) warnings.push('Stock unknown');
        if (to.scu_sell == null) warnings.push('Demand unknown');
        if (!from.container_sizes || !to.container_sizes) warnings.push('Check box sizes');
        const reported = Math.min(from.date_modified, to.date_modified) || null;
        result.push({
          commodity,
          from,
          to,
          quantity,
          investment,
          profit,
          roi: (100 * profit) / investment,
          reported,
          warnings,
          ...travel(from.terminal, to.terminal, distances),
        });
      }
    }
  }
  return result.sort((a, b) => rank(sort, a, b) || b.profit - a.profit);
}
