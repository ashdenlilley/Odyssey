import catalogue from './commodities.json' with { type: 'json' };
import { esc, icon } from './graphics.js';
import { keyboard, editNumber, editText } from './industry-keyboard.js';
import { btn, group, note, title, numericUI, header, dataStatus } from './industry-ui.js';
import { available, pairedCommodity } from './market.js';
import { marketPanels } from './industry-market.js';
import { manifest, updateLots } from './manifest.js';
import { cargoStrip, cargoPanels, routePanels } from './industry-haul.js';
import { miningInfo, miningPanels, miningDefaults, miningAction } from './mining.js';

const prefsKey = 'odyssey.industry.v1';
const normalize = (text) =>
  String(text)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
const el = (id) => document.getElementById('ind-' + id);
const now = () => Date.now() / 1000;
function preferences() {
  try {
    const prefs = JSON.parse(localStorage.getItem(prefsKey));
    if (Array.isArray(prefs?.favourites) && Array.isArray(prefs.recent))
      return {
        favourites: prefs.favourites.filter(Number.isInteger),
        recent: prefs.recent.filter(Number.isInteger),
      };
  } catch {}
  return { favourites: [], recent: [] };
}
function indexResources(data) {
  return data.commodities.filter(available).map((c) => {
    const { aliases, signatures, modes } = miningInfo(c, data);
    return {
      c,
      terms: [c.name, c.code, ...aliases, ...signatures].filter(Boolean).map(normalize),
      modes,
      signatures,
    };
  });
}
function search({ s, ui }, index) {
  if (s.tab === 'Mining' && s.field)
    return (
      group(title('Numeric entry'), btn('search', 'Resource search')) +
      ui.pad() +
      note('Enter returns to the resource keyboard.')
    );
  const term = normalize(s.query);
  const order = [...s.favourites, ...s.recent];
  const rank = (id) => {
    const i = order.indexOf(id);
    return i < 0 ? Infinity : i;
  };
  const results = index
    .filter(({ c, terms, modes }) => {
      if (s.filter === '★' && !s.favourites.includes(c.id)) return false;
      if (s.filter === 'recent' && !s.recent.includes(c.id)) return false;
      if (s.filter === 'trade' && !c.is_buyable && !c.is_sellable) return false;
      if (['ship', 'roc', 'hand'].includes(s.filter) && !modes.includes(s.filter)) return false;
      return terms.some((t) => t.includes(term));
    })
    .sort((a, b) => {
      if (term) {
        const priority = (item) =>
          item.terms[0] === term
            ? 0
            : item.terms.includes(term)
              ? 1
              : item.terms[0].startsWith(term)
                ? 2
                : item.terms.some((t) => t.startsWith(term))
                  ? 3
                  : 4;
        return priority(a) - priority(b) || a.c.name.localeCompare(b.c.name);
      }
      if (s.filter === 'recent') return s.recent.indexOf(a.c.id) - s.recent.indexOf(b.c.id);
      return rank(a.c.id) - rank(b.c.id) || a.c.name.localeCompare(b.c.name);
    });
  return (
    `<div class="ind-search">${icon('sensors', 25)}<span>${esc(s.query || 'Resource · code · signature')}</span><small>${results.length}</small>${btn('letter', '×', 'clear')}</div>` +
    group(
      ...['all', 'ship', 'roc', 'hand', 'trade', 'recent', '★'].map((f) =>
        btn('filter', f, f, s.filter === f),
      ),
    ) +
    `<div class="scroll ind-results">${
      results
        .map(({ c, signatures }) => {
          const fav = s.favourites.includes(c.id);
          return `<div><button data-ind="star" data-value="${c.id}" aria-label="${fav ? 'Unfavourite' : 'Favourite'} ${esc(c.name)}" class="${fav ? 'warn' : ''}">${fav ? '★' : '☆'}</button>
        <button data-ind="select" data-value="${c.id}" class="${c.id === s.selected ? 'lit' : ''}">${esc(c.name)}
        <small>${esc(/^\d+$/.test(term) && signatures.length ? 'RS ' + signatures.join(' / ') : c.code)}</small></button></div>`;
        })
        .join('') || note('No matches. Try another filter or clear the search.')
    }</div>` +
    keyboard(btn, s.symbols)
  );
}
function systemMenu(s, systems, current) {
  const multi = s.overlay === 'permission';
  return (
    group(title(multi ? 'Permitted route systems' : 'Terminal system'), btn('close', 'Done')) +
    (multi
      ? note('Choose one or more systems for both ends of the journey.')
      : btn(
          'system',
          'Current · ' + (current || 'Unreported'),
          'current',
          s.system === 'current',
          !current,
        )) +
    btn('system', 'All systems', '', multi ? !s.routeSystems.length : !s.system) +
    systems
      .map((name) => btn('system', name, name, multi ? s.routeSystems.includes(name) : s.system === name))
      .join('')
  );
}
export function createIndustry({ paint, send, notice }) {
  let data = {
    state: 'UNAVAILABLE',
    commodities: catalogue,
    prices: [],
    rawPrices: [],
    marketplace: [],
    terminals: [],
    refineries: [],
    mining: [],
    crafting: [],
    listings: new Map(),
  };
  const s = {
    ...miningDefaults,
    ...preferences(),
    selected: 33,
    tab: 'Market',
    marketPane: 'Overview',
    query: '',
    originQuery: '',
    filter: 'all',
    symbols: false,
    field: 'quality',
    replace: true,
    quality: '0',
    quantity: '1',
    offer: '',
    lots: [],
    capacity: '',
    start: 'here',
    system: '',
    routeSystems: null,
    legal: 'legal',
    maxSize: '32',
    budget: '',
    costs: '0',
    sort: 'profit',
    routePage: 0,
  };
  let index,
    opened = false,
    places = [],
    ship = '',
    timer,
    fetchTimer,
    redraw,
    ctx;
  const status = new Map();
  function save() {
    try {
      localStorage.setItem(prefsKey, JSON.stringify({ favourites: s.favourites, recent: s.recent }));
    } catch {}
  }
  function inspect(force = false) {
    clearTimeout(fetchTimer);
    if (!opened || !window.ipc || s.tab === 'Routes') return;
    const ids = s.tab === 'Cargo' ? s.lots.filter((l) => !l.sold).map((l) => l.commodity) : [s.selected];
    const items = [
      ...new Set(
        ids.map((id) => data.commodities.find((c) => available(c) && c.id === id)?.id_item).filter(Boolean),
      ),
    ];
    const queue = items.filter((item) => {
      const prev = status.get(item);
      if (!prev) return true;
      const elapsed = now() - prev.requested;
      return prev.pending ? elapsed >= 45 : force || elapsed >= (prev.error ? 60 : 300);
    });
    function next() {
      const item = queue.shift();
      if (!item) return;
      status.set(item, { pending: true, requested: now(), updated: status.get(item)?.updated });
      send('industry_listings', { item });
      if (s.marketPane === 'Listings') render();
      if (queue.length) fetchTimer = setTimeout(next, 2100);
    }
    if (queue.length) fetchTimer = setTimeout(next, 180);
  }
  function expireListings() {
    // Quotes are short-lived. An item can sit in the hold for a long time
    // without the pilot ever returning to its Market screen.
    for (const [item, check] of status) {
      if (check.updated && now() - check.updated >= 300 && data.listings.has(item)) {
        const listings = new Map(data.listings);
        listings.delete(item);
        data = { ...data, listings };
      }
    }
  }
  function receive(event, payload) {
    if (event === 'industry_listings') {
      const { item, listings, error, updated } = payload;
      // A failed real-time check must never leave a suggestion backed by
      // unverified advertisements. Historical bulk data stays available.
      data = { ...data, listings: new Map(data.listings).set(item, error ? [] : listings) };
      status.set(item, { error, updated, requested: now() });
    } else {
      data = { ...data, ...payload };
      if (payload.error && !payload.state && opened) notice(payload.error);
      if (payload.commodities || payload.mining) index = null;
      if (payload.commodities) {
        if (!data.commodities.some((c) => available(c) && c.id === s.selected))
          s.selected = data.commodities.find(available)?.id;
        inspect();
      }
    }
    // Batch quick cache deliveries and never rerender the cockpit for a market event.
    if (opened && !redraw)
      redraw = requestAnimationFrame(() => {
        redraw = null;
        render();
      });
  }
  function observe(frame) {
    const next = frame.actor?.state?.location?.hierarchy?.map((l) => l.display_name).filter(Boolean) || [];
    const vehicle = frame.vehicle?.state;
    const identity = vehicle?.name || vehicle?.class_name || '';
    if (ship === identity && places.length === next.length && places.every((p, i) => p === next[i])) return;
    places = next;
    ship = identity;
    if (opened) render();
  }
  function select(id) {
    const c = data.commodities.find((c) => available(c) && c.id === Number(id));
    if (!c) return;
    if (s.selected !== c.id) {
      s.offer = '';
      s.minePage = 0;
      if (pairedCommodity(c, data)?.id !== s.selected) s.mineDensity = '';
    }
    s.selected = c.id;
    s.recent = [c.id, ...s.recent.filter((other) => other !== c.id)].slice(0, 16);
    save();
    inspect();
  }
  function render() {
    if (!opened) return;
    expireListings();
    const systems = [
      ...new Set(
        data.terminals
          .filter(available)
          .map((t) => t.star_system_name)
          .filter(Boolean),
      ),
    ].sort();
    const current = systems.find((n) => places.some((p) => normalize(p) === normalize(n))) || '';
    // Never silently widen a current-system restriction after a disconnect.
    const system = s.system === 'current' ? current || 'Unreported' : s.system;
    const here = places.filter((p) => normalize(p) !== normalize(current)).at(-1) || '';
    const commodity = data.commodities.find((c) => c.id === s.selected);
    const summary = manifest(data, s.lots, s.capacity, system);
    const free = s.capacity === '' ? null : summary.remaining;
    ctx = {
      s,
      data,
      summary,
      commodity,
      free,
      system,
      here,
      ship,
      ui: numericUI(s),
      select,
      listingStatus: status.get(commodity?.id_item),
    };
    paint('ind-head', header(s, data, system, places.at(-1)));
    let left, centre, right;
    if (s.tab === 'Cargo') [left, centre, right] = cargoPanels(ctx);
    else if (s.tab === 'Routes') [left, centre, right] = routePanels(ctx);
    else {
      index ??= indexResources(data);
      left = search(ctx, index);
      if (commodity) [centre, right] = s.tab === 'Mining' ? miningPanels(ctx) : marketPanels(ctx);
      else centre = right = note('Commodity catalogue unavailable.');
    }
    if (s.overlay) right = s.overlay === 'status' ? dataStatus(data) : systemMenu(s, systems, current);
    paint('ind-left', left);
    paint('ind-centre', centre);
    paint('ind-right', right);
    paint('ind-strip', cargoStrip(summary, s));
  }
  function focus(key) {
    s.field = key;
    s.replace = true;
    s.symbols = false;
  }
  function editLot(id) {
    const lot = s.lots.find((l) => l.id === Number(id));
    s.edit = lot?.id;
    s.editQuality = lot?.quality?.toString() ?? '';
    s.editQuantity = lot?.quantity.toString() ?? '';
    focus(lot ? 'editQuantity' : 'capacity');
  }
  function tab(name) {
    s.tab = name;
    s.overlay = '';
    s.symbols = false;
    if (name === 'Cargo') editLot(s.edit || s.lots.at(-1)?.id);
    else focus(name === 'Market' ? (s.marketPane === 'Offer' ? 'offer' : 'quality') : '');
    inspect();
  }
  function action(action, value) {
    if (!opened) return;
    if (action !== 'clear') s.confirmClear = false;
    if (action !== 'remove') s.confirmRemove = false;
    if (['origin', 'digit', 'system', 'sort', 'legal'].includes(action)) s.routePage = 0;
    switch (action) {
      case 'tab':
        tab(value);
        break;
      case 'refresh':
        if (!window.ipc) return notice('Open the desktop app to synchronise UEX data');
        send('industry_refresh');
        inspect(true);
        break;
      case 'systems':
      case 'status':
      case 'permission':
        if (action === 'permission') s.routeSystems ??= ctx.system ? [ctx.system] : [];
        s.overlay = s.overlay === action ? '' : action;
        break;
      case 'close':
        s.overlay = '';
        break;
      case 'system':
        if (s.overlay === 'permission')
          s.routeSystems = !value
            ? []
            : s.routeSystems.includes(value)
              ? s.routeSystems.filter((n) => n !== value)
              : [...s.routeSystems, value];
        else {
          s.system = value;
          s.routeSystems = null;
          s.overlay = '';
        }
        break;
      case 'filter':
        s.filter = value;
        if (value === 'recent' || value === '★') s.query = '';
        break;
      case 'letter': {
        const key = s.tab === 'Routes' ? 'originQuery' : 'query';
        s[key] = editText(s[key], value);
        break;
      }
      case 'search':
      case 'originSearch':
        focus('');
        break;
      case 'symbols':
        s.symbols = !s.symbols;
        break;
      case 'star': {
        const id = Number(value);
        s.favourites = s.favourites.includes(id)
          ? s.favourites.filter((n) => n !== id)
          : [id, ...s.favourites];
        save();
        break;
      }
      case 'select':
        select(value);
        focus(s.tab === 'Market' ? 'quality' : '');
        if (s.marketPane === 'Offer') s.marketPane = 'Overview';
        break;
      case 'pane':
        s.marketPane = value;
        focus(value === 'Offer' ? 'offer' : 'quality');
        break;
      case 'field':
        focus(value);
        break;
      case 'digit': {
        const [key, digit] = value.split('/');
        if (!key || key !== s.field || typeof s[key] !== 'string') return;
        if (digit === 'Enter') {
          focus(
            s.tab === 'Market'
              ? key === 'quality'
                ? 'quantity'
                : key === 'quantity'
                  ? 'quality'
                  : 'offer'
              : s.tab === 'Cargo'
                ? s.edit
                  ? 'editQuantity'
                  : 'capacity'
                : '',
          );
        } else {
          s[key] = editNumber(s[key], key, digit, s.replace);
          s.replace = false;
        }
        break;
      }
      case 'add':
      case 'saveLot': {
        const added = action === 'add';
        const next = updateLots(
          s.lots,
          added ? 'add' : 'edit',
          added
            ? { commodity: s.selected, quantity: s.quantity, quality: s.quality }
            : { id: s.edit, quantity: s.editQuantity, quality: s.editQuality },
        );
        if (next === s.lots) return notice('Enter a positive quantity and quality from 0 to 1000');
        s.lots = next;
        if (added) s.edit = next.at(-1).id;
        else inspect();
        notice(added ? 'Lot added to session cargo' : 'Cargo lot updated');
        break;
      }
      case 'lot':
        editLot(value);
        break;
      case 'clear':
      case 'sold':
      case 'remove':
        if (action === 'clear' && !s.confirmClear) {
          s.confirmClear = true;
          break;
        }
        if (action === 'remove' && !s.confirmRemove) {
          s.confirmRemove = true;
          break;
        }
        s.lots = updateLots(s.lots, action, Number(value));
        s.confirmClear = s.confirmRemove = false;
        editLot(action === 'sold' ? value : s.lots.at(-1)?.id);
        inspect();
        break;
      case 'origin':
        s.start = ['all', 'here'].includes(value) ? value : Number(value);
        break;
      case 'legal':
      case 'sort':
        s[action] = value;
        break;
      case 'routePage':
        s.routePage = Number(value);
        break;
      case 'inspectCraft':
      case 'inspect': {
        const [id, qty, quality] = value.split('/');
        select(id);
        if (s.selected !== Number(id)) return notice('Material unavailable in this catalogue');
        s.quantity = qty;
        s.quality = quality;
        s.offer = '';
        s.marketPane = 'Overview';
        if (action === 'inspectCraft') {
          miningAction(s, 'mine-tab', 'Craft', ctx);
          tab('Mining');
        } else tab('Market');
        break;
      }
      default:
        if (action === 'mine-tab' || action === 'mine-transfer' || action === 'mine-source') focus('');
        miningAction(s, action, value, ctx);
    }
    render();
    if (
      [
        'tab',
        'pane',
        'mine-tab',
        'mine-transfer',
        'mine-page',
        'mine-picker',
        'mine-part',
        'inspect',
        'inspectCraft',
        'status',
        'systems',
        'system',
        'permission',
        'close',
        'routePage',
        'sort',
        'legal',
        'origin',
        'select',
      ].includes(action)
    ) {
      el('right').scrollTop = 0;
      if (
        ['tab', 'mine-tab', 'mine-transfer', 'mine-picker', 'mine-part', 'inspect', 'inspectCraft'].includes(
          action,
        )
      )
        el('centre').scrollTop = 0;
    }
    if (['tab', 'letter', 'filter'].includes(action)) el('left').querySelector('.scroll')?.scrollTo(0, 0);
  }
  return {
    receive,
    observe,
    action,
    show(frame) {
      observe(frame);
      opened = true;
      render();
      inspect();
      timer = setInterval(() => {
        render();
        inspect();
      }, 30000);
    },
    hide() {
      opened = false;
      s.confirmClear = s.confirmRemove = false;
      clearInterval(timer);
      clearTimeout(fetchTimer);
    },
  };
}
