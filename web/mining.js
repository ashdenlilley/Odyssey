import { market, pairedCommodity, qualityTier } from './market.js';
import { age, stat } from './industry-ui.js';
import { blueprintCount, lasers, minerals, modules, recipes, version } from './industry-reference.js';

// Single-rock radar readings and gadget effects are community observations.
// See docs/industry-data.md for their sources and calibration limits.
const signatures = {
  Agricium: 3885,
  Aluminum: 4285,
  Aslarite: 3840,
  Beryl: 3540,
  Bexalite: 3600,
  Borase: 3570,
  Copper: 4240,
  Corundum: 4225,
  Gold: 3585,
  Hephaestanite: 4180,
  Ice: 4300,
  Iron: 4270,
  Laranite: 3825,
  Lindinium: 3400,
  Ouratite: 3370,
  Quantainium: 3170,
  Quartz: 4210,
  Riccite: 3385,
  Savrilium: 3200,
  Silicon: 4255,
  Stileron: 3185,
  Taranite: 3555,
  Tin: 4195,
  Titanium: 3855,
  Torite: 3900,
  Tungsten: 3870,
  Beradom: 4000,
  Feynmaline: 4000,
  Glacosite: 4000,
  Dolivine: 3000,
  Hadanite: 3000,
  Janalite: 4000,
};
const aliases = {
  Quantainium: ['Quantanium', 'Quant', 'QNT'],
  Gold: ['Au'],
  Aluminum: ['Aluminium', 'Al'],
  Copper: ['Cu'],
  Iron: ['Fe'],
  Titanium: ['Ti'],
  Tungsten: ['Wolfram', 'W'],
  Tin: ['Sn'],
};
const gadgets = {
  None: { resistance: 0, instability: 0 },
  Sabir: { resistance: -50, instability: 15 },
  Optimax: { resistance: -25, instability: 0 },
  BoreMax: { resistance: 10, instability: -70 },
  Stalwart: { resistance: 0, instability: -35 },
  Waveshift: { resistance: 0, instability: -35 },
  Okunis: { resistance: 0, instability: 0 },
};
const vessels = ['Prospector', 'MOLE', 'Golem', 'Hyūn'];
const panels = ['Scan', 'Loadout', 'Refine', 'Craft'];
const baseName = (c) => (c.name === 'Pressurized Ice' ? 'Ice' : c.name.replace(/ \((Ore|Raw)\)$/i, ''));
const positive = (x) => Number.isFinite(x) && x > 0;
const lookup = (table, key) => (Object.prototype.hasOwnProperty.call(table, key) ? table[key] : null);
const range = (value, max = Infinity) =>
  value != null && value !== '' && Number.isFinite(+value) && +value >= 0 && +value <= max ? +value : null;

export function miningInfo(c, data) {
  const name = baseName(c);
  const ref = lookup(minerals, name);
  const local = data.mining?.find((item) => item.id_commodity === c.id);
  const locations =
    local?.locations ??
    Object.entries(ref?.locations ?? {}).map(([system, names]) => system + ' · ' + names.join(', '));
  return {
    modes: local?.modes ?? ref?.modes ?? [],
    aliases: [...(lookup(aliases, name) || []), ...(local?.aliases ?? [])],
    signatures: local?.signatures ?? (lookup(signatures, name) ? [signatures[name]] : []),
    locations,
    // Legacy scan-mass estimate, not the physical container's shipping weight.
    density: local?.density ?? (ref?.modes.includes('ship') ? ref.density / 0.03 : null),
    hazard:
      local?.hazard ||
      (name === 'Quantainium' || c.is_volatile_time
        ? 'Volatile ore · watch the in-game timer and deliver promptly.'
        : c.is_explosive
          ? 'Explosive cargo'
          : c.is_volatile_qt
            ? 'Quantum travel hazard'
            : ''),
  };
}

function requirements(c, data) {
  const local = data.crafting?.filter((r) => r.id_commodity === c.id);
  if (local?.length)
    return { source: 'Local', rows: local.map((r) => [r.name, r.quality, r.quantity, 'SCU', r.effect]) };
  const direct = lookup(recipes, c.name);
  const name = direct ? c.name : c.name === 'Ice (Raw)' ? 'Pressurized Ice' : baseName(c);
  const rows = lookup(recipes, name) ?? [];
  return { source: 'Wiki', rows, refine: !!rows.length && name !== c.name };
}

