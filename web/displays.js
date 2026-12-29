import { esc, icon } from './graphics.js';

export function displaySettings(displays, windows, status) {
  if (!windows || displays?.supported === false)
    return '<p>Display enforcement is available in the Windows application. Choose a monitor there to keep Odyssey fullscreen above ordinary windows.</p>';
  if (!displays) return '<p>Reading connected displays…</p>';
  const { items, pinned, bypassed, parked } = displays;
  const message = bypassed
    ? 'Windowed override active. Select the saved display to resume enforcement.'
    : parked
      ? 'Waiting for the saved display to reconnect.'
      : pinned
        ? 'The selected display is pinned. Unlock it to move the window or use F11.'
        : 'Select a display to keep Odyssey fullscreen there, above ordinary windows. Windows system prompts and other topmost apps can still appear.';
  return `<p>${esc(displays.error || message)}</p>
    <div class="scroll monitors">${
      items
        .map(({ id, label, width, height }) => {
          const active = id === pinned;
          return `<button data-pin="${esc(id)}" aria-pressed="${active}" class="${active ? 'selected' : ''}">
        ${icon('display', 36)}<span>${esc(label)}</span><b>${width} × ${height}</b>${active ? icon('lock', 27) : icon('right', 24)}
        </button>`;
        })
        .join('') || '<p>No extended display found. Check Windows display settings.</p>'
    }</div>
    <div class="toolbar"><button data-guard aria-pressed="${displays.mouse}" class="${displays.mouse ? 'selected' : ''}">${icon('mouse', 25)} Keep mouse off pinned display · ${displays.mouse ? 'On' : 'Off'}</button></div>
    <div class="toolbar"><button data-cursor aria-pressed="${displays.cursor !== false}" class="${displays.cursor === false ? '' : 'selected'}">Cursor recovery · ${displays.cursor === false ? 'Off' : 'On'}</button></div>
    <p>${displays.cursor === false ? 'Cursor recovery disabled.' : `Last check · <span id="cursor-status">${esc(status || 'Awaiting a protected touch in game')}</span>`}</p>
    <div class="toolbar"><button data-pin="" ${!pinned ? 'disabled' : ''}>${icon('unlock')} Unlock display</button>
    <button data-rescan>${icon('reset')} Refresh</button></div>
    <p>Mouse exclusion applies in flight. Cursor recovery asks the focused game to reselect its cursor if the Windows arrow appears after touch. Requires Keep game focused and live gameplay.</p>`;
}
