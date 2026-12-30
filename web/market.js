// All timestamps here and in the Industry snapshots are Unix seconds.
const day = 86400;
const positive = (value) => Number.isFinite(value) && value > 0;

export function qualityTier(value) {
  if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value);
  if (!Number.isInteger(value) || value < 0 || value > 1000) return null;
  return [0, 499, 599, 699, 799, 899, 949, 1000].findIndex((end) => value <= end);
}

export function available(record) {
  return record && record.is_available_live !== 0 && record.is_visible !== 0 && !record.is_player_owned;
}

// Some parent links are one-way or self-referential. Steel points at Iron
// and three distinct salvage inputs point at the same construction material.
export function pairedCommodity(commodity, data) {
  if (!commodity) return null;
  // Alpha 5.0 Ice is the one verified pair with neither UEX parent link.
  const ice =
    commodity.name === 'Ice (Raw)'
      ? 'Pressurized Ice'
      : commodity.name === 'Pressurized Ice'
        ? 'Ice (Raw)'
        : null;
  const forms = data.commodities.filter(
    (candidate) =>
      available(candidate) &&
      !!candidate.is_raw !== !!commodity.is_raw &&
      (candidate.id === commodity.id_parent ||
        candidate.id_parent === commodity.id ||
        (ice && candidate.name === ice)),
  );
  return forms.length === 1 ? forms[0] : null;
}

// The host replaces each snapshot as a unit. Share the indexes between
// keypad taps and cargo rows, and let old snapshots be garbage collected.
const indexes = new WeakMap();
function index(data) {
  if (!indexes.has(data)) {
    const prices = new Map();
    for (const table of [data.prices, data.rawPrices]) {
      for (const row of table) {
        if (!prices.has(row.id_commodity)) prices.set(row.id_commodity, []);
        prices.get(row.id_commodity).push(row);
      }
    }
    const terminals = new Map(data.terminals.map((t) => [t.id, t]));
    indexes.set(data, { terminals, prices });
  }
  return indexes.get(data);
}

// UEX "buy" and "sell" are from the pilot's perspective. Raw and processed
// forms have distinct commodity IDs. Some ores also trade at normal terminals.
function terminalPrices(data, commodity, quantity, system) {
  const purchases = [],
    sales = [];
  const { terminals, prices } = index(data);
  for (const row of prices.get(commodity) ?? []) {
    const terminal = terminals.get(row.id_terminal);
    if (!available(terminal) || (system && system !== 'ALL' && terminal.star_system_name !== system))
      continue;
    function quote(price, limit) {
      return {
        ...row,
        terminal,
        total: positive(quantity) ? quantity * price : null,
        limited: limit != null && (limit <= 0 || quantity > limit),
      };
    }
    if (positive(row.price_buy)) purchases.push(quote(row.price_buy, row.scu_buy));
    if (positive(row.price_sell)) sales.push(quote(row.price_sell, row.scu_sell));
  }
  purchases.sort((a, b) => a.price_buy - b.price_buy || b.date_modified - a.date_modified);
  sales.sort((a, b) => b.price_sell - a.price_sell || b.date_modified - a.date_modified);
  return {
    purchases,
    sales,
    buy: purchases.find((row) => !row.limited) ?? null,
    sell: sales.find((row) => !row.limited) ?? null,
  };
}

function median(sorted) {
  const mid = Math.floor(sorted.length / 2);
  if (!sorted.length) return null;
  return sorted.length % 2 ? sorted[mid].price : (sorted[mid - 1].price + sorted[mid].price) / 2;
}

function comparable(row, item) {
  return (
    row.id_item === item &&
    item > 0 &&
    row.currency === 'UEC' &&
    typeof row.unit === 'string' &&
    row.unit.toLowerCase() === 'scu' &&
    ['buy', 'sell'].includes(row.operation)
  );
}

function active(rows, item, tier, now) {
  const result = [];
  const seen = new Set();
  for (const row of rows) {
    if (
      !comparable(row, item) ||
      row.type !== 'item' ||
      row.is_sold_out !== 0 ||
      !positive(row.id) ||
      seen.has(row.id) ||
      !positive(row.date_added) ||
      row.date_added > now ||
      !(row.date_expiration > now) ||
      qualityTier(row.quality) !== tier ||
      !positive(+row.price) ||
      row.in_stock < 0
    )
      continue;
    seen.add(row.id);
    result.push({ ...row, price: +row.price });
  }
  return result;
}