export function craftingUses(c, quality, data) {
  if (typeof c === 'number') c = data.commodities.find((item) => item.id === c);
  if (!c || qualityTier(quality) == null) return [];
  const { rows, refine } = requirements(c, data);
  return rows.filter(([, min]) => +quality >= min).map(([name]) => (refine ? 'Refine → ' : '') + name);
}

export const miningDefaults = {
  mineTab: 'Scan',
  mineSource: 'Rock',
  mineMass: '',
  mineContent: '',
  mineResistance: '',
  mineInstability: '',
  mineDensity: '',
  mineFloor: '',
  mineYield: '',
  mineFees: '0',
  mineCosts: '0',
  mineShip: '',
  mineHeads: [],
  mineGadget: 'None',
  minePicker: '',
  minePage: 0,
};

// At optimal range, approximate the supplied energy per head independently.
// This avoids applying a single head's modifier to every other pilot.
export function crackability(s) {
  const mass = range(s.mineMass),
    resistance = range(s.mineResistance, 100);
  const instability = range(s.mineInstability, 100);
  const gadget = gadgets[s.mineGadget];
  const heads = s.mineHeads.filter((h) => h.laser);
  const unknown = (reason) => ({ result: 'Unknown', reason });
  if (!mass || resistance == null) return unknown('Enter mass and resistance (0–100%)');
  if (!heads.length || !gadget) return unknown('Confirm ship and active heads in Loadout');
  let watts = 0,
    delivered = 0,
    worst = 0;
  for (const head of heads) {
    const laser = lasers[head.laser];
    if (!laser || head.mods.length > laser.slots) return unknown('Check active heads');
    let power = laser.watts;
    let loss = resistance / 100;
    let jitter = instability;
    for (const part of [gadget, laser, ...head.mods.filter(Boolean).map((m) => modules[m])]) {
      if (!part) return unknown('Check module statistics');
      power *= 1 + (part.power ?? 0);
      loss *= 1 + part.resistance / 100;
      jitter *= 1 + part.instability / 100;
    }
    watts += power;
    delivered += power * Math.max(0, 1 - loss);
    worst = Math.max(worst, jitter);
  }
  const limit = delivered * 5;
  const ratio = limit / mass;
  return {
    result: ratio >= 1.15 ? 'Likely' : ratio >= 0.7 ? 'Borderline' : 'Additional power required',
    reason:
      ratio >= 1.15
        ? 'Power margin at optimal range'
        : watts * 5 >= mass
          ? 'Resistance limits energy transfer'
          : 'Rock mass exceeds available power',
    heads: heads.length,
    watts,
    delivered,
    ratio,
    limit,
    instability: instability == null ? null : worst,
  };
}

export function bestRefinery(data, raw, system) {
  if (!raw) return null;
  return (
    data.refineries
      .filter(
        (r) =>
          r.id_commodity === raw.id &&
          Number.isFinite(r.value) &&
          (!system || system === 'ALL' || r.star_system_name === system),
      )
      .sort((a, b) => b.value - a.value || b.date_modified - a.date_modified)[0] ?? null
  );
}

function priority(unit, floor, free, amount) {
  if (free === 0 || amount === 0) return 'SKIP';
  if (unit == null || floor == null || free == null) return 'UNKNOWN';
  if (unit <= 0 || unit < floor) return 'SKIP';
  if (!floor) return 'EXTRACT';
  if (unit >= 2 * floor) return 'PRIORITISE';
  return unit < 1.25 * floor ? 'LOW PRIORITY' : 'EXTRACT';
}

