import { esc, icon } from './graphics.js';

export function displaySettings(displays, windows, status) {
  if (!windows || displays?.supported === false)
    return '<p>Display enforcement is available in the Windows application. Choose a monitor there to keep Odyssey fullscreen above ordinary windows.</p>';
  if (!displays) return '<p>Reading connected displays…</p>';
  const { items, pinned, bypassed, parked } = displays;
  const recovery = displays.cursor !== false;
  const hideArrow = displays.hideArrow === true;
  const message = bypassed
    ? 'Windowed override active. Select the saved display to resume enforcement.'
    : parked
      ? 'Waiting for the saved display to reconnect.'
      : pinned
        ? 'The selected display is pinned. Unlock it to move the window or use F11.'
        : 'Select a display to keep Odyssey fullscreen there, above ordinary windows. Windows system prompts and other topmost apps can still appear.';
  const monitors = items
    .map(({ id, label, width, height }) => {
      const active = id === pinned;
      return `<button data-pin="${esc(id)}" aria-pressed="${active}" class="${active ? 'selected' : ''}">
        ${icon('display', 36)}<span>${esc(label)}</span><b>${width} × ${height}</b>${active ? icon('lock', 27) : icon('right', 24)}
      </button>`;
    })
    .join('');
  return `<section aria-label="Display placement">
      <p>${esc(displays.error || message)}</p>
      <div class="scroll monitors">${monitors || '<p>No extended display found. Check Windows display settings.</p>'}</div>
      <div class="toolbar"><button data-pin="" ${!pinned ? 'disabled' : ''}>${icon('unlock')} Unlock display</button>
        <button data-rescan>${icon('reset')} Refresh</button></div>
      <div class="toolbar"><button data-guard aria-pressed="${displays.mouse}" class="${displays.mouse ? 'selected' : ''}">${icon('mouse', 25)} Keep mouse off pinned display · ${displays.mouse ? 'On' : 'Off'}</button></div>
      <p>Mouse exclusion applies in flight and in turret seats.</p>
    </section>
    <section aria-label="Pointer after touch">
      <div class="toolbar"><button data-cursor aria-pressed="${recovery}" class="${recovery ? 'selected' : ''}">Cursor recovery · ${recovery ? 'On' : 'Off'}</button></div>
      <p id="cursor-trigger">When the Windows arrow appears over the focused game after an Edge touch, Odyssey asks the game to reset its cursor. Requires live gameplay and Keep game focused.</p>
      <p id="arrow-scope"><strong>${icon('warning', 23)} Hide arrow is system-wide.</strong> It temporarily hides a new Windows arrow if the reset fails. Custom game cursors are ignored.</p>
      <div class="toolbar">
        <button data-hide-arrow aria-describedby="cursor-trigger arrow-scope arrow-release" aria-pressed="${hideArrow}" class="${hideArrow && recovery ? 'selected' : ''}" ${recovery ? '' : 'disabled'}>Hide arrow · ${hideArrow ? (recovery ? 'On' : 'Paused') : 'Off'}</button>
        <button data-release-cursor ${hideArrow ? '' : 'disabled'}>Show pointer</button>
      </div>
      <p id="arrow-release">Press Esc, F1, F2 or I, switch apps or tap Show pointer to restore it.</p>
      <p role="status">${recovery ? `Last check · <span id="cursor-status">${esc(status || 'Awaiting a protected touch in game')}</span>` : 'Cursor recovery disabled.'}</p>
    </section>`;
}
