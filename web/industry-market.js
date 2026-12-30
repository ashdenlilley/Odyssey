import { market, compareOffer, pairedCommodity } from './market.js';
import { age, btn, group, money, note, num, row, stat, title } from './industry-ui.js';
import { esc } from './graphics.js';

const form = (c) =>
  c.is_raw ? 'Raw' : c.is_refined || c.name === 'Pressurized Ice' ? 'Refined' : c.is_pure ? 'Pure' : 'Trade';
const per = (value) => num(value) + ' / SCU';
const percent = (n) => (n == null ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%');
function location(t) {
  return [
    ...new Set(
      [
        t.star_system_name,
        t.planet_name,
        t.moon_name,
        t.space_station_name || t.city_name || t.outpost_name || t.displayname,
      ].filter(Boolean),
    ),
  ].join(' · ');
}
function terminal(p, buying, details = false) {
  const verb = buying ? 'Buy' : 'Sell';
  if (!p) return row(verb + ' at terminal', 'No quote');
  const amount = buying ? p.scu_buy : p.scu_sell;
  const price = buying ? p.price_buy : p.price_sell;
  const cap = p.terminal.max_container_size;
  const info = buying ? 'stock' : 'demand';
  return `<div class="ind-quote">${row(verb + ' · ' + p.terminal.name, per(price), p.limited ? 'warn' : '')}
    <div>${esc(location(p.terminal))} · ${age(p.date_modified)}</div>
    ${details ? note((p.container_sizes ? 'Containers ' + p.container_sizes + ' SCU' : cap ? 'Up to ' + cap + ' SCU' : 'Container sizes unknown') + (p.scu_sell_stock != null && !buying ? ' · Inventory ' + num(p.scu_sell_stock) + ' SCU' : '')) : ''}
    ${row((amount == null ? 'Unknown' : num(amount) + ' SCU') + ' ' + info, p.limited ? 'Insufficient ' + info : 'Total ' + num(p.total), p.limited || amount == null ? 'warn' : 'good')}</div>`;
}
function evidence(q, side, compact = false) {
  const buys = side === 'buyer';
  const rows = buys ? q.buyers : q.sellers;
  const descriptor = q[side + 'Match'];
  return row(
    (buys ? 'Buyers' : 'Sellers') + ' · ' + rows.length + (!compact && rows.length ? ' · ' + descriptor : ''),
    q[side + 'Evidence'] + (rows.length ? ' · ' + age(Math.max(...rows.map((r) => r.date_added))) : ''),
    q[buys ? 'quick' : 'patient'] == null ? 'warn' : 'good',
  );
}
function estimates(q) {
  return group(
    stat('Quick sale · bids', money(q.quick), 'good'),
    stat('Patient sale · asks', money(q.patient)),
  );
}
function overview(q) {
  return (
    title('NPC terminals · aUEC') +
    terminal(q.sell || q.sales[0], false) +
    terminal(q.buy || q.purchases[0], true) +
    title('Player market · ' + (q.tier == null ? 'Enter quality' : 'Band Q' + q.tier) + ' · aUEC / SCU') +
    group(
      stat('Highest bid', money(q.bid)),
      stat('Lowest ask', money(q.ask)),
      stat('Median ask', money(q.median)),
    ) +
    group(evidence(q, 'buyer', true), evidence(q, 'seller', true)) +
    estimates(q) +
    note('Asks are unconfirmed. A dash means insufficient evidence.')
  );
}
function listings(q, status) {
  let html = title('UEX marketplace · comparable advertisements');
  if (status?.error) html += note(status.error, 'warn');
  else if (status?.pending) html += note('Checking active listings…');
  else if (status?.updated) html += note('Checked ' + age(status.updated) + ' · Asks are unconfirmed.');
  else html += note('Listings unavailable', 'warn');
  for (const side of ['buyer', 'seller']) {
    html += evidence(q, side);
    for (const ad of q[side + 's']) {
      html += row(
        `Q${ad.quality} · ${ad.user_username || ad.location || 'UEX #' + ad.id} · ${ad.in_stock > 0 ? num(ad.in_stock) : '—'} SCU · ${age(ad.date_added)}`,
        per(Number(ad.price)),
      );
    }
  }
  html += title('UEX summaries · ' + (q.tier == null ? 'No quality' : 'Band Q' + q.tier) + ' · aUEC / SCU');
  if (!q.summaries.length) html += note('No compatible SCU averages for this quality band.');
  for (const item of q.summaries) {
    const side = item.operation === 'buy' ? 'Bids' : 'Asks';
    html +=
      row(
        side + ' · active average · ' + item.listings_count,
        item.listings_count ? num(item.price_avg) : '—',
      ) +
      row(
        'Historical · 7 d / 30 d',
        num(Number(item.price_avg_week) || null) +
          ' / ' +
          num(Number(item.price_avg_month || (!item.listings_count && item.price_avg)) || null),
      ) +
      note('Reported ' + age(item.date_modified));
  }
  return html;
}
function offer(s, q, field) {
  const comparison = compareOffer(Number(s.offer), q);
  return (
    title('Received offer · total for ' + num(Number(s.quantity)) + ' SCU') +
    field('offer', 'Offer', 'aUEC') +
    estimates(q) +
    row('Against quick sale', percent(comparison.quick)) +
    row('Against patient sale', percent(comparison.patient)) +
    row('NPC sale', num(q.sell?.total)) +
    note(
      s.offer && Number(s.offer) > 0 ? comparison.assessment : 'Enter the full offer on the centre keypad.',
      comparison.quick == null || comparison.quick < 0 ? 'warn' : 'good',
    ) +
    note(
      'Suggested prices require comparable ads with sufficient volume. Seller asks do not guarantee a sale.',
    )
  );
}
export function marketPanels({ data, s, system, commodity: c, ui, listingStatus }) {
  const { field, pad } = ui;
  const q = market(
    data,
    { commodity: c.id, quality: s.quality === '' ? null : Number(s.quality), quantity: Number(s.quantity) },
    system,
  );
  const centre =
    group(
      title(c.name),
      ...[c, pairedCommodity(c, data)]
        .filter(Boolean)
        .sort((a, b) => Number(!!b.is_raw) - Number(!!a.is_raw))
        .map((item) => btn('select', form(item), item.id, item.id === c.id)),
    ) +
    group(field('quality', 'Quality', '/ 1000'), field('quantity', 'Quantity', 'SCU')) +
    row(
      s.field === 'offer'
        ? 'Editing received offer'
        : s.field === 'quantity'
          ? 'Editing quantity'
          : 'Editing quality',
      q.tier == null ? 'Enter 0–1000' : 'UEX band Q' + q.tier,
    ) +
    pad() +
    btn('add', '+ Add to cargo', '', true);
  const pane = s.marketPane;
  let content;
  if (pane === 'Terminals')
    content =
      title('Sale destinations · aUEC') +
      (q.sales.map((p) => terminal(p, false, true)).join('') || note('No reported buyers')) +
      title('Purchase locations · aUEC') +
      (q.purchases.map((p) => terminal(p, true, true)).join('') || note('No reported stockists'));
  else if (pane === 'Listings') content = listings(q, listingStatus);
  else if (pane === 'Offer') content = offer(s, q, field);
  else content = overview(q);
  return [
    centre,
    `<div class="ind-tools">${group(...['Overview', 'Terminals', 'Listings', 'Offer'].map((p) => btn('pane', p === 'Offer' ? 'Compare offer' : p, p, pane === p)))}</div>` +
      content,
  ];
}