export function miningAssessment({ s, commodity, data, free, system }) {
  const info = miningInfo(commodity, data);
  const paired = pairedCommodity(commodity, data);
  const raw = commodity.is_raw ? commodity : paired;
  const refined = commodity.is_raw ? paired : commodity;
  const refinery = bestRefinery(data, raw, system);
  const rock = s.mineSource === 'Rock';
  const processed = !rock && !commodity.is_raw;
  const mass = range(s.mineMass),
    content = range(s.mineContent, 100);
  const density = s.mineDensity === '' ? info.density : range(s.mineDensity);
  const recovery = rock
    ? mass && content != null && density
      ? (mass * content) / (100 * density)
      : null
    : range(s.quantity);
  const amount = rock && free != null && recovery != null ? Math.min(free, recovery) : recovery;
  const yieldPct = range(s.mineYield, 100),
    fees = range(s.mineFees),
    costs = range(s.mineCosts);
  // Yield is the final quoted yield. Showing the station bonus separately
  // avoids counting a bonus already applied by the refinery twice.
  const output = processed ? amount : amount != null && yieldPct != null ? (amount * yieldPct) / 100 : null;
  const quote = (item, qty) =>
    item && positive(qty)
      ? market(data, { commodity: item.id, quantity: qty, quality: s.quality }, system)
      : null;
  const rawQuote = processed ? null : quote(raw, amount);
  const refinedQuote = quote(refined, output);
  const rawValue = rawQuote?.sell?.total ?? null;
  const gross = refinedQuote?.sell?.total ?? null;
  const net = processed
    ? gross
    : gross != null && fees != null && costs != null
      ? gross - fees - costs
      : null;
  const best = rawValue == null ? net : net == null ? rawValue : Math.max(rawValue, net);
  const unit = positive(amount) && best != null ? best / amount : null;
  const floor = range(s.mineFloor);
  return {
    info,
    raw,
    refined,
    rawQuote,
    refinedQuote,
    refinery,
    rock,
    processed,
    density,
    recovery,
    amount,
    output,
    rawValue,
    net,
    unit,
    floor,
    recommendation: priority(unit, floor, free, amount),
    crack: info.modes.includes('ship')
      ? crackability(s)
      : { result: 'Unknown', reason: 'Requires a ship-mining deposit' },
  };
}

export function miningAction(s, action, value, ctx) {
  switch (action) {
    case 'mine-tab':
      if (panels.includes(value)) s.mineTab = value;
      s.minePicker = '';
      s.minePage = 0;
      break;
    case 'mine-source':
      s.field = '';
      s.mineSource = value;
      break;
    case 'mine-page':
      s.minePage = +value;
      break;
    case 'mine-ship':
      if (!vessels.includes(value)) return;
      s.mineShip = value;
      s.mineHeads = Array.from({ length: value === 'MOLE' ? 3 : 1 }, () => ({
        laser: value === 'Golem' ? 'Pitman' : '',
        mods: [],
      }));
      s.minePicker = '';
      break;
    case 'mine-picker':
      s.minePicker = value;
      break;
    case 'mine-part': {
      const [kind, head, slot] = s.minePicker.split('/');
      if (kind === 'gadget') s.mineGadget = value;
      if (kind === 'laser') s.mineHeads[head] = { laser: value, mods: [] };
      if (kind === 'mod') s.mineHeads[head].mods[slot] = value;
      s.minePicker = '';
      break;
    }
    case 'mine-transfer': {
      const a = miningAssessment(ctx);
      const qty = +value === a.raw?.id ? a.amount : +value === a.refined?.id ? a.output : null;
      if (!positive(qty)) return;
      ctx.select(+value);
      const rounded = Math.round(qty * 1000) / 1000;
      s.quantity = String(a.rock && ctx.free != null ? Math.min(ctx.free, rounded) : rounded);
      s.mineTab = 'Scan';
      s.mineSource = 'Lot';
      break;
    }
  }
}

function transferButtons({ ui }, a) {
  const { btn, group, num } = ui;
  const transfer = (item, qty, label) =>
    item && qty >= 0.001 ? btn('mine-transfer', 'Use ' + num(qty) + ' ' + label, item.id, true) : '';
  const actions = [
    a.rock && transfer(a.raw, a.amount, 'raw SCU'),
    !a.processed && transfer(a.refined, a.output, 'refined SCU'),
  ].filter(Boolean);
  return actions.length ? group(...actions) : '';
}

