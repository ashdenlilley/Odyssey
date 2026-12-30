import { market, qualityTier } from './market.js';

// Lots have a session-local handle, independent of both form and quality.
// Only user inputs belong here. Recompute valuations when the cache changes.
export function updateLots(lots, action, lot) {
  if (action === 'clear') return [];
  const id = +(lot?.id ?? lot);
  if (action === 'remove') return lots.filter((row) => row.id !== id);
  if (action === 'sold') return lots.map((row) => (row.id === id ? { ...row, sold: !row.sold } : row));
  if (action !== 'add' && action !== 'edit') return lots;
  const current = action === 'edit' ? lots.find((row) => row.id === id) : null;
  if (action === 'edit' && !current) return lots;
  const values = { ...current, ...lot };
  const quantity = +values.quantity,
    commodity = +values.commodity;
  const quality = values.quality;
  if (
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    !Number.isInteger(commodity) ||
    commodity <= 0 ||
    qualityTier(quality) == null
  )
    return lots;
  const fields = { commodity, quantity, quality: +quality };
  if (current) return lots.map((row) => (row === current ? { ...row, ...fields } : row));
  const next = lots.reduce((high, row) => Math.max(high, row.id), 0) + 1;
  return [...lots, { ...fields, id: next, sold: false }];
}

function group(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const id = key(row);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(row);
  }
  return groups;
}

function location({ terminal: t }) {
  // The ore counter and TDD may share a destination, but their inventory
  // and demand remain independent. Never group by a non-unique short name.
  for (const key of ['id_space_station', 'id_city', 'id_outpost']) {
    if (t[key]) return key + '/' + t[key];
  }
  return 'terminal/' + t.id;
}

const volume = (rows) => +rows.reduce((sum, row) => sum + row.quantity, 0).toFixed(10);

// Fill highest bids first. Every quality of the same material draws on
// the same terminal demand. Never count a partial lot as fully priced.
function fill(rows, sales) {
  const results = [];
  let index = 0,
    used = 0;
  for (const { quantity } of rows) {
    const first = index,
      prior = used;
    let remaining = quantity,
      total = 0;
    const stops = [];
    while (remaining > 0 && index < sales.length) {
      const sale = sales[index];
      const room = (sale.scu_sell ?? Infinity) - used;
      const taken = Math.min(room, remaining);
      if (taken > 0) {
        total += taken * sale.price_sell;
        remaining = +(remaining - taken).toFixed(10);
        used += taken;
        stops.push({ terminal: sale.terminal, quantity: taken });
      }
      if (remaining > 0 || taken >= room) {
        index++;
        used = 0;
      }
    }
    if (remaining > 0 || !stops.length) {
      // An unpriced large lot must not consume demand usable by a smaller lot.
      index = first;
      used = prior;
      results.push(null);
    } else results.push({ npc: total, destination: stops[0].terminal, stops });
  }
  return results;
}

function sum(rows, key) {
  const priced = rows.filter((row) => row[key] != null);
  if (rows.length && !priced.length) return null;
  return priced.reduce((total, row) => total + row[key], 0);
}

export function manifest(data, lots, capacity, system = '', now = Date.now() / 1000) {
  const rows = lots.map((lot) => ({ ...lot, npc: null, player: null, destination: null, stops: [] }));
  const active = rows.filter((row) => !row.sold);
  const materials = group(active, (row) => row.commodity);
  const destinations = new Map();
  for (const cargo of materials.values()) {
    let sales;
    for (const sameQuality of group(cargo, (row) => row.quality).values()) {
      const quantity = volume(sameQuality);
      const quote = market(data, { ...sameQuality[0], quantity }, system, now);
      sales = quote.sales;
      if (quote.patient != null) {
        for (const row of sameQuality) row.player = (quote.patient * row.quantity) / quantity;
      }
    }
    fill(cargo, sales).forEach((result, i) => Object.assign(cargo[i], result));
    for (const [key, prices] of group(sales, location)) {
      const [result] = fill([{ quantity: volume(cargo) }], prices);
      if (!result) continue;
      if (!destinations.has(key)) destinations.set(key, { terminal: result.destination, total: 0, count: 0 });
      const option = destinations.get(key);
      option.total += result.npc;
      option.count++;
    }
  }
  let best = null;
  for (const option of destinations.values()) {
    if (option.count === materials.size && (!best || option.total > best.total)) best = option;
  }
  const used = volume(active),
    npc = sum(active, 'npc'),
    player = sum(active, 'player');
  const matched = active.filter((row) => row.player != null && row.npc != null);
  const remaining =
    capacity == null || capacity === '' || !Number.isFinite(+capacity)
      ? null
      : Math.max(0, +(+capacity - used).toFixed(10));
  return {
    rows,
    used,
    remaining,
    npc,
    player,
    best,
    extra: best ? Math.max(0, npc - best.total) : null,
    premium: matched.length ? sum(matched, 'player') - sum(matched, 'npc') : null,
    unpriced: active.filter((row) => row.player == null).length,
    unpricedNpc: active.filter((row) => row.npc == null).length,
  };
}
