import { esc, icon } from './graphics.js';
import { edgeStatus } from './edge.js';

export function displaySettings({ displays, windows, edge }) {
  if (!windows || displays?.supported === false)
    return '<p>Display enforcement is available in the Windows application. Choose a monitor there to keep Odyssey fullscreen above ordinary windows.</p>';
  if (!displays) return '<p>Reading connected displays…</p>';
  const { items, pinned, bypassed, parked } = displays;
  const { label: input, tone } = edgeStatus({ edge, displays });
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
      <div class="toolbar">
        <button data-pin="" ${!pinned ? 'disabled' : ''}>${icon('unlock', 25)} Unlock display</button>
        <button data-rescan>${icon('reset', 25)} Refresh</button>
      </div>
    </section>
    <button data-open="edge">
      Touch input <span>Edge Direct <b>Beta</b></span>
      <strong data-health="${tone}">${input}</strong>
      ${icon('right', 23)}
    </button>`;
}
