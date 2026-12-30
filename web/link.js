import { esc, icon } from './graphics.js';
const $ = (id) => document.getElementById(id);
export function linkBadge(s) {
  return icon('link', 22) + ' ' + (s.demo ? 'Demo' : !s.connected ? 'Link' : s.enabled ? 'Armed' : 'Live');
}
export function linkDialog(s, native, examples) {
  const vault = s.profile?.rememberAvailable;
  return `<p id="status" role="status"></p>${
    native
      ? `
    <p>Enable Game Telemetry in Star Citizen’s Comms settings. ${vault ? 'A saved passphrase reconnects on launch for this Windows account.' : 'The passphrase is used for this session only.'}</p>
    <form id="connection" autocomplete="off">
      <label>Game Telemetry Passphrase<input type="password" name="passphrase" maxlength="128" autocomplete="off" spellcheck="false"></label>
      <label>Local port<input type="number" name="port" value="${Number(s.port) || 2942}" min="1" max="65535" required></label>
      <button class="selected" type="submit">Connect</button>
    </form>
    ${vault ? `<div class="toolbar vault"><button data-remember role="switch" aria-checked="${s.remember}">${icon('lock', 22)} Save on this PC · ${s.remember ? 'On' : 'Off'}</button><button data-forget hidden>Forget passphrase</button><span id="vault-state"></span></div>` : ''}
    <p id="profile-error" class="caution" hidden></p>
    <div class="toolbar"><button id="enable" data-enable></button><button data-demo>Use demo</button></div>
    <p id="sdk-status"></p>
    ${s.configError ? `<p class="caution">${esc(s.configError)}</p>` : ''}`
      : '<p>This browser preview uses simulated data. Run Odyssey on your PC to connect to the local Star Citizen telemetry service.</p>'
  }
    ${s.demo ? examples : ''}<div class="toolbar"><button data-open="settings">Settings</button><button data-open="keys">Key bindings</button><button data-open="signals">Signals</button></div>
    <p class="about">Independent fan project. No endorsement or support from RSI or CIG.</p>`;
}
function text(el, value) {
  if (el.textContent !== value) el.textContent = value;
}
export function showLink(s) {
  if (!$('status')) return;
  const connected = s.connected && !s.demo;
  const label = s.demo
    ? 'Demo · Game inputs disabled'
    : connected
      ? 'Connected · Live telemetry'
      : s.message || s.status;
  text($('status'), label);
  $('status').classList.toggle('online', connected);
  if (!$('enable')) return;
  const canArm = connected && (s.canArm ?? !!s.api.length);
  const automatic = s.profile?.sdkActions !== false;
  $('enable').disabled = !canArm;
  text(
    $('enable'),
    canArm
      ? s.enabled
        ? 'Disable SDK actions'
        : 'Enable SDK actions'
      : automatic
        ? 'SDK actions · Auto'
        : 'SDK actions · Off',
  );
  const sdk = connected ? s.sdkStatus || '' : 'SDK actions require a live connection';
  const error = s.profile?.error || '';
  text(
    $('sdk-status'),
    [
      sdk,
      canArm && !error ? 'Odyssey remembers this choice on this PC.' : '',
      !canArm && !sdk.includes('Game Telemetry Actions')
        ? 'Enable Game Telemetry Actions in Star Citizen for direct commands.'
        : '',
    ]
      .filter(Boolean)
      .join(' · '),
  );
  text($('profile-error'), error);
  $('profile-error').hidden = !error;
  if (!$('vault-state')) return;
  const saved = s.profile.saved;
  const remember = document.querySelector('[data-remember]');
  if (remember.getAttribute('aria-checked') !== String(s.remember)) {
    remember.setAttribute('aria-checked', String(s.remember));
    remember.lastChild.textContent = ' Save on this PC · ' + (s.remember ? 'On' : 'Off');
  }
  document.querySelector('[data-forget]').hidden = !saved;
  text(
    $('vault-state'),
    saved ? (s.remember ? 'Saved · Port ' + s.profile.port : 'Clears on next connect') : '',
  );
  const password = $('connection').elements.passphrase;
  const hint = saved && s.remember ? 'Use saved passphrase' : 'Enter passphrase';
  if (password.placeholder !== hint) password.placeholder = hint;
}