function scanInputs(ctx, a) {
  const { commodity, s, ui, free } = ctx;
  const { field, title, group, row, note, btn, num } = ui;
  const material = group(
    title(commodity.name),
    btn('mine-source', 'Rock', 'Rock', a.rock),
    btn('mine-source', 'Extracted', 'Lot', !a.rock),
  );
  const common =
    group(field('quality', 'Quality', '/ 1000'), field('capacity', 'Hold', 'SCU')) +
    group(
      field('mineFloor', 'Min value', '/ SCU'),
      title(free == null ? 'Confirm capacity' : num(free) + ' SCU free'),
    );
  if (!a.rock) {
    const other = commodity.is_raw ? a.refined : a.raw;
    return (
      material +
      group(
        field('quantity', 'Quantity', 'SCU'),
        other ? btn('select', commodity.is_raw ? 'Switch to refined' : 'Switch to raw', other.id) : '',
      ) +
      common +
      btn('add', '+ Add to cargo', '', true, !positive(+s.quantity)) +
      note('Verify the form, quantity and quality before adding the lot.')
    );
  }
  return (
    material +
    group(field('mineMass', 'Rock mass', 'kg'), field('mineContent', 'Composition', '%')) +
    group(field('mineResistance', 'Resistance', '%'), field('mineInstability', 'Instability', '%')) +
    common +
    transferButtons(ctx, a) +
    (a.density
      ? row('Mass / SCU · estimate', num(a.density) + ' kg')
      : note('Set mass per SCU under Refine or enter extracted quantity.', 'warn'))
  );
}

function crackSummary({ ui }, crack) {
  const { row, note } = ui;
  return (
    row('Can I crack it?', crack.result, crack.result === 'Likely' ? 'good' : 'warn') +
    note(crack.reason + (crack.ratio != null ? ' · ' + Math.round(100 * crack.ratio) + '% of threshold' : ''))
  );
}

function scanResults(ctx, a) {
  const { commodity, ui, free } = ctx;
  const { row, group, title, note, money, num } = ui;
  const quote = commodity.is_raw ? a.rawQuote : a.refinedQuote;
  const advisory = a.recommendation;
  const caution = [];
  if (a.info.hazard && !a.processed) caution.push(a.info.hazard);
  if (a.rock && a.crack.result === 'Additional power required') caution.push('Add power before extraction.');
  if (a.rock && +ctx.s.mineInstability > 0) caution.push('Monitor charge for instability.');
  if (a.rock && a.recovery > a.amount) caution.push(num(a.recovery) + ' SCU estimated. Limited by free space.');
  if (a.rock && (range(ctx.s.mineContent, 100) == null || !+ctx.s.mineMass))
    caution.push('Enter mass and composition (0–100%).');
  if (a.rock && ctx.s.mineInstability > 100) caution.push('Instability must be 0–100%.');
  if (free == null || a.floor == null) caution.push('Set hold and minimum value per SCU to rank.');
  if (a.refined && !a.processed && a.amount != null && a.output == null)
    caution.push('Set quoted yield (0–100%) under Refine.');
  const signatures = a.info.signatures.join(' / ');
  const reported = (q) => (q?.sell ? ' · ' + age(q.sell.date_modified) : '');
  return (
    group(
      stat(
        'Collection · NPC',
        advisory,
        advisory === 'PRIORITISE' || advisory === 'EXTRACT' ? 'good' : 'warn',
      ),
      stat('Value / SCU', money(a.unit)),
      stat(a.rock ? 'Recoverable SCU' : 'Lot SCU', num(a.amount)),
    ) +
    (caution.length ? note(caution.join(' '), 'warn') : '') +
    title('Terminal value · aUEC') +
    (!a.processed ? row('Raw sale' + reported(a.rawQuote), money(a.rawValue)) : '') +
    (a.refined
      ? row(
          (a.processed ? 'Sale' : 'Refined net') +
            (a.output == null ? '' : ' · ' + num(a.output) + ' SCU') +
            reported(a.refinedQuote),
          money(a.net),
        )
      : '') +
    row(
      'Player · ' + commodity.name + ' · bids / asks',
      money(quote?.quick) + ' / ' + money(quote?.patient),
    ) +
    note('Asks are unconfirmed. A dash means insufficient evidence.') +
    (a.rock ? crackSummary(ctx, a.crack) : '') +
    row('Radar signature · estimate', signatures ? signatures + ' RS' : 'Unknown') +
    (a.info.locations.length
      ? title('Reported mining locations') + a.info.locations.map((l) => note(l)).join('')
      : note('No location reference.'))
  );
}

