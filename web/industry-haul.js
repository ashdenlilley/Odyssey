import { qualityTier, available } from './market.js';
import { routes } from './routes.js';
import { craftingUses } from './mining.js';
import { age, btn, group, money, note, num, row, stat, title } from './industry-ui.js';
import { esc, icon } from './graphics.js';
import { keyboard } from './industry-keyboard.js';

export function cargoStrip(summary, s) {
  const { used, npc, player, unpriced, unpricedNpc } = summary;
  const capacity = Number(s.capacity);
  const fill = capacity ? Math.min(100, (used / capacity) * 100) : 0;
  const count = s.lots.filter((l) => !l.sold).length;
  return `<strong>${icon('contract', 29)} Session cargo</strong>
    <span class="${capacity && used > capacity ? 'warn' : ''}">${num(used)} / ${capacity ? num(capacity) : '—'} SCU</span>
    <div class="ind-meter"><i style="width:${fill}%"></i></div>
    ${row('NPC value', unpricedNpc === count ? '—' : money(npc))}${row('Player asks', unpriced === count ? '—' : money(player))}
    <span>${unpriced} without asks · ${unpricedNpc} without NPC</span>
    ${btn('tab', 'View cargo', 'Cargo')}`;
}

export function cargoPanels({ data, s, summary, ui, free }) {
  const { field, pad } = ui;
  const { rows, npc, player, unpriced, unpricedNpc, premium, used, best, extra } = summary;
  const active = rows.filter((l) => !l.sold);
  const name = (l) => data.commodities.find((c) => c.id === l.commodity)?.name || 'Commodity #' + l.commodity;
  const lot = rows.find((l) => l.id === s.edit);
  const details = lot && [lot.commodity, lot.quantity, lot.quality].join('/');
  const left =
    group(
      title('Manifest · ' + active.length + ' aboard'),
      btn('tab', '+ New lot', 'Market'),
      btn('clear', s.confirmClear ? 'Confirm clear' : 'Clear all', '', false, !rows.length),
    ) +
    `<div class="ind-lots"><span>Material</span><span>SCU</span><span>NPC</span><span>Asks</span></div>
    <div class="scroll">${
      rows
        .map(
          (
            l,
          ) => `<button data-ind="lot" data-value="${l.id}" class="ind-lots ${s.edit === l.id ? 'lit' : ''}">
     <span>${esc(name(l))} · Q${l.quality}</span><span>${num(l.quantity)}</span><span>${l.sold ? 'Sold' : money(l.npc)}</span><span>${l.sold ? '—' : money(l.player)}</span></button>`,
        )
        .join('') || note('Select a material in Mining or Market, then tap Add to cargo.')
    }</div>`;
  const centre =
    group(title(lot ? name(lot) : 'Cargo hold'), field('capacity', 'Capacity', 'SCU')) +
    (lot
      ? group(field('editQuality', 'Quality'), field('editQuantity', 'Quantity', 'SCU'))
      : row('Free space', free == null ? 'Enter capacity' : num(free) + ' SCU')) +
    pad() +
    (lot
      ? group(
          btn('saveLot', 'Save lot', '', true),
          btn('sold', lot.sold ? 'Restore' : 'Mark sold', lot.id),
          btn('remove', s.confirmRemove ? 'Confirm' : 'Remove', lot.id),
        ) + group(btn('inspect', 'View market', details), btn('inspectCraft', 'Check crafting', details))
      : '');
  let right =
    title('Load assessment · priced lots only') +
    group(
      stat(
        'Free SCU',
        free == null ? '—' : num(free),
        Number(s.capacity) && used > Number(s.capacity) ? 'warn' : 'good',
      ),
      stat('NPC', unpricedNpc === active.length ? '—' : money(npc)),
      stat('Player asks', unpriced === active.length ? '—' : money(player)),
    ) +
    row('Without NPC / without asks', unpricedNpc + ' / ' + unpriced) +
    row('Player premium · matched lots', money(premium)) +
    row(
      'Best single destination',
      best
        ? (best.terminal.space_station_name ||
            best.terminal.city_name ||
            best.terminal.outpost_name ||
            best.terminal.name) +
            ' · ' +
            money(best.total)
        : 'No full-load quote',
    ) +
    row('Additional revenue · split load', money(extra), 'good');
  if (s.capacity && used > Number(s.capacity))
    right += note('Over capacity by ' + num(used - Number(s.capacity)) + ' SCU', 'warn');
  if (active.length) {
    right += title('Sale plan · check demand before travelling');
    for (const l of active)
      right += row(
        name(l) + ' · Q' + l.quality,
        l.stops.map((stop) => stop.terminal.name + ' · ' + num(stop.quantity) + ' SCU').join(' / ') ||
          'No quote',
      );
    right += title('Crafting candidates');
    const uses = active
      .map((l) => {
        const c = data.commodities.find((c) => c.id === l.commodity);
        const recipes = c && craftingUses(c, l.quality, data);
        return recipes?.length
          ? row(
              name(l) + ' · Q' + l.quality,
              recipes[0] + (recipes.length > 1 ? ' +' + (recipes.length - 1) : ''),
            )
          : '';
      })
      .join('');
    right += uses || note('No matching requirements in the local reference.');
  }
  return [left, centre, right];
}