// An ad with zero in_stock but no sold-out flag can describe a fractional
// lot. Show it as evidence, but never assume that it can fill a purchase.
function side(rows, operation, quality, quantity, now) {
  const buying = operation === 'buy';
  const band = rows.filter((row) => row.operation === operation);
  const exact = band.filter((row) => +row.quality === +quality);
  const ads = exact.length ? exact : band;
  const match = exact.length ? 'Exact' : band.length ? 'Band' : 'None';
  ads.sort((a, b) => (buying ? b.price - a.price : a.price - b.price) || b.date_added - a.date_added);
  const advertisers = new Set();
  const supported = ads.filter((row) => {
    if (!positive(row.in_stock) || now - row.date_added > 30 * day) return false;
    const user = row.user_username ? String(row.user_username).toLowerCase() : row.id;
    if (advertisers.has(user)) return false;
    advertisers.add(user);
    return true;
  });

  let level = supported.length >= 5 ? 3 : supported.length >= 3 ? 2 : ads.length ? 1 : 0;
  let total = null;
  if (level >= 2) {
    // A lone outlier cannot justify quoting a premium for the entire load.
    const spread = Math.abs(supported[0].price - supported.at(-1).price) / median(supported);
    if (spread > 1) level = 1;
    else if (spread > 0.5 || supported.some((row) => now - row.date_added > 7 * day)) level--;
    let remaining = quantity;
    let value = 0;
    for (const ad of supported) {
      const fill = Math.min(remaining, ad.in_stock);
      value += fill * ad.price;
      remaining -= fill;
    }
    if (remaining > 1e-8) level = 1;
    if (level >= 2 && positive(quantity)) total = buying ? value : median(supported) * quantity;
  }
  return { ads, match, total, evidence: ['Unavailable', 'Limited', 'Moderate', 'Strong'][level] };
}

export function market(data, lot, system = '', now = Date.now() / 1000) {
  const commodity = data.commodities.find((c) => c.id === lot.commodity);
  const item = available(commodity) && commodity.id_item;
  const quantity = +lot.quantity;
  const tier = qualityTier(lot.quality);
  const rows = item && tier != null ? active(data.listings.get(item) ?? [], item, tier, now) : [];
  const buyers = side(rows, 'buy', lot.quality, quantity, now);
  const sellers = side(rows, 'sell', lot.quality, quantity, now);
  // A summary with zero listings has a 30-day fallback in price_avg.
  // Keep that history separate from live comparables and suggestions.
  const summaries =
    item && tier != null
      ? data.marketplace
          .filter((row) => comparable(row, item) && row.quality_tier === tier)
          .map((row) => ({
            ...row,
            price_avg: row.listings_count > 0 && positive(+row.price_avg) ? +row.price_avg : null,
            price_avg_month: +row.price_avg_month || (!row.listings_count && +row.price_avg) || null,
          }))
      : [];
  return {
    ...terminalPrices(data, available(commodity) ? lot.commodity : null, quantity, system),
    tier,
    summaries,
    buyers: buyers.ads,
    sellers: sellers.ads,
    buyerMatch: buyers.match,
    sellerMatch: sellers.match,
    buyerEvidence: buyers.evidence,
    sellerEvidence: sellers.evidence,
    bid: buyers.ads[0]?.price ?? null,
    ask: sellers.ads[0]?.price ?? null,
    median: median(sellers.ads),
    quick: buyers.total,
    patient: sellers.total,
  };
}

export function compareOffer(total, quote) {
  const delta = (price) => (positive(+total) && positive(price) ? (100 * (+total - price)) / price : null);
  const quick = delta(quote.quick),
    patient = delta(quote.patient);
  let assessment = 'Insufficient evidence';
  if (!positive(+total)) assessment = 'Enter the total offer';
  else if (quick != null && quick < 0) assessment = 'Below supported bids';
  else if (patient != null && patient >= 0) assessment = 'Meets or exceeds typical asks';
  else if (quick != null) assessment = 'Reasonable for a quick sale';
  else if (patient != null) assessment = 'Below typical asks · no supported bid';
  return { quick, patient, assessment };
}
