import { icon } from './graphics.js';

const $ = (id) => document.getElementById(id);

export function edgePanel() {
  return `<div id="edge-settings">
    <section aria-label="Touch source">
      <div class="edge-heading"><strong>Edge Direct <b>Beta</b></strong><span id="edge-bus"></span></div>
      <div class="toolbar" role="group" aria-label="Touch source">
        <button data-edge="windows">${icon('display', 25)} Windows</button>
        <button id="edge-direct" data-edge="test" aria-describedby="edge-status" disabled></button>
      </div>
      <div id="edge-setup" class="edge-guide">
        <h3>First use · Xeneon Edge 27C0:0859</h3>
        <p>In Odyssey Setup, tick <b>Download and install Edge Direct (Beta)</b> for usbipd-win.</p>
        <p>Close Odyssey. Open <b>Set up Edge Direct (Beta)</b> from Start, choose <b>S</b> and confirm the Edge’s USB bus ID. Reopen Odyssey and pin the Edge.</p>
        <p>PowerShell alternative in the app folder. For the portable ZIP, replace <b>-DownloadInstall</b> with <b>-Install</b>.</p>
        <code>.\\Edge-Direct.ps1 -DownloadInstall<br>.\\Edge-Direct.ps1 -Configure</code>
        <p id="edge-warning">${icon('warning', 22)} <b>30-second exclusive test.</b> Touch temporarily leaves Windows. Have a physical mouse ready before testing.</p>
      </div>
      <div id="edge-session" class="edge-guide" hidden>
        <h3 id="edge-mode"></h3>
        <p id="edge-trial">Drag across the Edge and check the dots. Lift all fingers, then click <b>Keep Edge Direct</b> with a physical mouse. Closing this panel cancels the test.</p>
        <p>Odyssey remembers this display and USB bus. Select <b>Windows</b> with the mouse to release the touchscreen.</p>
        <p>To bypass Edge Direct for one launch, start <b>odyssey.exe --windowed</b>.</p>
      </div>
      <p id="edge-guide">Setup and recovery · docs/edge-direct.md</p>
    </section>
    <section aria-label="Touch preview">
      <div class="edge-heading"><strong id="edge-signal"></strong><span id="edge-count"></span></div>
      <div id="edge-preview" role="img" aria-label="Live touch positions on the Edge"></div>
      <div id="edge-display">${icon('display', 23)} <span></span></div>
      <p id="edge-timer" hidden></p>
      <p id="edge-status" role="status"></p>
    </section>
  </div>`;
}

// The host owns the deadline and releases USB on every exit. The countdown is
// only a visual estimate and must never extend the trial or send a command.
let timer;
export function endTrialClock() {
  clearInterval(timer);
  timer = undefined;
}
function trialClock(testing) {
  const label = $('edge-timer');
  label.hidden = !testing;
  if (!testing) return endTrialClock();
  if (timer) return;
  const until = performance.now() + 30000;
  const tick = () => {
    const seconds = Math.ceil((until - performance.now()) / 1000);
    label.textContent =
      seconds > 0
        ? `Exclusive test · Windows touch returns in ${seconds} s`
        : 'Waiting for Windows touch to resume';
    if (seconds <= 0) clearInterval(timer);
  };
  tick();
  timer = setInterval(tick, 1000);
}

export function showEdge({ edge, displays }) {
  if (!$('edge-settings')) return;
  const { enabled, testing, ready, signal, bus, error, touches = 0 } = edge;
  const pin = displays?.items?.find((item) => item.id === displays.pinned);
  const valid = ready && pin && !displays.parked && !displays.bypassed;
  const windows = !enabled && !testing;
  const live = !windows && valid && signal && !error;
  const touching = $('edge-preview').childElementCount > 0;
  const canKeep = testing && live && touches > 0 && !touching;
  const release = document.querySelector('[data-edge="windows"]');
  release.classList.toggle('selected', windows);
  release.setAttribute('aria-pressed', windows);

  const button = $('edge-direct');
  const action = testing ? 'keep' : windows ? 'test' : live ? 'active' : 'retry';
  button.dataset.edge = action;
  button.textContent = {
    test: 'Test Edge Direct',
    keep: 'Keep Edge Direct',
    active: 'Edge Direct',
    retry: 'Retry Edge Direct',
  }[action];
  button.disabled = !valid || (testing && !canKeep);
  button.classList.toggle('selected', action === 'active');
  button.setAttribute('aria-pressed', action === 'active');
  button.setAttribute('aria-describedby', windows ? 'edge-warning edge-status' : 'edge-status');
  $('edge-setup').hidden = !windows;
  $('edge-session').hidden = windows;
  $('edge-trial').hidden = !testing;
  $('edge-mode').textContent = testing ? 'Exclusive USB test' : 'Direct touch selected';
  $('edge-bus').textContent = bus ? 'USB bus ' + bus : 'Local USB';
  trialClock(testing);

  $('edge-signal').classList.toggle('safe', !!live);
  $('edge-signal').textContent = live
    ? 'USB live'
    : windows
      ? 'Touch preview'
      : error || !valid
        ? 'USB paused'
        : 'Connecting USB';
  $('edge-count').textContent = `${touches} ${touches === 1 ? 'contact' : 'contacts'}`;
  $('edge-display').querySelector('span').textContent = valid
    ? pin.label
    : 'Pin the active Edge in Enforce display';
  $('edge-status').classList.toggle('caution', !!error);
  let hint;
  if (!valid) hint = 'Edge Direct requires a pinned display. Use the back arrow to select the Edge.';
  else if (windows) hint = 'Windows handles touch. Select Test Edge Direct to try the USB connection.';
  else if (testing && touching) hint = 'Lift all fingers to finish the test.';
  else if (testing)
    hint = canKeep
      ? 'Contact received. Use the mouse to keep this connection.'
      : 'Preview only. Test a touch when the USB connection is live.';
  else if (live) hint = 'Edge Direct controls Odyssey. Touches on the Edge also appear here.';
  else hint = 'Check the USB cable and bus ID. Select Windows to return to normal input.';
  $('edge-status').textContent = error || hint;
}

// The test surface only draws contacts. Only native_touch can drive controls.
export function previewContact({ id, x, y, type }) {
  const pad = $('edge-preview');
  if (!pad || !Number.isInteger(id)) return;
  const key = 'edge-touch-' + id;
  let dot = $(key);
  if (type === 'cancel' || type === 'up') return dot?.remove();
  if (!dot && type === 'down') {
    dot = document.createElement('i');
    dot.id = key;
    pad.append(dot);
  }
  if (dot) {
    dot.style.left = 100 * x + '%';
    dot.style.top = 100 * y + '%';
  }
}