function loadout(ctx, a) {
  const { s, ship, ui } = ctx;
  const { btn, group, row, title, num, note } = ui;
  const size = s.mineShip === 'MOLE' ? 2 : 1;
  let centre = '';
  if (s.minePicker) {
    const [kind, i, n] = s.minePicker.split('/');
    let names = Object.keys(gadgets);
    if (kind === 'laser')
      names = [
        '',
        ...Object.keys(lasers).filter(
          (k) => lasers[k].size === size && k !== 'Pitman' && (k !== 'Hyūn' || s.mineShip === 'Hyūn'),
        ),
      ];
    if (kind === 'mod') names = ['', ...Object.keys(modules)];
    const label =
      kind === 'gadget'
        ? 'Rock gadget'
        : 'Head ' + (+i + 1) + (kind === 'mod' ? ' · module ' + (+n + 1) : '');
    centre += group(title(label), btn('mine-picker', 'Cancel'));
    for (let k = 0; k < names.length; k += 4)
      centre += group(...names.slice(k, k + 4).map((name) => btn('mine-part', name || 'Off', name)));
  } else {
    const suggested = vessels.find((v) => ship?.toLowerCase().includes(v.toLowerCase()));
    centre +=
      title('Confirm ship' + (suggested ? ' · reported ' + suggested : '')) +
      group(...vessels.map((v) => btn('mine-ship', v, v, v === s.mineShip, v === s.mineShip)));
    s.mineHeads.forEach((h, i) => {
      const laser = lasers[h.laser];
      centre += group(
        btn(
          'mine-picker',
          i + 1 + ' · ' + (h.laser || 'Head off'),
          'laser/' + i,
          !!laser,
          s.mineShip === 'Golem',
        ),
        ...Array.from({ length: laser?.slots ?? 0 }, (_, n) =>
          btn('mine-picker', h.mods[n] || 'Slot ' + (n + 1), 'mod/' + i + '/' + n, !!h.mods[n]),
        ),
      );
    });
    centre +=
      btn('mine-picker', 'Gadget · ' + s.mineGadget, 'gadget') +
      note(
        'Only enable participating heads. Select a slot to fit a module. Active boosts assume simultaneous use.',
      );
  }
  const c = a.crack;
  let right =
    title('Ship laser estimate · ' + version) +
    crackSummary(ctx, c) +
    group(
      stat('Active heads', num(c.heads)),
      stat('Delivered W', num(c.delivered)),
      stat('Max mass · kg', num(c.limit)),
    ) +
    row('Peak power', num(c.watts) + ' W') +
    row('Highest adjusted instability', num(c.instability) + '%');
  for (const h of s.mineHeads.filter((h) => h.laser)) {
    const laser = lasers[h.laser];
    right += row(h.laser, laser.watts + ' W · ' + laser.resistance + '% resistance');
    for (const name of h.mods.filter(Boolean)) {
      const m = modules[name];
      right += row(
        name + (m.duration ? ' · ' + m.duration + ' s' : ''),
        num(m.power * 100) + '% power · ' + m.resistance + '% resistance',
      );
    }
  }
  const g = gadgets[s.mineGadget];
  if (s.mineGadget !== 'None')
    right += row(s.mineGadget, g.resistance + '% resistance · ' + g.instability + '% instability');
  right +=
    note('Community model at optimal range. Verify in game. Gadget data includes 4.10.3 estimates.') +
    note('Equipment · https://api.star-citizen.wiki/');
  return [centre, right];
}

