import { esc, icon } from './graphics.js';
import { keypad } from './industry-keyboard.js';

const decimal = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 3 });
const compact = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 2 });
export const num = (n) => (Number.isFinite(n) ? decimal.format(n) : '—');
export const money = (n) => (Number.isFinite(n) && Math.abs(n) >= 100000 ? compact.format(n) : num(n));
export function age(timestamp) {
  if (!timestamp) return 'unknown age';
  const seconds = Math.max(0, Date.now() / 1000 - timestamp);
  if (seconds < 60) return 'now';
  for (const [unit, duration] of [
    ['d', 86400],
    ['h', 3600],
    ['m', 60],
  ])
    if (seconds >= duration) return Math.floor(seconds / duration) + unit + ' ago';
}
export function btn(action, label, value = '', active = false, disabled = false) {
  return `<button data-ind="${esc(action)}" data-value="${esc(value)}"${active ? ' class="lit"' : ''}${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
}
export const title = (label) => `<h3>${esc(label)}</h3>`;
export const group = (...parts) => '<div class="ind-group">' + parts.join('') + '</div>';
export const row = (label, text, tone = '') =>
  `<div class="ind-row"><span>${esc(label)}</span><strong class="${tone}">${esc(text)}</strong></div>`;
export const note = (text, tone = '') => `<p class="${tone}">${esc(text)}</p>`;
export const stat = (label, value, tone = '') =>
  `<div class="ind-stat ${tone}"><small>${esc(label)}</small><b>${esc(value)}</b></div>`;
export function numericUI(s) {
  function field(key, label, unit = '') {
    const active = s.field === key;
    return `<button data-ind="field" data-value="${esc(key)}" class="ind-field${active ? ' focus' : ''}">
      <span>${esc(label)}</span><b>${esc(s[key] || '—')}</b>${unit ? `<small>${esc(unit)}</small>` : ''}</button>`;
  }
  return { esc, num, money, row, group, btn, field, note, title, pad: () => keypad(btn, s.field) };
}

export function header(s, data, system, place) {
  const state = data.state === 'CURRENT' && Date.now() / 1000 - data.updated > 7200 ? 'STALE' : data.state;
  return `<strong>${icon('credits', 35)} Industry</strong>
    <nav>${['Mining', 'Market', 'Cargo', 'Routes'].map((t) => btn('tab', t, t, s.tab === t)).join('')}</nav>
    <div class="ind-space">${place ? icon('cross', 21) + esc(place) : ''}</div>
    <button data-ind="systems">${icon('map', 24)}${esc(s.system === 'current' ? 'Here · ' + (system || '?') : system || 'All systems')} ${icon('down', 18)}</button>
    <button data-ind="status" class="ind-status"><i class="${state === 'CURRENT' ? 'good' : state === 'UPDATING' ? '' : 'warn'}"></i>UEX · ${esc(state)}<small>${data.updated ? age(data.updated) : 'No snapshot'}</small></button>
    <button data-ind="refresh" aria-label="Refresh market"${state === 'UPDATING' ? ' disabled' : ''}>${icon('cycle', 30)}</button>
    <button data-ind="exit">${icon('close', 26)}Exit</button>`;
}

export function dataStatus(data) {
  return (
    group(title('Market data · UEX'), btn('status', 'Back')) +
    Object.entries({
      commodities: 'Commodities',
      terminals: 'Terminals',
      prices: 'Terminal prices',
      rawPrices: 'Raw prices',
      marketplace: 'Player summaries',
      refineries: 'Refinery bonuses',
      distances: 'Distances',
    })
      .filter(([key]) => data[key])
      .map(([key, label]) => {
        const time = data.downloads?.[key];
        return row(
          label + ' · ' + num(data[key].length),
          time
            ? new Date(time * 1000).toLocaleString('en-GB')
            : key === 'commodities'
              ? 'Bundled'
              : 'No download',
        );
      })
      .join('') +
    (data.error ? note(data.error, 'warn') : '') +
    note(
      'Local download times. Reports can be older. Community prices and demand can change before you arrive.',
    ) +
    note('Mining and blueprints · Star Citizen Wiki API · api.star-citizen.wiki') +
    btn('refresh', 'Refresh market', '', true, data.state === 'UPDATING')
  );
}