function originPanel({ s, data, ui, here }) {
  if (s.field) return title('Route inputs') + ui.pad() + note('Enter returns to the location search.');
  const query = s.originQuery.toUpperCase();
  const origins = new Set(data.prices.filter((p) => p.price_buy > 0).map((p) => p.id_terminal));
  const candidates = data.terminals.filter(
    (t) =>
      origins.has(t.id) &&
      available(t) &&
      [t.name, t.displayname, t.code, t.planet_name, t.space_station_name, t.city_name, t.outpost_name].some(
        (x) => x && x.toUpperCase().includes(query),
      ),
  );
  return (
    group(
      title('Starting location'),
      btn('origin', 'Here', 'here', s.start === 'here' && !!here, !here),
      btn('origin', 'Anywhere', 'all', s.start === 'all' || (s.start === 'here' && !here)),
    ) +
    `<div class="ind-search">${icon('sensors', 25)}${esc(query || 'Find terminal, city or planet')}${btn('letter', '×', 'clear')}</div>
    <div class="scroll ind-origins">${candidates.map((t) => btn('origin', t.name + ' · ' + (t.star_system_name || '—'), t.id, s.start === t.id)).join('') || note('No supply terminals found.')}</div>` +
    keyboard(btn, s.symbols)
  );
}
export function routePanels(ctx) {
  const { s, data, here, ui, system, free } = ctx;
  const { field } = ui;
  const start = s.start === 'here' ? here : s.start === 'all' ? '' : s.start;
  const origin = typeof start === 'number' ? data.terminals.find((t) => t.id === start)?.name : start;
  const systems = s.routeSystems ?? (system ? [system] : []);
  const options = {
    start,
    capacity: free,
    budget: s.budget,
    maxSize: s.maxSize,
    systems,
    legal: s.legal,
    costs: s.costs,
    sort: s.sort,
  };
  const matches = routes(data, options);
  const centre =
    title('Trade parameters') +
    group(
      btn('originSearch', 'From · ' + (origin || 'Anywhere')),
      btn('permission', systems.join(' + ') || 'All systems'),
    ) +
    group(field('capacity', 'Hold', 'SCU'), field('maxSize', 'Max box', 'SCU')) +
    group(field('budget', 'Budget', 'aUEC'), field('costs', 'Costs', 'aUEC')) +
    row('Available after session cargo', free == null ? 'Enter capacity' : num(free) + ' SCU') +
    group(...['legal', 'restricted', 'all'].map((v) => btn('legal', v, v, s.legal === v))) +
    title('Rank by') +
    group(...['profit', 'roi', 'distance', 'freshness'].map((v) => btn('sort', v, v, s.sort === v))) +
    note('Costs count toward budget. Distance uses orbit separation or relative proximity when missing.');
  let right = title(num(matches.length) + ' profitable routes · aUEC');
  if (!free || !Number(s.budget) || !Number(s.maxSize))
    right += note(
      'Set hold capacity, investment budget and maximum container size. Cargo already on board uses hold space.',
    );
  else if (!matches.length)
    right += note(
      'No profitable loads meet these limits. Check the origin, systems, costs and market coverage.',
    );
  const page = Math.min(s.routePage, Math.max(0, Math.ceil(matches.length / 20) - 1));
  if (matches.length > 20)
    right += group(
      btn('routePage', '‹ Previous', page - 1, false, page === 0),
      title('Page ' + (page + 1)),
      btn('routePage', 'Next ›', page + 1, false, (page + 1) * 20 >= matches.length),
    );
  for (const r of matches.slice(page * 20, page * 20 + 20)) {
    const distance = r.distance == null || !r.distance ? r.proximity : num(r.distance) + ' Gm';
    right += `<div class="ind-route">${row(r.commodity.name + ' · ' + num(r.quantity) + ' SCU' + (qualityTier(r.from.quality) == null ? '' : ' · Q' + r.from.quality), '+' + money(r.profit) + ' · ' + r.roi.toFixed(1) + '% ROI', 'good')}
      ${row(r.from.terminal.name + ' → ' + r.to.terminal.name, 'Invest ' + money(r.investment))}
      ${note(distance + ' · Report ' + age(r.reported) + ' · ' + perLeg(r.from.price_buy, r.to.price_sell))}
      ${r.warnings.length ? note(r.warnings.join(' · '), 'warn') : ''}
      ${btn('inspect', 'Open market', r.commodity.id + '/' + r.quantity + '/' + (qualityTier(r.from.quality) == null ? '' : r.from.quality))}</div>`;
  }
  return [originPanel(ctx), centre, right];
}
const perLeg = (a, b) => num(a) + ' → ' + num(b) + ' / SCU';