function refining(ctx, a) {
  const { ui } = ctx;
  const { group, field, row, title, note, money, num } = ui;
  const station = a.refinery;
  const centre =
    title('Work order · ' + ctx.commodity.name) +
    group(field('mineYield', 'Final yield', '%'), field('mineDensity', 'Mass / SCU', 'kg')) +
    group(field('mineFees', 'Refinery fees', 'aUEC'), field('mineCosts', 'Other costs', 'aUEC')) +
    row('Applied scan mass / SCU', num(a.density) + ' kg') +
    note(
      'Use the final quoted yield including bonuses. Clear mass / SCU to use the legacy density estimate.',
    ) +
    transferButtons(ctx, a);
  const right =
    title('Refining comparison · aUEC') +
    group(
      stat('Raw SCU', num(a.processed ? null : a.amount)),
      stat('Refined SCU', num(a.output)),
      stat('Net value', money(a.net)),
    ) +
    row('Raw terminal', a.rawQuote?.sell?.terminal.name ?? '—') +
    row('Refined terminal', a.refinedQuote?.sell?.terminal.name ?? '—') +
    row('Gain over raw sale', a.rawValue != null && a.net != null ? money(a.net - a.rawValue) : '—') +
    title('Best reported yield bonus') +
    (station
      ? row(
          station.space_station_name || station.terminal_name,
          (station.value > 0 ? '+' : '') + num(station.value) + '% · ' + age(station.date_modified),
        )
      : note('No matching refinery reports.')) +
    (a.processed
      ? note('Already processed. Select the raw form to calculate a work order.', 'warn')
      : note(
          'The bonus is shown for comparison only. Verify the current work order, fees and travel costs.',
        )) +
    note(
      'Nominal recovery assumes complete separation. Inert material, inaccessible fragments and patch changes can reduce yield.',
    );
  return [centre, right];
}

function crafting({ s, data, commodity, ui }) {
  const { group, field, title, row, note, num, btn } = ui;
  const { source, rows, refine } = requirements(commodity, data);
  const known = qualityTier(s.quality) != null;
  const matches = known ? rows.filter((r) => r[1] <= +s.quality) : [];
  const sorted = known ? [...matches, ...rows.filter((r) => r[1] > +s.quality)] : rows;
  const pages = Math.max(1, Math.ceil(rows.length / 5));
  const page = Math.min(s.minePage, pages - 1);
  const centre =
    title('Blueprint inputs · ' + commodity.name) +
    group(field('quality', 'Quality', '/ 1000'), field('quantity', 'Lot', 'SCU')) +
    row('Meets material quality', known ? matches.length + ' / ' + rows.length : 'Enter quality') +
    (refine
      ? note('These uses require refined material. Confirm quality and quantity after refining.', 'warn')
      : '') +
    note(
      'Each entry covers one ingredient. Check other materials, alternative inputs and unlocks at the fabricator.',
    ) +
    note(
      source === 'Wiki'
        ? 'Star Citizen Wiki · https://api.star-citizen.wiki/ · ' +
            num(blueprintCount) +
            ' blueprints · ' +
            version
        : 'Local crafting reference',
    ) +
    group(
      btn('mine-page', 'Previous', page - 1, false, page === 0),
      title(page + 1 + ' / ' + pages),
      btn('mine-page', 'Next', page + 1, false, page === pages - 1),
    );
  let right = title('Quality requirements · affected properties');
  for (const [name, min, amount, unit, effect, choice] of sorted.slice(page * 5, page * 5 + 5)) {
    const qualifies = known && +s.quality >= min;
    const short = !refine && unit === 'SCU' && positive(+s.quantity) && +s.quantity < amount;
    right +=
      row(
        name,
        'Q' + min + '+ · ' + num(amount) + ' ' + unit,
        !known ? '' : qualifies && !short ? 'good' : 'warn',
      ) +
      note(
        [
          choice ? 'Alternative ingredient' : '',
          short ? 'Short quantity' : '',
          known && !qualifies ? 'Low quality' : '',
          effect,
        ]
          .filter(Boolean)
          .join(' · ') || 'No listed effect',
      );
  }
  if (!rows.length) right += note('No matching blueprint in this reference.');
  return [centre, right];
}

export function miningPanels(ctx) {
  const { s, ui } = ctx;
  const tabs = ui.group(...panels.map((p) => ui.btn('mine-tab', p, p, s.mineTab === p)));
  const a = miningAssessment(ctx);
  const [centre, right] =
    s.mineTab === 'Loadout'
      ? loadout(ctx, a)
      : s.mineTab === 'Refine'
        ? refining(ctx, a)
        : s.mineTab === 'Craft'
          ? crafting(ctx)
          : [scanInputs(ctx, a), scanResults(ctx, a)];
  return ['<div class="ind-tools">' + tabs + '</div>' + centre, right];
}
