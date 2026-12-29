// WebView2 can explicitly activate its host when the user touches a child HWND.
// While the native layer owns a contact it supplies normalized client coordinates.
// Never forward a gesture to a different button, station, or telemetry session.
export function touchBridge(s, notice) {
  const fingers = new Map();
  // A keyed MFD cell can be recycled in-place during a second touch or
  // telemetry refresh. The release must still address the original action.
  const command = (button) =>
    button &&
    JSON.stringify(Object.entries(button.dataset).filter(([key]) => key !== 'pressed' && key !== 'active'));
  function hit(x, y) {
    return document.elementFromPoint(x, y);
  }
  function end(id) {
    const info = fingers.get(id);
    if (!info) return;
    fingers.delete(id);
    info.button?.removeAttribute('data-pressed');
    if (info.scroll && info.moved) info.scroll.style.removeProperty('scroll-snap-type');
  }
  function contact({ id, x, y, type }) {
    const cx = x * innerWidth,
      cy = y * innerHeight;
    const down = type === 'down',
      el = type === 'cancel' ? null : hit(cx, cy);
    if (down) {
      end(id);
      if (!el) return;
      const button = el.closest('button'),
        canvas = el.closest('#gl,#pilot');
      const scroll = el.closest('.scroll,.turret-info,.where>div,.dialog');
      const range = el.closest('input[type=range]');
      const target = canvas || range || button || el;
      fingers.set(id, {
        button,
        command: command(button),
        scroll,
        canvas,
        range,
        target,
        x: cx,
        y: cy,
        left: scroll?.scrollLeft,
        top: scroll?.scrollTop,
        session: s.session,
        station: s.station,
      });
      if (!button?.disabled) button?.setAttribute('data-pressed', '');
    }
    const finger = fingers.get(id);
    if (!finger) return;
    const { target, range, canvas, button, scroll } = finger;
    if (
      !target.isConnected ||
      finger.session !== s.session ||
      finger.station !== s.station ||
      finger.command !== command(button)
    )
      type = 'cancel';
    const dx = cx - finger.x,
      dy = cy - finger.y;
    const scale = document.getElementById('deck').getBoundingClientRect().width / 2560;
    if (type !== 'cancel' && Math.hypot(dx, dy) > 12 * scale) {
      finger.moved = true;
      button?.removeAttribute('data-pressed');
    }
    if (canvas || button || target.closest('.mfd .body')) {
      target.dispatchEvent(
        new PointerEvent('pointer' + type, {
          pointerType: 'touch',
          pointerId: id,
          clientX: cx,
          clientY: cy,
          bubbles: true,
          cancelable: true,
        }),
      );
    }
    if (type !== 'cancel') {
      if (range) {
        const bounds = range.getBoundingClientRect();
        const ratio = Math.min(1, Math.max(0, (cx - bounds.left) / bounds.width));
        range.value = String(Math.round(Number(range.min) + ratio * (Number(range.max) - Number(range.min))));
        range.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (finger.moved && scroll && !canvas) {
        scroll.style.scrollSnapType = 'none';
        scroll.scrollLeft = finger.left - dx / scale;
        scroll.scrollTop = finger.top - dy / scale;
      }
    }
    if (type === 'up' || type === 'cancel') {
      end(id);
      if (type !== 'up' || finger.moved || !el || range || canvas) return;
      if (button && el.closest('button') === button && !button.disabled) {
        if (button.matches('[data-record]')) return notice('Alt+Tab to Odyssey before recording keys');
        button.click();
      } else if (el === target && el.id === 'modal') el.click();
      else if (el.closest('input,select')) notice('Alt+Tab to Odyssey to edit this field');
    }
  }
  return {
    contact,
    cancel() {
      for (const id of fingers.keys()) contact({ type: 'cancel', id, x: 0, y: 0 });
    },
  };
}
