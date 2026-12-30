import { PipTracker } from './allocations.js';
import { editPips, syncPanel, resetPanel } from './pip-panel.js';
import { FlightRecorder } from './recorder.js';
import { Watch, labels, Feedback } from './monitor.js';
import { Transit, transitPanels, demoTrip, tunnel } from './quantum.js';
import { cockpitOptions, useLayout, applyLayout, remember, layoutMenu, layoutChoice } from './layouts.js';
import { Approach } from './approach.js';
import { Survival, survivalLabels } from './survival.js';
import { preferences, adjustPref, guidancePanel } from './guidance.js';
import { landing, views, demoDescent } from './landing.js';
import { observeSystems, serverBadge, weaponMarkers } from './systems.js';
import { installGlass } from './glass.js';
import { applyTheme, swatch } from './themes.js';
import { openShowcase } from './showcase.js';
import { combat } from './combat.js';
import { linkBadge, linkDialog, showLink } from './link.js';
import { bearingTape } from './heading.js';
import { compass } from './instruments.js';
import { signals } from './signals.js';
import logo from '../assets/odyssey.svg';
import { touchBridge } from './touch.js';
import { guardWheel } from './wheel.js';
import { createIndustry } from './industry.js';
import { Pilot } from './pilot.js';
import { station, preview, away, performancePanel, shortcuts } from './stations.js';
import { displaySettings } from './displays.js';
import { edgePanel, showEdge, previewContact, endTrialClock } from './edge.js';
import {
  audioPreferences,
  restoreAudio,
  armAudio,
  announce,
  processAudio,
  resetAudio,
  audioPanel,
  bindAudio,
} from './alerts.js';
import { keyEditor, masterButton, previewKeys } from './quick.js';
import morphdom from 'morphdom';
import appInfo from '../package.json' with { type: 'json' };
import './fonts.js';
import { Hologram } from './hologram.js';
import { makers, themes, themeFor, identify, maker, title, sample, actions, slug } from './data.js';
import { icon, esc, faces, meter, reticle } from './graphics.js';
import { panel, pages, demoToggle, withDemoPower } from './panels.js';

document.querySelector('link[rel=icon]').href = logo;
const $ = (id) => document.getElementById(id);
const resize = () => $('deck').style.setProperty('--scale', Math.min(innerWidth / 2560, innerHeight / 720));
resize();
addEventListener('resize', resize);
const native = !!window.ipc;
const send = (cmd, args = {}) => window.ipc?.postMessage(JSON.stringify({ cmd, ...args }));
let stored = {};
try {
  stored = JSON.parse(localStorage.getItem('odyssey') || '{}') || {};
} catch {}
const approach = new Approach(),
  survival = new Survival(),
  transit = new Transit(),
  watch = new Watch(),
  feedback = new Feedback();
const s = {
  recorder: new FlightRecorder(),
  pips: new PipTracker(),
  options: cockpitOptions(stored.cockpit),
  assist: preferences(stored.assist),
  sides: ['Power Management', 'Configuration'].map((p, i) => ({
    page: pages.includes(stored.pages?.[i]) ? stored.pages[i] : p,
    tab: 'Gunnery',
  })),
  models: [],
  manual: '',
  theme: stored.paletteVersion === 4 && [...themes, 'mono'].includes(stored.theme) ? stored.theme : '',
  tracking: stored.tracking ?? true,
  demo: true,
  frame: sample(),
  status: 'demo',
  message: '',
  connected: false,
  enabled: false,
  api: [],
  keys: [],
  keyConfig: previewKeys(),
  edge: { enabled: false },
  session: 0,
  available(id) {
    return this.keys.includes(id) || this.api.some((a) => a.name === (actions[id] || id));
  },
};
let lastSettings, volumeTimer;
function save() {
  const settings = {
    theme: s.theme,
    tracking: s.tracking,
    pages: (s.layout?.sides ?? s.sides).map((a) => a.page),
    cockpit: s.options,
    audio: audioPreferences(),
    assist: s.assist,
  };
  const json = JSON.stringify(settings);
  if (lastSettings === json) return;
  lastSettings = json;
  try {
    localStorage.setItem('odyssey', JSON.stringify({ ...settings, paletteVersion: 4 }));
  } catch {}
  if (s.profile) send('save_settings', { settings });
}
document.addEventListener('audio-settings', () => {
  clearTimeout(volumeTimer);
  volumeTimer = setTimeout(save, 120);
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'master') save();
});
function restore(profile) {
  s.port = profile.port;
  s.remember = profile.remember ?? profile.rememberAvailable;
  const prefs = profile.settings;
  if (prefs) {
    s.theme = [...themes, 'mono'].includes(prefs.theme) ? prefs.theme : '';
    s.tracking = prefs.tracking;
    s.sides.forEach((side, i) => {
      if (pages.includes(prefs.pages[i])) side.page = prefs.pages[i];
    });
    restoreAudio(prefs.audio);
    s.assist = preferences(prefs.assist);
    s.options = cockpitOptions(prefs.cockpit);
    s.layout = s.layoutId = undefined;
  }
  lastSettings = undefined;
  save();
}
let noticeTimer, clockTimer;
function notice(msg) {
  clearTimeout(noticeTimer);
  $('toast').textContent = msg;
  $('toast').hidden = false;
  noticeTimer = setTimeout(() => ($('toast').hidden = true), 2800);
}
const touch = touchBridge(s, notice);
guardWheel();
const pilot = new Pilot($('pilot'), notice);
const holo = new Hologram($('gl'), $('model-message'));
const combatUI = combat(holo, $('threat'), $('flash'));
$('reticle').innerHTML = reticle();
const bearing = bearingTape($('reticle'));
$('setup').innerHTML = icon('gear', 34);
function paint(id, html) {
  const el = $(id);
  if (el.lastPaint === html) return false;
  const next = el.cloneNode(false);
  next.innerHTML = html;
  morphdom(el, next, { childrenOnly: true });
  el.lastPaint = html;
  return true;
}

