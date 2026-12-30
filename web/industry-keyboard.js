// These keys edit local strings only. Edge Direct uses the same button tap as a mouse.
export function keyboard(btn, symbols) {
  const rows = symbols ? ['1234567890', "-./'()"] : ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
  return `<div class="ind-keys">${rows
    .map(
      (letters, i) =>
        `<div>${[...letters].map((k) => btn('letter', k, k)).join('')}${i === rows.length - 1 ? btn('letter', '⌫', 'back') : ''}</div>`,
    )
    .join(
      '',
    )}<div>${btn('symbols', symbols ? 'ABC' : '123')}${btn('letter', 'Space', ' ')}${btn('letter', 'Clear', 'clear')}</div></div>`;
}

export function keypad(btn, key) {
  // Include the target in the command. A second contact selecting another field
  // invalidates a held key in touchBridge instead of editing the wrong value.
  return `<div class="ind-pad">${['7', '8', '9', '⌫', '4', '5', '6', 'C', '1', '2', '3', '.', '0', 'Enter']
    .map((k) =>
      btn(
        'digit',
        k,
        key + '/' + k,
        k === 'Enter',
        !key || (/^(quality|editQuality)$/.test(key) && k === '.'),
      ),
    )
    .join('')}</div>`;
}

export function editNumber(current, key, digit, replace) {
  if (digit === 'C') return '';
  if (digit === '⌫') return current.slice(0, -1);
  if (!/^[0-9.]$/.test(digit)) return current;
  const text = replace ? '' : current;
  if (digit === '.')
    return /^(quality|editQuality)$/.test(key) || text.includes('.') ? current : (text || '0') + '.';
  const next = (text + digit).replace(/^0+(?=\d)/, '');
  if (next.length > 12 || (/^(quality|editQuality)$/.test(key) && Number(next) > 1000)) return current;
  return next;
}

export function editText(text, key) {
  if (key === 'clear') return '';
  if (key === 'back') return text.slice(0, -1);
  return (text + key).slice(0, 40);
}
