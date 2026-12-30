// A private fixture for comparing the actual instrument components. It has no
// references to a telemetry session, saved preferences, or the command bridge.
import { makers, sample, themes } from './data.js';
import { icon, meter, pct, reticle } from './graphics.js';
import { paintGlass } from './glass.js';
import { demoToggle, panel } from './panels.js';
import { systems } from './power.js';
import { applyTheme, swatch } from './themes.js';

const tests = [
  ['Nominal', 'check', 'NOMINAL', 0.92],
  ['Caution', 'warning', 'MINOR_ON', 0.67],
  ['Critical', 'cross', 'MAJOR_ON', 0.23],
  ['Offline', 'power', 'OFF', 0],
];
const pages = ['Power Management', 'Configuration', 'Diagnostics'];
const shieldIndex = systems.findIndex(([key]) => key === 'shields');

// An original, schematic test airframe. Mirrored wing ribs, cooling ducts and
// engine bells keep the central sample independent of local GLB availability.
function schematic() {
  const half = `
    <path fill="currentColor" fill-opacity=".13" d="M0 -147 16 -100 25 -43 45 -18 48 -38 57 -52 69 -35 75 -2 137 49 144 80 105 68 77 69 70 97 56 101 40 95 27 79 12 88 0 88Z"/>
    <path d="M0 -147 7 -93 11 -81 18 -26 34 -10 44 11 40 95M0 -76 7 -65 12 -29 0 -19M25 -43 36 28 28 78 9 57 0 41M16 -100 7 -93M0 7 18 27 7 45 0 41M18 -26 18 27 36 28 44 11M25 -43 44 11 45 -18M12 88 9 57 7 45"/>
    <path fill="currentColor" fill-opacity=".23" d="M4 -112 10 -95 13 -60 8 -77Z M51 -24 58 -38 65 -23 68 3 47 3Z M35 35 27 68 21 40Z"/>
    <path d="M45 -18 45 71 66 74 75 -2M47 11H68L63 38 49 45ZM48 52 62 46 60 66H48ZM45 71 40 89 69 92 66 74M44 99 42 113H68L65 101M46 105H67M42 110H68M75 -2 105 68 77 69 70 45 125 55 137 49M75 4 127 47 88 39ZM88 44 104 64M137 49 133 70 105 68M140 62 147 56V82L144 80M4 65 4 83 8 81Z"/>
    <path stroke="var(--white)" stroke-width="2.3" d="M1 -144 12 -110M92 12 135 48M15 -23 1 -16M48 4H67M43 113H68"/>
    <path opacity=".55" stroke-width="1.2" d="M42 87 71 89M44 82 68 84M45 78 67 80M50 16H65M51 20H64M51 24H64M52 28H63M52 32H62M77 25 105 49M99 52 124 60M29 -15 35 8M12 33 0 22M12 27 0 16M1 53 11 68"/>
    <path stroke="var(--accent)" stroke-width="2.6" d="M48 115H62M139 54 143 74M49 -31 55 -43"/> `;
  const ticks = Array.from(
    { length: 101 },
    (_, i) =>
      `<path transform="rotate(${-140 + i * 2.8})" d="M0 -189v${i % 10 ? 4 : 11}" opacity="${i % 10 ? 0.42 : 0.86}"/>`,
  ).join('');
  return `<svg class="exam-dial" viewBox="-200 -200 400 400" aria-hidden="true" fill="none" stroke="currentColor">
    ${ticks}
    <g transform="rotate(130)" stroke-width="6">
      <circle r="170" pathLength="360" stroke-dasharray="280 360" opacity=".14"/>
      <circle class="exam-ring" r="170" pathLength="360" stroke-dasharray="280 360" stroke-dashoffset="0"/>
    </g>
    <g class="exam-ship" transform="scale(.91)" stroke-width="1.4" stroke-linejoin="round">
      <path d="M0 -147V88"/>${half}<g transform="scale(-1 1)">${half}</g>
    </g>
  </svg>`;
}