window.addEventListener('pagehide', () => {
  closeEdgePanel();
  s.recorder.checkpoint();
});
document.addEventListener('pose-change', (e) => {
  if (!s.layoutId || s.station !== 'ship') return;
  s.layout.pose = e.detail;
  remember(s);
  save();
});
document.addEventListener('log-update', () => {
  if ($('log-panel')) paint('log-panel', s.recorder.modal(s));
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'log-position') s.recorder.handle(s, { log: 'seek', value: e.target.value });
});
function cancelInputs() {
  touch.cancel();
  ping = null;
  swipe = null;
}
const industry = createIndustry({ paint, send, notice });
function showIndustry(open) {
  cancelInputs();
  // Keep the underlying displays mounted, including the current WebGL pose.
  // Move the live warning out of the inert cockpit while the overlay owns input.
  if (open) $('threat').before($('proximity'));
  else $('land').before($('proximity'));
  $('industry').hidden = !open;
  $('deck').dataset.industry = String(open);
  isolateDialog(false);
  if (open) industry.show(s.frame);
  else industry.hide();
}
let demoTimer, boostTimer, swipe;
function flyQuantum() {
  stopFlight();
  const v = s.frame.vehicle.state,
    start = performance.now();
  transit.reset();
  s.startQuantum = true;
  s.frame.actor.state.operator_mode = 'QUANTUM_NAVIGATION';
  demoTrip(v, 0);
  demoTimer = setInterval(() => {
    if (!s.demo || v !== s.frame.vehicle?.state) return stopFlight();
    if (!demoTrip(v, (performance.now() - start) / 1000)) {
      stopFlight();
      s.demoMode = 'ship';
      s.frame = preview('ship');
    }
    update();
  }, 50);
}
function stopFlight() {
  clearInterval(demoTimer);
  clearTimeout(boostTimer);
  if (s.demo && s.frame.vehicle?.state?.flight?.instruments?.boost)
    s.frame.vehicle.state.flight.instruments.boost.engaged = false;
  s.flying = false;
}
function flyDemo(fast) {
  s.fastDemo = fast;
  stopFlight();
  const v = s.frame.vehicle.state;
  s.flying = true;
  v.flight.state.gear = 'DEPLOYED';
  demoDescent(v, 0, fast);
  approach.toggle();
  const begin = performance.now();
  demoTimer = setInterval(() => {
    if (!s.demo || !s.flying || v !== s.frame.vehicle?.state) return stopFlight();
    if (!demoDescent(v, (performance.now() - begin) / 1000, fast)) stopFlight();
    update();
  }, 50);
}
function guidance(current, field) {
  const vehicle = current === 'ship' ? s.frame.vehicle?.state : null;
  const now = performance.now(),
    scope = JSON.stringify([
      s.demo,
      s.session,
      current,
      vehicle?.class_name || vehicle?.name,
      s.frame.actor?.state?.seat_name,
    ]);
  if (s.alertScope !== scope) {
    resetAudio();
    survival.reset();
    watch.reset();
    feedback.reset();
    s.alertScope = scope;
  }
  useLayout(s, vehicle, cancelInputs);
  const a = (s.approach = approach.read(
    vehicle,
    s.session,
    s.assist,
    now,
    s.demo ? undefined : s.frame.header?.sequence,
  ));
  s.audioSettings = audioPreferences();
  const debrief = s.recorder.observe(s, now);
  if (debrief) notice(debrief);
  if (a.events.includes('touchdown') && a.touchdown) notice('Touchdown · ' + a.touchdown.label);
  const { active, events } = survival.read(current === 'pilot' ? s.frame : null, s.session, s.assist);
  const q = vehicle?.quantum_travel;
  if (s.startQuantum) {
    transit.reset(scope);
    transit.override = true;
    s.startQuantum = false;
  }
  const trip = (s.trip = transit.read(q, scope, s.options.autoQuantum, a.active, now));
  const voiceEvents = [...a.events, ...events, ...trip.events];
  const alarms = !s.demo ? processAudio(s.frame.vehicle?.state, s.session, s.assist) : [];
  const extra = watch.read(s, vehicle, active, [...voiceEvents, ...alarms], now);
  for (const id of [...voiceEvents, ...extra]) announce(id, s.assist);
  feedback.read(s);
  $('survival').hidden = !active.length;
  if (active.length)
    paint(
      'survival',
      icon('health', 24) +
        active
          .slice(0, 2)
          .map((id) => survivalLabels[id])
          .join(' · ') +
        (active.length > 2 ? ' +' + (active.length - 2) : ''),
    );
  if (a.active !== s.landing || s.quantum !== trip.visible) {
    const wide = a.active || trip.visible;
    s.quantum = trip.visible;
    $('deck').dataset.quantum = String(s.quantum);
    $('approach-left').ariaLabel = s.quantum ? 'Quantum drive' : 'Landing guidance';
    $('approach-right').ariaLabel = s.quantum ? 'Journey' : 'Landing controls';
    s.landing = a.active;
    cancelInputs();
    s.sides.forEach((side) => (side.menu = false));
    $('deck').dataset.landing = String(a.active);
    for (const id of ['approach-left', 'approach-right', 'views']) $(id).hidden = !wide;
    paint(wide ? 'readouts' : 'views', '');
    $('meters').hidden = wide;
    if (!a.active && s.flying) {
      stopFlight();
      vehicle.flight.instruments.vertical_speed_indicator = 0;
    }
    if (!a.active && s.demoMode === 'landing') s.demoMode = 'ship';
  }
  for (const id of ['left', 'right']) $(id).hidden = field || a.active || trip.visible;
  $('suggestion').hidden = a.active || trip.visible || !s.suggestion;
  const secondary = watch.active.filter((k) => k !== 'missile');
  const warning = secondary[0];
  $('proximity').hidden = field || !warning;
  if (warning && !field) {
    $('proximity').dataset.warn = warning;
    paint('proximity', esc(labels[warning]) + (secondary.length > 1 ? ' +' + (secondary.length - 1) : ''));
  }
  $('land').hidden = !vehicle || !!(vehicle.type && vehicle.type !== 'SPACESHIP');
  paint('land', a.active || trip.visible ? icon('close', 23) + 'Exit' : icon('landing', 25) + 'Land');
  if (field) {
    holo.effects(null, null, 'mono', scope);
    holo.landing(null, null);
    holo.boost(false, 0);
  }
}
function update() {
  observeSystems(s);
  const night = String(s.options.night);
  if ($('deck').dataset.night !== night) $('deck').dataset.night = night;
  if (s.level !== s.options.brightness) {
    s.level = s.options.brightness;
    $('deck').style.setProperty('--night', s.level / 100);
  }
  const current = station(s.frame);
  const timer =
    s.demo && current === 'pilot' && s.frame.actor?.state?.tracked_contract?.details?.ends_at_unix_ms;
  if (timer && !clockTimer) clockTimer = setInterval(() => paint('field-right', away(s).right), 1000);
  if (!timer && clockTimer) {
    clearInterval(clockTimer);
    clockTimer = null;
  }
  const field = current === 'pilot' || current === 'gunner';
  if (current !== s.station) {
    touch.cancel();
    if ($('station-info')) dismiss();
    s.station = current;
    $('deck').dataset.station = current;
    $('away').hidden = !field;
    for (const id of ['left', 'core', 'right']) $(id).hidden = field;
    if (field) {
      s.sides.forEach((side) => (side.menu = false));
      bearing(null, true);
      holo.load('');
      holo.set(null, s.tint || [87, 152, 255], null);
      paint('meters', '');
      paint('readouts', '');
      paint('views', '');
      paint('faces', '');
      s.charge = null;
    }
  }
  if (s.pips.observe(s)) {
    cancelInputs();
    if ($('pip-sync') || $('pip-reset')) dismiss();
  }
  guidance(current, field);
  if (!$('industry').hidden) industry.observe(s.frame);
  if (field) {
    const vehicle = s.frame.vehicle?.state;
    chooseTheme(
      s.theme ||
        (current === 'gunner' && vehicle
          ? themeFor(vehicle.class_name, vehicle.manufacturer, vehicle.name)
          : 'mono'),
    );
    const parts = away(s);
    paint('away-bar', parts.toolbar);
    paint('field-left', parts.left);
    paint('field-right', parts.right);
    paint('vitals', parts.center);
    const hp = s.frame.actor?.vitals?.health;
    const fraction =
      hp?.max > 0 && Number.isFinite(hp.current) ? Math.max(0, Math.min(1, hp.current / hp.max)) : null;
    if (s.indexed) pilot.set(s.customPilot, s.tint, fraction);
  } else cockpit();
  if ($('station-info'))
    paint(
      'station-info',
      $('modal').querySelector('.performance')
        ? performancePanel(s.frame, s.recorder.diagnosis)
        : shortcuts(s),
    );
  if (feedback.pending.size || document.querySelector('.awaiting')) feedback.highlight();
  modalStatus();
}
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const reduceEffects = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)');
for (const pref of [reduceMotion, reduceEffects]) pref.addEventListener('change', update);
function chooseTheme(theme) {
  const deck = $('deck');
  const { quality } = s.options;
  const still = s.options.reduceMotion || reduceMotion.matches;
  const simple = s.options.reduceEffects || reduceEffects.matches;
  const key = [theme, quality, still, simple].join('|');
  if (s.opticsKey === key) return;
  s.opticsKey = key;
  if (!s.instrument || deck.dataset.theme !== theme) {
    s.instrument = applyTheme(deck, theme);
    s.tint = s.instrument.tint;
  }
  deck.dataset.quality = quality;
  deck.dataset.motion = still ? 'reduced' : 'full';
  deck.dataset.effects = simple ? 'reduced' : 'full';
  const { emission, bloom } = s.instrument;
  holo.setOptics({
    quality,
    reduceMotion: still,
    reduceEffects: simple,
    emission,
    bloom,
    hot: s.instrument.hot,
    low: s.instrument.low,
  });
  if (still) deck.getAnimations({ subtree: true }).forEach((a) => a.cancel());
}
function cockpit() {
  const v = s.frame.vehicle?.state,
    i = v?.flight?.instruments;
  const identity = [v?.class_name, v?.manufacturer, v?.name, s.models.length].join('|');
  if (s.identity !== identity) {
    s.identity = identity;
    s.match = identify(v, s.models);
  }
  const match = s.match;
  const id = s.manual || match;
  // A locally selected GLB is only a visual override in live mode.
  const source = s.demo && s.manual ? themeFor(s.manual) : themeFor(v?.class_name, v?.manufacturer, v?.name);
  chooseTheme(s.theme || (source === 'mono' && match ? themeFor(match) : source));
  const label = s.manual || s.demo ? title(id || v?.class_name) : v?.name || title(id) || 'No vehicle';
  const brand = maker(id) || v?.manufacturer || '';
  const short = label.toLowerCase().startsWith(brand.toLowerCase() + ' ')
    ? label.slice(brand.length + 1)
    : label;
  const large = short.length + brand.length > 20;
  $('ship').classList.toggle('compact', large);
  const tip = s.manual ? 'Manual model · ' + label : label;
  if ($('ship').title !== tip) $('ship').title = tip;
  paint(
    'ship',
    `<span>${esc(brand)}</span><b>${esc(short)}</b>${s.manual ? icon('lock', 18) : icon('down', 20)}`,
  );
  paint('link', linkBadge(s));
  paint('server-badge', serverBadge(s.frame));
  const linkClass = s.demo || !s.connected ? 'caution' : 'online';
  if ($('link').className !== linkClass) $('link').className = linkClass;
  if (holo.id !== id || (!id && s.emptyReason !== s.status + label)) {
    s.emptyReason = s.status + label;
    s.restoreCamera = true;
    holo.load(
      id,
      !v
        ? s.connected
          ? 'No vehicle telemetry'
          : s.message || 'Waiting for telemetry'
        : s.models.length
          ? 'No matching model'
          : 'Select a model folder',
    );
  }
  if (s.restoreCamera) {
    holo.restorePose(s.layout?.pose);
    s.restoreCamera = false;
  }
  const heading = i?.heading;
  bearing(s.landing || s.quantum ? null : heading, $('deck').dataset.motion === 'reduced');
  const health = v?.health;
  holo.set(
    s.tracking ? heading : null,
    health <= 0.5 && health != null
      ? s.instrument.hot
      : health < 0.85 && health != null
        ? s.instrument.low
        : s.tint,
    v?.shields,
    s.tint,
  );
  holo.landing(s.landing ? s.assist.view : null, s.approach.radar, s.frame.actor?.state?.location);
  holo.effects(v, s.frame.force_feedback, $('deck').dataset.theme, s.alertScope);
  holo.boost(!s.landing && i?.boost?.engaged, i?.boost?.output);
  if (s.quantum) {
    tunnel($('tunnel'), v.quantum_travel.state === 'TRAVELING');
    const parts = transitPanels(s);
    paint('approach-left', parts.left);
    paint('approach-right', parts.right);
    paint('views', masterButton(s) + parts.strip);
    return;
  }
  if (s.landing) {
    const parts = landing(s);
    paint('approach-left', parts.left);
    paint('approach-right', parts.right);
    paint('views', masterButton(s) + views(s.assist.view));
    return;
  }
  $('suggestion').hidden = !s.suggestion;
  if (s.suggestion !== s.suggested) {
    s.suggested = s.suggestion;
    clearTimeout(s.hideSuggestion);
    if (s.suggestion)
      s.hideSuggestion = setTimeout(() => {
        s.suggestion = null;
        $('suggestion').hidden = true;
      }, 7500);
  }
  if (s.suggestion)
    paint(
      'suggestion',
      `<button data-context>${esc(s.operator.replaceAll('_', ' '))} · Apply</button><button data-skip-context aria-label="Dismiss suggestion">${icon('close', 20)}</button>`,
    );
  const transition = String(v?.master_mode?.spooled === false);
  if ($('readouts').dataset.transition !== transition) $('readouts').dataset.transition = transition;
  paint('weapon-markers', weaponMarkers(s.frame));
  const shields = v?.shields;
  const charge = (shields?.faces?.length ? shields.faces : [shields?.level])
    .map((n) => (n == null ? '' : Math.round(n * 100)))
    .join('/');
  if (charge !== s.charge) {
    s.charge = charge;
    if (paint('faces', faces(shields))) holo.refresh();
  }
  const read = (label, value, unit = '') =>
    value == null
      ? '<div></div>'
      : `<div><span>${label}</span><strong>${esc(value)}<small>${unit}</small></strong></div>`;
  const speed = i?.speed;
  const [divisor, unit] =
    Math.abs(speed) >= 1e6 ? [1e6, 'Mm/s'] : Math.abs(speed) >= 1e4 ? [1e3, 'km/s'] : [1, 'm/s'];
  paint(
    'readouts',
    read('Velocity', Number.isFinite(speed) ? Math.round(speed / divisor) : null, unit) +
      read('Heading', compass(heading), '°') +
      (s.station === 'ship' ? masterButton(s) : '<div></div>') +
      read('G-force', i?.g_meter?.current?.toFixed(1), 'G'),
  );
  paint(
    'meters',
    meter('Hull', health, 'hull') +
      meter('Shield', v?.shields?.level, 'shields') +
      meter('Hydrogen', i?.hydrogen_fuel, 'hydrogen') +
      meter('Quantum', i?.quantum_fuel, 'quantum') +
      meter('Boost', i?.boost?.reserves, 'boost'),
  );
  s.sides.forEach((side, index) => {
    const id = index ? 'right' : 'left';
    const canvas = $(id).querySelector('canvas');
    const page = side.menu ? 'menu' : side.page;
    const last = $(id).dataset.page;
    if (paint(id, panel(s, side, index)) && (canvas || $(id).querySelector('canvas'))) holo.refresh();
    if (last !== page) {
      $(id).dataset.page = page;
      if (last && $('deck').dataset.motion === 'full') {
        const dx = pages.indexOf(last) > pages.indexOf(page) ? -9 : 9;
        $(id)
          .querySelector('.body')
          ?.animate(
            [
              { opacity: 0.65, transform: 'translateX(' + dx + 'px)' },
              { opacity: 1, transform: 'none' },
            ],
            { duration: s.instrument.tempo, easing: 'ease-out' },
          );
      }
    }
  });
}
function modalStatus() {
  if ($('signals')) paint('signals', signals(withDemoPower(s), holo.id));
  if ($('log-panel')) paint('log-panel', s.recorder.modal(s));
  if ($('warnings-panel')) paint('warnings-panel', watch.panel());
  if ($('cockpit-panel')) paint('cockpit-panel', layoutMenu(s));
  showLink(s);
}
function isolateDialog(open) {
  if (open && document.activeElement?.closest('#deck > section')) document.activeElement.blur();
  for (const region of document.querySelectorAll('#deck > section'))
    region.inert = open || (!$('industry').hidden && region !== $('industry'));
}
function closeEdgePanel() {
  if ($('edge-settings')) {
    endTrialClock();
    send('edge_panel', { open: false });
  }
}
function dismiss() {
  s.pipDraft = null;
  closeEdgePanel();
  s.recorder.live();
  isolateDialog(false);
  $('modal').hidden = true;
  $('modal').replaceChildren();
}
function examples() {
  return `<div class="toolbar examples"><span>Demo</span>${[
    ['ship', 'Cockpit'],
    ['landing', 'Landing'],
    ['quantum', 'Quantum'],
    ['pilot', 'On foot'],
    ['eva', 'EVA'],
    ['gunner', 'Gunner'],
  ]
    .map(
      ([id, label]) =>
        `<button data-example="${id}" class="${(s.demoMode || 'ship') === id ? 'selected' : ''}">${label}</button>`,
    )
    .join(
      '',
    )}${s.station === 'ship' ? '<button data-orbit>Orbit</button><button data-boost>Boost</button><button data-missile>Missile test</button>' : ''}</div>`;
}
function settingsHome() {
  const groups = [
    [
      'Connections',
      [
        ['link', 'link', 'Telemetry', 'Game connection and signals'],
        ['displays', 'display', 'Enforce display', 'Pin or unlock a monitor'],
        ['edge', 'mouse', 'Touch input', s.windows ? 'Windows' : 'Windows app only'],
      ],
    ],
    [
      'Appearance',
      [
        ['model', 'hull', 'Ship model', 'Automatic or manual selection'],
        ['theme', 'drop', 'Manufacturer theme', 'Colours and hologram lighting'],
        ['showcase', 'perspective', 'Instrument showcase', 'Preview MFD styles'],
      ],
    ],
    [
      'Controls',
      [
        ['cockpit', 'dual', 'Cockpit preferences', 'Layout, rendering and motion'],
        ['keys', 'keyboard', 'Key bindings', 'Shortcuts and power controls'],
        ['audio', 'sound', 'Audio alerts', 'Volume and warning sounds'],
      ],
    ],
    [
      'Flight',
      [
        ['guidance', 'landing', 'Guidance', 'Landing, survival and voice'],
        ['warnings', 'warning', 'Alert history', 'Warnings for this seat'],
        ['log', 'contract', 'Flight log', 'Review the current session'],
      ],
    ],
  ];
  const item = ([view, glyph, title, hint]) => {
    const disabled = view === 'edge' && !s.windows;
    const status = view === 'edge' && s.windows ? 'id="edge-settings-status" aria-live="polite"' : '';
    return `<button ${disabled ? 'disabled' : `data-open="${view}"`}>
      ${icon(glyph, 29)}<span>${title}<small ${status}>${hint}</small></span>${disabled ? '' : icon('right', 20)}
    </button>`;
  };
  const menu = groups.map(
    ([category, items]) => `<section><h3>${category}</h3>${items.map(item).join('')}</section>`,
  );
  return `<nav aria-label="Settings sections" class="settings-menu">${menu.join('')}</nav>
    <div class="toolbar settings-actions">
      <button data-track aria-pressed="${s.tracking}">${icon('cross', 23)} Follow heading <b>${s.tracking ? 'On' : 'Off'}</b></button>
      <button data-reset>${icon('reset', 23)} Reset view</button>
      ${s.displays?.pinned && !s.displays.bypassed ? '' : `<button data-full>${icon('full', 23)} Toggle fullscreen</button>`}
      ${native ? `<button data-exit>${icon('power', 23)} Exit Odyssey</button>` : ''}
    </div>
    ${s.demo ? examples() : ''}`;
}
function themeMenu() {
  const choice = (id, label, mark = '') =>
    `<button data-theme-id="${id}" class="${s.theme === id ? 'selected' : ''}" aria-pressed="${s.theme === id}">${mark}${label}</button>`;
  const options = themes.map((id) =>
    choice(id, makers[id], `<i data-swatch="${id}" style="--rgb:${swatch(id)};--holo:${swatch(id)}"></i>`),
  );
  options.push(
    choice('mono', 'Monochrome', `<i style="--rgb:${swatch('mono')};--holo:${swatch('mono')}"></i>`),
  );
  return `<div class="palette-title">
    <h3>${s.theme ? 'Locked' : 'Automatic'} · ${makers[$('deck').dataset.theme] || 'Monochrome'}</h3>
    ${choice('', 'Automatic', icon('reset', 23))}
    </div><div class="brands">${options.join('')}</div>
    <p>Automatic follows your ship’s manufacturer. A manual choice applies to every ship and the pilot display.</p>`;
}
function open(view, initial) {
  if (view === 'edge' && !s.windows) return;
  closeEdgePanel();
  let html = '',
    caption;
  if (view !== 'log') s.recorder.live();
  if (view === 'showcase') {
    touch.cancel();
    ping = null;
    isolateDialog(true);
    $('modal').hidden = false;
    return openShowcase($('modal'), () => open('settings'));
  }
  if (view === 'sync' || view === 'resetPower') {
    if (!s.pips.enabled || s.pips.pending) return;
    if (view === 'sync') {
      caption = 'Sync power pips';
      s.pipDraft = s.pips.draft();
      html = '<div id="pip-sync"></div>';
    } else {
      caption = 'Reset assignments';
      html = '<div id="pip-reset">' + resetPanel(s) + '</div>';
    }
  } else if (view === 'cockpit') {
    caption = 'Cockpit preferences';
    s.layoutTab = 'deck';
    s.slot = 0;
    html = '<div id="cockpit-panel"></div>';
  } else if (view === 'warnings') {
    caption = 'Alert history · Current seat';
    html = '<div id="warnings-panel"></div>';
  } else if (view === 'log') {
    caption = 'Flight log · ' + (s.demo ? 'Demo' : 'Session');
    html = '<div id="log-panel"></div>';
  } else if (view === 'signals') {
    caption = 'Telemetry · Signals';
    html = '<div class="scroll" id="signals"></div>';
  } else if (view === 'model') {
    caption = 'Ship model';
    html = `<div class="search"><input placeholder="Filter ships" aria-label="Filter ships" id="filter" autocomplete="off">
      <button data-model="" aria-pressed="${!s.manual}" class="${!s.manual ? 'selected' : ''}">Automatic</button></div>
      <div class="scroll library">${
        s.models
          .map(
            (
              id,
            ) => `<button class="${s.manual === id ? 'selected' : ''}" aria-pressed="${s.manual === id}" data-model="${esc(id)}">
      <span>${esc(maker(id))}</span>${esc(title(id))}</button>`,
          )
          .join('') || '<p>No GLB files found. Add ship models to the folder below and restart Odyssey.</p>'
      }</div><p class="folder">${s.models.length} models · ${esc(s.folder || 'Local preview')}</p>`;
  } else if (view === 'performance' || view === 'shortcuts') {
    caption =
      view === 'performance' ? 'Performance' : 'QCK · ' + (s.station === 'gunner' ? 'Gunner' : 'Pilot');
    html = '<div class="scroll" id="station-info"></div>';
  } else if (view === 'guidance') {
    caption = 'Guidance';
    s.prefTab = initial || 'landing';
    html = '<div id="guidance-panel"></div>';
  } else if (view === 'audio') {
    caption = 'Audio alerts';
    html = audioPanel();
  } else if (view === 'keys') {
    caption = 'Key bindings';
    html = '<div id="key-editor"></div>';
  } else if (view === 'edge') {
    caption = 'Touch input';
    html = edgePanel();
  } else if (view === 'displays') {
    caption = 'Enforce display';
    html = `<div id="monitor-settings">${displaySettings(s)}</div>`;
    if (s.windows) send('displays');
  } else if (view === 'theme') {
    caption = 'Manufacturer theme';
    html = themeMenu();
  } else if (view === 'settings') {
    caption = `Odyssey ${appInfo.version} · Settings`;
    html = settingsHome();
  } else {
    caption = 'Telemetry';
    html = linkDialog(s, native, examples());
  }
  touch.cancel();
  ping = null;
  isolateDialog(true);
  $('modal').hidden = false;
  let back;
  if (view === 'signals') back = 'link';
  else if (view === 'edge' && $('monitor-settings')) back = 'displays';
  else if (
    [
      'theme',
      'model',
      'edge',
      'keys',
      'audio',
      'displays',
      'guidance',
      'cockpit',
      'warnings',
      'log',
    ].includes(view)
  )
    back = 'settings';
  const nav = back
    ? `<button data-open="${back}" aria-label="${back === 'link' ? 'Telemetry' : back === 'displays' ? 'Enforce display' : 'Settings'}">${icon('left')}</button>`
    : '';
  const brand = view === 'settings' ? `<img width="46" height="46" alt="" src="${esc(logo)}">` : '';
  $('modal').innerHTML =
    `<section class="dialog ${view}" role="dialog" aria-modal="true" aria-label="${caption}">
    <header>${nav}${brand}<span>${caption}</span><button data-close aria-label="Close">${icon('close')}</button></header>${html}</section>`;
  if (view === 'settings' || view === 'edge') showEdge(s);
  if (view === 'edge') {
    send('edge_panel', { open: true });
  }
  if (view === 'sync') paint('pip-sync', syncPanel(s.pips, s.pipDraft));
  if (view === 'audio') bindAudio($('modal'), s.assist);
  if (view === 'guidance') paint('guidance-panel', guidancePanel(s.assist, s.prefTab));
  if (view === 'keys')
    keyEditor(
      $('key-editor'),
      s,
      (settings) => {
        if (native) send('save_keys', { settings });
        else {
          try {
            localStorage.setItem('odyssey.preview.keys', JSON.stringify(settings));
            window.odyssey('keys', previewKeys());
          } catch {
            window.odyssey('key_error', 'Could not store browser preferences');
          }
        }
      },
      initial,
    );
  if ($('filter'))
    $('filter').oninput = (e) => {
      const value = slug(e.target.value);
      for (const b of document.querySelectorAll('.library button'))
        b.hidden = !slug(b.textContent).includes(value) && !slug(b.dataset.model).includes(value);
    };
  if ($('connection'))
    $('connection').onsubmit = (e) => {
      e.preventDefault();
      const fields = e.target.elements;
      s.port = Number(fields.port.value);
      const passphrase = fields.passphrase.value.trim();
      if (!passphrase && !(s.remember && s.profile?.saved && s.port === s.profile.port))
        return notice('Enter the Game Telemetry Passphrase');
      stopFlight();
      approach.reset();
      combatUI.clear();
      holo.stopPreview();
      s.vehicleKey = null;
      resetAudio();
      Object.assign(s, {
        demo: false,
        session: 0,
        manual: '',
        connected: false,
        frame: {},
        status: 'connecting',
        message: 'Connecting',
        enabled: false,
        api: [],
        lastResult: 0,
      });
      send('connect', { port: s.port, passphrase, remember: !!s.remember });
      $('modal').querySelector('.examples')?.remove();
      fields.passphrase.value = '';
      update();
    };
  update();
}

