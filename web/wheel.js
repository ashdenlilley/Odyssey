// Windows can send the wheel to whatever is under the pointer while the game
// is in front. A tap also leaves the pointer on the Edge. Accept the wheel and
// its button only after a left click here. A touch or a switch to another
// window ends that. Otherwise input meant for the game moves the displays.
export function guardWheel() {
  let mouse = false;
  const claim = (e) => {
    if (e.type === 'pointerdown' && e.button === 0) mouse = e.pointerType === 'mouse';
    if (mouse || (e.type !== 'wheel' && e.button !== 1)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  // Capture on window runs ahead of every list, model and swipe handler. With
  // another button already held, a wheel press only sends mousedown.
  for (const type of ['pointerdown', 'mousedown', 'wheel'])
    addEventListener(type, claim, { capture: true, passive: false });
  addEventListener('blur', () => (mouse = false));
}