// Five seconds of intentionally synthetic 20 Hz shield charge. Never insert
// these points into the real session history.
function trace(level) {
  const points = Array.from({ length: 101 }, (_, i) => {
    const x = i / 100;
    const v = 0.84 + 0.04 * Math.sin(i * 0.31) + 0.016 * Math.sin(i * 1.76);
    const y = v + (level - v) * Math.min(1, Math.max(0, (x - 0.42) * 4)) - Math.sin(x * Math.PI) * 0.07;
    return `${2 * i} ${(76 - Math.max(0, y) * 72).toFixed(1)}`;
  });
  return `<svg viewBox="-4 -4 208 88" fill="none" stroke="currentColor" aria-hidden="true">
    <path opacity=".35" stroke-dasharray="3 3" d="M0 4H200M0 40H200M0 76H200M40 4V76M80 4V76M120 4V76M160 4V76"/>
    <path opacity=".12" stroke="none" fill="currentColor" d="M${points.join('L')}V76H0Z"/>
    <path stroke-width="2.3" d="M${points.join('L')}"/>
    <circle cx="200" cy="${76 - level * 72}" r="3.5" fill="currentColor"/>
  </svg>`;
}

export function openShowcase(parent, close) {
  const deck = parent.closest('#deck');
  const state = { frame: sample(), demo: true };
  const side = { page: pages[0], tab: 'Vehicle' };
  const { pips, vehicle } = state.frame;
  const ship = vehicle.state;
  // Enough power to inspect all pip combinations without disabling controls.
  state.frame.capacity = systems.reduce((sum, [, , max]) => sum + max, 0);
  let fixture = 0;
  const controls = (key, items) =>
    items
      .map(([value, label]) => `<button class="outline" data-${key}="${value}">${label}</button>`)
      .join('');
  parent.innerHTML = `<section id="showcase" role="dialog" aria-modal="true" aria-label="Instrument preview">
    <div class="exam-top">
      <button class="outline" data-return aria-label="Back to settings">${icon('left', 27)} Settings</button>
      <h2>Instrument preview</h2><span class="exam-demo">Demo data</span>
      <span class="exam-name"></span>
      <div class="exam-stripe" aria-hidden="true">${['background', 'face', 'secondary', 'primary', 'highlight', 'accent'].map((t) => `<span style="background:var(--${t})"></span>`).join('')}</div>
      <span>Quality</span>
      <div class="tabs" role="group" aria-label="Preview quality">${controls('resolution', [
        ['eco', 'Eco'],
        ['standard', 'Standard'],
        ['high', 'High'],
      ])}</div>
    </div>
    <div class="exam-bank" role="group" aria-label="Manufacturer theme">
      ${controls(
        'maker',
        ['mono', ...themes].map((id) => [
          id,
          `<i data-swatch="${id}" style="--rgb:${swatch(id)};--holo:${swatch(id)}"></i>${makers[id] || 'Monochrome'}`,
        ]),
      )}
    </div>
    <div class="exam-centre">
      <div class="tabs exam-test" role="group" aria-label="Shield test">
        ${controls(
          'test',
          tests.map(([label, glyph], i) => [i, icon(glyph, 24) + label]),
        )}
      </div>
      <div class="exam-glass body">
        <div class="exam-schematic">
          ${reticle().replaceAll(/(id="|url\(#)(grid|fade|spot)/g, '$1exam-$2')}
          ${schematic()}
          <div class="exam-scale" aria-live="polite"></div>
        </div>
        <div class="exam-left"></div><div class="exam-right"></div>
        <div class="exam-dials">
          ${meter('Hull', ship.health, 'hull')}
          ${meter('Hydrogen', ship.flight.instruments.hydrogen_fuel, 'hydrogen')}
          ${meter('Quantum', ship.flight.instruments.quantum_fuel, 'quantum')}
        </div>
      </div>
    </div>
    <div class="exam-panel mfd"></div>
  </section>`;
  const root = parent.firstElementChild;
  root.dataset.effects = deck.dataset.effects || 'full';
  root.dataset.motion = deck.dataset.motion || 'full';
  const get = (selector) => root.querySelector(selector);
  const select = (key, value) => {
    for (const button of root.querySelectorAll('button[data-' + key + ']')) {
      const active = button.dataset[key] === String(value);
      button.classList.toggle('selected', active);
      button.setAttribute('aria-pressed', active);
    }
  };
  // Only the fixed panes need a new lens on profile changes. The MFD
  // caches its lens on the host, so switching samples incurs no repaint.
  function optics() {
    for (const pane of root.querySelectorAll('.body')) paintGlass(root, pane);
  }
  function choose(id) {
    applyTheme(root, id);
    select('maker', id);
    get('.exam-name').textContent = makers[id] || 'Monochrome';
  }
  function quality(value) {
    root.dataset.quality = value;
    select('resolution', value);
  }
  function status() {
    const [name, glyph, flag, level] = tests[fixture];
    ship.annunciators.shld = flag;
    ship.shields.level = level;
    root.dataset.fixture = fixture;
    select('test', fixture);
    get('.exam-ring').setAttribute('stroke-dashoffset', 280 * (1 - level));
    get('.exam-scale').innerHTML = icon(glyph, 22) + name;
    get('.exam-left').innerHTML = `<span>Shield charge</span><strong>${pct(level)}</strong>
      <div class="exam-line"><i style="width:${100 * level}%"></i></div>`;
    get('.exam-right').innerHTML =
      `<span>Charge history</span>${trace(level)}<div><span>−5 s</span><span>Now</span></div>`;
  }
  function drawPanel(keepScroll = false) {
    const host = get('.exam-panel');
    const top = keepScroll ? host.querySelector('.scroll')?.scrollTop : 0;
    const active = document.activeElement;
    const focusIndex = Array.from(host.querySelectorAll('button')).indexOf(active);
    host.innerHTML = panel(state, side, 0);
    const nav = host.querySelector('footer');
    nav.className = 'tabs';
    nav.innerHTML = controls(
      'sheet',
      pages.map((page, i) => [page, i === 0 ? 'Power' : page]),
    );
    // Keep the preview switches out of the live command acknowledgement loop.
    for (const button of host.querySelectorAll('[data-toggle]')) {
      button.dataset.simSwitch = button.dataset.toggle;
      delete button.dataset.toggle;
      if (button.dataset.simSwitch === 'ports') button.disabled = true;
    }
    select('sheet', side.page);
    if (top && get('.exam-panel .scroll')) get('.exam-panel .scroll').scrollTop = top;
    if (keepScroll && focusIndex >= 0)
      host.querySelectorAll('button')[focusIndex]?.focus({ preventScroll: true });
  }
  // Panel controls use the app's touch target sizes. Stop their gestures and
  // clicks here so even a live session behind the modal cannot handle them.
  for (const name of ['pointerdown', 'pointerup', 'pointercancel'])
    root.addEventListener(name, (e) => e.stopPropagation());
  root.onclick = (event) => {
    event.stopPropagation();
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const d = button.dataset;
    if ('return' in d) return close();
    if (d.maker || d.resolution) {
      if (d.maker) choose(d.maker);
      else quality(d.resolution);
      optics();
      return;
    }
    if (d.test) {
      fixture = Number(d.test);
      pips[shieldIndex] = fixture === 3 ? 0 : pips[shieldIndex] || 4;
      status();
      return drawPanel(true);
    }
    if (d.sheet || d.lamp) {
      side.page = d.sheet || 'Diagnostics';
      drawPanel();
      get('[data-sheet].selected').focus({ preventScroll: true });
      return;
    }
    if (d.tab) {
      side.tab = d.tab;
      drawPanel();
      get('.body .tabs .selected').focus({ preventScroll: true });
      return;
    }
    if (d.simSwitch) demoToggle(state.frame, d.simSwitch);
    if (d.power || d.pip) {
      const [index, n] = d.pip ? d.pip.split(',').map(Number) : [Number(d.power), pips[d.power] ? 0 : 1];
      pips[index] = n === pips[index] ? n - 1 : n;
      if (index === shieldIndex) {
        fixture = pips[index] ? (fixture === 3 ? 0 : fixture) : 3;
        status();
      }
    }
    drawPanel(true);
  };
  choose(deck.dataset.theme || 'mono');
  quality(deck.dataset.quality || 'standard');
  status();
  drawPanel();
  optics();
}