function canSend() {
  return (
    $('industry').hidden &&
    s.connected &&
    s.canSend !== false &&
    s.station !== 'standby' &&
    s.frame.game?.state === 'IN_GAME' &&
    !s.frame.game.menu_open
  );
}
function allocate(name) {
  if (!s.pips.enabled || s.pips.pending || s.demo) return;
  if (!s.keys.includes(name)) return open('keys', name);
  if (!canSend()) return notice('Close game menus and return to the cockpit');
  if (name === 'power_reset') {
    if (!$('pip-reset')) return;
    dismiss();
  }
  const request = s.pips.start(s, name, () => {
    notice('No shortcut confirmation · Sync with ship MFD');
    update();
  });
  if (!request) return;
  send('trigger', request);
  update();
}
function trigger(id, keyboard, hold_ms) {
  if (s.demo) return notice('Demo · Game inputs disabled');
  if (!s.connected) return open('link');
  if (!canSend())
    return notice(s.frame.game?.menu_open ? 'Close the game menu first' : 'Waiting for an active session');
  if (keyboard == null) {
    keyboard = s.keys.includes(id);
    if (!keyboard) id = actions[id] || id;
  }
  if (keyboard ? !s.keys.includes(id) : !s.api.some((a) => a.name === id))
    return notice('Action unavailable');
  if (!keyboard && !s.enabled) return open('link');
  feedback.sent(s, id, notice, () => feedback.highlight());
  feedback.highlight();
  send('trigger', { name: id, keyboard, session: s.session, hold_ms });
}
// A charged radar ping is one SDK call on release. Never hold a Windows key.
let ping;
document.addEventListener('pointerdown', (e) => {
  const region = e.target.closest('.mfd .body');
  if (
    region &&
    !region.closest('[inert]') &&
    !e.target.closest('canvas,input,[data-screen="menu"]') &&
    (!e.isTrusted || e.isPrimary)
  ) {
    const scroll = e.target.closest('.scroll');
    if (!scroll || scroll.scrollWidth <= scroll.clientWidth + 2)
      swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, region };
  }
  const target = e.target.closest('[data-quick="ping"]');
  if (target)
    ping = {
      target,
      id: e.pointerId,
      start: performance.now(),
      session: s.session,
    };
});
document.addEventListener('pointerup', (e) => {
  if (swipe?.id === e.pointerId) {
    const { region, x, y } = swipe;
    swipe = null;
    const dx = e.clientX - x,
      dy = e.clientY - y;
    if (
      region.isConnected &&
      Math.abs(dx) > Math.max(1.6 * Math.abs(dy), (92 * $('deck').getBoundingClientRect().width) / 2560)
    ) {
      const fav = s.layout.pages;
      ping = null;
      if (e.isTrusted) {
        const block = (ev) => {
          ev.stopImmediatePropagation();
          ev.preventDefault();
        };
        document.addEventListener('click', block, { capture: true, once: true });
        setTimeout(() => document.removeEventListener('click', block, true), 150);
      }
      if (!fav.length) return;
      const side = s.sides[region.closest('.mfd').id === 'left' ? 0 : 1],
        k = fav.indexOf(side.page);
      side.page = fav[((k < 0 && dx > 0 ? 0 : k) + (dx > 0 ? -1 : 1) + fav.length) % fav.length];
      side.menu = false;
      remember(s, side);
      s.suggestion = null;
      save();
      update();
      region.querySelectorAll('.scroll').forEach((el) => (el.scrollTop = 0));
      return;
    }
  }
  if (ping?.id === e.pointerId) ping.ms = Math.round(performance.now() - ping.start);
});
document.addEventListener('pointercancel', (e) => {
  if (swipe?.id === e.pointerId) swipe = null;
  if (ping?.id === e.pointerId) ping = null;
});
document.addEventListener('click', (e) => {
  if (e.target === $('modal')) return dismiss();
  const b = e.target.closest('button');
  if (!b || b.closest('[inert]') || b.disabled || (b.type === 'submit' && b.form)) return;
  const d = b.dataset,
    container = b.closest('.mfd'),
    side = s.sides[container?.id === 'left' ? 0 : 1];
  if (b.closest('#key-editor,.alert-row,#showcase')) return;
  if ('industry' in d) return showIndustry(true);
  if (b.closest('#industry')) {
    if (d.ind === 'exit') return showIndustry(false);
    return industry.action(d.ind, d.value);
  }
  if (d.edge) {
    if (d.edge === 'windows' && (s.edge.enabled || s.edge.testing)) send('set_edge', { enabled: false });
    if (d.edge === 'keep') send('set_edge', { enabled: true });
    if (d.edge === 'test' || d.edge === 'retry') send('test_edge');
    return;
  }
  if ('pin' in d) return send('pin_display', { id: d.pin });
  if ('rescan' in d) return send('displays');
  if ('pipKeys' in d) return open('keys', 'weapons_up');
  if ('pipSync' in d) return open('sync');
  if ('pipReset' in d)
    return s.keys.includes('power_reset') ? open('resetPower') : open('keys', 'power_reset');
  if (d.allocate) return allocate(d.allocate);
  if (d.adjustPip && $('pip-sync')) {
    editPips(s.pipDraft, d.adjustPip);
    return paint('pip-sync', syncPanel(s.pips, s.pipDraft));
  }
  if ('savePips' in d && $('pip-sync') && s.pips.sync(s.pipDraft)) {
    dismiss();
    save();
    update();
    return notice('Power estimates updated · No input sent');
  }
  if (d.open) return open(d.open);
  if (s.recorder.handle(s, d)) return update();
  if (d.choice) {
    layoutChoice(s, d.choice, notice);
    update();
    save();
    return;
  }
  if ('context' in d) {
    cancelInputs();
    applyLayout(s);
    return update();
  }
  if ('skipContext' in d) {
    s.suggestion = null;
    return update();
  }
  if ('transit' in d) {
    transit.override = true;
    return update();
  }
  if ('pilotAlert' in d) return open('guidance', 'survival');
  if (d.say) {
    armAudio();
    return announce(
      {
        altitude: '500',
        terrain: 'pullup',
        systems: 'boost',
        survival: 'oxygen',
        flight: 'shaker',
        quantum: 'qtready',
      }[d.say],
      s.assist,
      true,
    );
  }
  if (d.prefsTab || d.classId || d.pref || d.adjustPref) {
    if (d.prefsTab) s.prefTab = d.prefsTab;
    s.assist = adjustPref(s.assist, d);
    paint('guidance-panel', guidancePanel(s.assist, s.prefTab));
    save();
    return update();
  }
  if ('land' in d) {
    if (s.quantum) {
      transit.override = false;
      return update();
    }
    if (s.flying) {
      stopFlight();
      // Do not leave a frozen high sink rate behind the dismissed demo.
      s.frame = preview('ship');
      s.demoMode = 'ship';
      approach.reset();
      resetAudio();
    } else approach.toggle();
  }
  if (d.viewId) s.assist.view = d.viewId;
  if ('boost' in d && s.demo) {
    const boost = s.frame.vehicle?.state?.flight?.instruments?.boost;
    if (!boost || s.landing) return notice('Exit LAND to preview boost');
    boost.engaged = true;
    clearTimeout(boostTimer);
    boostTimer = setTimeout(() => {
      boost.engaged = false;
      update();
    }, 3000);
    dismiss();
  }
  if ('remember' in d) {
    s.remember = !s.remember;
    return showLink(s);
  }
  if ('forget' in d) {
    s.remember = false;
    return send('forget');
  }
  if (s.demo && s.landing && 'orbit' in d) return notice('Exit LAND to preview an orbit');
  if (s.demo && 'orbit' in d) {
    dismiss();
    if (!holo.previewOrbit()) notice('Load a model and enable motion to preview');
    return;
  }
  if (s.demo && 'missile' in d) {
    dismiss();
    combatUI.preview(s.frame);
    resetAudio();
    processAudio({ annunciators: { misl: 'MAJOR_ON' } }, 'demo-missile', s.assist);
    return;
  }
  if (d.bank || d.page || d.tab || d.step || 'menu' in d) {
    touch.cancel();
    ping = null;
  }
  if (d.bank) side.bank = d.bank;
  if (d.quick) {
    const held = d.quick === 'ping' && ping?.target === b && ping.session === s.session ? ping.ms : 0;
    ping = null;
    if (
      s.demo &&
      ((s.landing && ['gear', 'lights', 'vtol'].includes(d.quick)) ||
        (s.frame.vehicle?.state?.doors && ['doors', 'lock'].includes(d.quick)))
    ) {
      demoToggle(s.frame, d.quick);
      return update();
    }
    if (d.quick === 'master_mode') {
      if (
        !['ship', 'gunner'].includes(s.station) ||
        s.frame.vehicle?.state?.master_mode?.spooled === false ||
        feedback.pending.has('master_mode')
      )
        return;
      if (s.demo) {
        const state = s.frame.vehicle?.state;
        if (!state) return notice('Demo · No vehicle mode in this seat');
        state.master_mode = { mode: state.master_mode?.mode === 'SCM' ? 'NAVIGATION' : 'SCM', spooled: true };
        return update();
      }
    }
    if (s.demo && s.station === 'ship' && ['noise', 'countermeasures'].includes(d.quick))
      return combatUI.deploy(d.quick === 'noise' ? 'NOISE' : 'DECOY', 1, true);
    if (s.demo) return notice('Demo · Game inputs disabled');
    if (!s.connected) return open('link');
    if (!canSend())
      return notice(s.frame.game?.menu_open ? 'Close the game menu first' : 'Waiting for an active session');
    if (held >= 200) {
      if (!s.api.some((a) => a.name === actions.ping && a.holdable))
        return notice('Charged ping unavailable in this session');
      return trigger(actions.ping, false, Math.min(held, 10000));
    }
    if (!s.available(d.quick)) return open('keys', d.quick);
    return trigger(d.quick);
  }
  if ('close' in d) return dismiss();
  if ('exit' in d) {
    if ($('deck').dataset.motion === 'reduced') return send('exit');
    if (s.exiting) return;
    s.exiting = true;
    $('deck').inert = true;
    $('deck').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 125, fill: 'forwards' });
    return setTimeout(() => send('exit'), 132);
  }
  if ('full' in d) {
    if (s.displays?.pinned && !s.displays.bypassed) return open('displays');
    if (native) send('fullscreen');
    else if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
    return dismiss();
  }
  if ('enable' in d) return send('enable', { enabled: !s.enabled, session: s.session });
  if ('demo' in d || (s.demo && d.example)) {
    stopFlight();
    approach.reset();
    send('demo');
    combatUI.clear();
    holo.stopPreview();
    s.vehicleKey = null;
    resetAudio();
    s.session = 0;
    Object.assign(s, {
      demo: true,
      connected: false,
      status: 'demo',
      demoMode: d.example || 'ship',
      frame: preview(['landing', 'quantum'].includes(d.example) ? 'ship' : d.example || 'ship'),
      manual: '',
      enabled: false,
      api: [],
    });
    dismiss();
  }
  if (s.demo && d.example === 'quantum') flyQuantum();
  if (s.demo && d.example === 'landing') flyDemo('fast' in d);
  if ('model' in d) {
    s.manual = d.model;
    dismiss();
  }
  if ('themeId' in d) {
    s.theme = d.themeId;
    dismiss();
  }
  if ('reset' in d) {
    holo.reset();
    pilot.reset();
    dismiss();
  }
  if ('track' in d) {
    s.tracking = !s.tracking;
    dismiss();
  }
  if ('menu' in d) side.menu = !side.menu;
  if (d.page || d.step) {
    side.page = d.page || pages[(pages.indexOf(side.page) + Number(d.step) + pages.length) % pages.length];
    side.menu = false;
  }
  if (d.tab) side.tab = d.tab;
  if (d.tab || d.step || d.bank || d.page) {
    remember(s, side);
    s.suggestion = null;
  }
  if (d.page || d.step || d.tab)
    container.querySelectorAll('.scroll').forEach((el) => (el.scrollTop = el.scrollLeft = 0));
  if (d.toggle) {
    if (!s.demo) return trigger(d.toggle);
    if (d.toggle === 'ports') return notice('Demo · Item port toggle');
    demoToggle(s.frame, d.toggle);
  }
  if (d.action) return trigger(d.action);
  if (d.api || d.key) return trigger(d.api || d.key, !!d.key);
  if (s.demo) {
    if (d.hail) s.frame.call = s.frame.call === Number(d.hail) ? null : Number(d.hail);
    const p = s.frame.pips;
    if (d.pip || d.power) {
      const [i, j] = d.pip ? d.pip.split(',').map(Number) : [Number(d.power), p[d.power] ? 0 : 1];
      const wanted = j === p[i] ? j - 1 : j;
      if (p.reduce((a, b) => a + b) - p[i] + wanted > s.frame.capacity) return notice('No spare power');
      p[i] = wanted;
    }
    if (d.group) {
      const [i, j] = d.group.split(',').map(Number);
      const groups = s.frame.weapons.weapons[i].groups;
      groups[j] = !groups[j];
    }
  }
  save();
  update();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!$('industry').hidden && $('modal').hidden) showIndustry(false);
    else dismiss();
  }
  if (e.key === 'F11') {
    e.preventDefault();
    send('fullscreen');
  }
});
document.addEventListener('contextmenu', (e) => e.preventDefault());
window.odyssey = (event, data) => {
  if (event === 'industry' || event === 'industry_listings') return industry.receive(event, data);
  if (event === 'native_touch') {
    // A USB frame can precede the first signal update in the same native batch.
    if (s.edge.enabled && s.edge.ready && !s.edge.testing) touch.contact(data);
    return;
  }
  if (event === 'edge_preview') {
    previewContact(data);
    if (s.edge.testing && data.type !== 'move') showEdge(s);
    return;
  }
  if (event === 'edge') {
    if (
      s.edge.enabled !== data.enabled ||
      s.edge.testing !== data.testing ||
      (s.edge.bus && s.edge.bus !== data.bus) ||
      !data.ready ||
      !data.signal
    ) {
      touch.cancel();
      $('edge-preview')?.replaceChildren();
    }
    s.edge = data;
    showEdge(s);
    if ($('monitor-settings')) paint('monitor-settings', displaySettings(s));
    return;
  }
  if (event === 'displays') {
    s.displays = data;
    if ($('monitor-settings')) paint('monitor-settings', displaySettings(s));
    showEdge(s);
    return;
  }
  if (event === 'profile') {
    s.profile = data;
    if (data.saved) s.port = data.port;
    if (data.error) notice(data.error);
    showLink(s);
    return;
  }
  if (event === 'init') {
    Object.assign(s, data);
    s.keys = s.keyConfig.keys;
    if (data.profile) restore(data.profile);
    if (data.autoConnect)
      Object.assign(s, {
        demo: false,
        status: 'connecting',
        message: 'Connecting',
        frame: {},
        manual: '',
        connected: false,
        enabled: false,
      });
    if (data.profile?.error) notice(data.profile.error);
    if (native) armAudio();
    if (s.configError) notice('Check key bindings in Settings');
  }
  if (event === 'power_result') {
    const result = s.pips.result(data);
    if (!result) return;
    if (result.changed) save();
    if (result.message) notice(result.message);
    return update();
  }
  if (event === 'keys') {
    s.keyConfig = data;
    s.keys = data.keys;
    s.configError = null;
    if ($('key-editor')) dismiss();
    notice('Key bindings saved');
  }
  if (event === 'key_error') {
    if (!$('key-editor')) return notice(data);
    $('key-status').textContent = data;
    $('key-editor').querySelector('[data-save]').disabled = false;
    return;
  }
  if (event === 'notice') notice(data);
  if (event === 'enabled') {
    s.enabled = data;
    notice(data ? 'SDK actions enabled' : 'SDK actions disabled');
  }
  if (event === 'packet' && !s.demo) {
    const connected = data.status === 'connected';
    const session = connected ? data.session : 0;
    const changed = s.session !== session;
    let frame = (connected && data.frame) || {};
    if (['FRONT_END', 'LOADING'].includes(frame.game?.state))
      frame = { game: frame.game, header: frame.header };
    if (changed || frame.game?.menu_open !== s.frame.game?.menu_open) {
      cancelInputs();
      feedback.reset();
    }
    if (
      frame !== s.frame &&
      frame.events?.events?.some((e) => ['ACTOR_ENTER_SEAT', 'ACTOR_LEAVE_SEAT'].includes(e.type))
    ) {
      cancelInputs();
      feedback.reset();
      s.layoutId = null;
      s.pips.invalidate();
    }
    if (!connected || changed) {
      s.lastResult = null;
      s.enabled = false;
      ping = null;
    }
    Object.assign(s, {
      connected,
      enabled: connected && (data.enabled ?? s.enabled),
      powerEpoch: data.powerEpoch,
      canArm: data.canArm,
      canSend: data.canSend,
      sdkStatus: data.sdkStatus,
      session,
      frame,
      api: connected
        ? (data.actions?.filter(
            ({ name }) => !/^v_(?:open|close|lock|unlock)_all_(?:doors|ports)$/.test(name),
          ) ?? (changed ? [] : s.api))
        : [],
      status: data.status,
      message: data.message,
    });
    const v = frame.vehicle?.state;
    const key = v ? [session, v.class_name || v.name].join('|') : '';
    if (s.vehicleKey && key !== s.vehicleKey) s.manual = '';
    const heading = v?.flight?.instruments?.heading;
    if (s.vehicleKey !== key || heading !== s.lastBearing) s.bearingAt = performance.now();
    s.vehicleKey = key;
    s.lastBearing = heading;

    if (data.result && s.lastResult !== data.result.id) {
      s.lastResult = data.result.id;
      if (!data.result.ok) feedback.reset();
      notice(data.result.message || (data.result.ok ? 'Action received' : 'Action rejected'));
    }
  }
  update();
  if (event === 'packet' && !s.demo) combatUI.read(s);
};
installGlass();
send('ready');
fetch('/models.json')
  .then((r) => r.json())
  .then((models) => {
    s.models = models.filter((x) => x !== 'pilot');
    s.customPilot = models.includes('pilot');
  })
  .catch(() => notice('Model index unavailable'))
  .finally(() => {
    s.indexed = true;
    update();
  });
