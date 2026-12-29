//! A windowed WebView2 child can activate its parent on a tap despite the
//! parent's WM_POINTERACTIVATE response. While the game has focus, target an
//! owned, nonactivating Win32 surface instead. Never forward native clicks
//! or focus into the WebView, just normalized contact data for its UI.
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Phase {
    Down,
    Move,
    Up,
    Cancel,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
struct Contact {
    id: u32,
    x: f64,
    y: f64,
    #[serde(rename = "type")]
    phase: Phase,
}

#[derive(Default)]
struct Contacts(BTreeMap<u32, Contact>);

impl Contacts {
    // Ignore orphaned moves and releases. An interrupted press must never
    // become a tap when a finger comes back into range or its ID is reused.
    fn apply(
        &mut self,
        id: u32,
        phase: Phase,
        point: Option<(f64, f64)>,
        mut send: impl FnMut(Contact),
    ) {
        let old = self.0.remove(&id);
        if (phase == Phase::Down || phase == Phase::Cancel || point.is_none())
            && let Some(c) = old
        {
            send(Contact {
                phase: Phase::Cancel,
                ..c
            });
        }
        let Some((x, y)) = point else {
            return;
        };
        if phase == Phase::Cancel || (phase != Phase::Down && old.is_none()) {
            return;
        }
        let c = Contact { id, x, y, phase };
        if phase != Phase::Up {
            self.0.insert(id, c);
        }
        send(c);
    }

    fn cancel(&mut self, mut send: impl FnMut(Contact)) {
        for (_, c) in std::mem::take(&mut self.0) {
            send(Contact {
                phase: Phase::Cancel,
                ..c
            });
        }
    }
}

fn normalize(x: i32, y: i32, width: i32, height: i32) -> Option<(f64, f64)> {
    if (0..width).contains(&x) && (0..height).contains(&y) {
        Some((x as f64 / width as f64, y as f64 / height as f64))
    } else {
        None
    }
}

#[cfg(windows)]
pub use win::{Input, Layer};

#[cfg(windows)]
mod win {
    use super::*;
    use crate::{Command, controls, emit};
    use serde_json::json;
    use std::{
        cell::{Cell, OnceCell},
        ptr::null_mut,
        time::{Duration, Instant},
    };
    use tao::event_loop::{ControlFlow, EventLoopProxy};
    use windows_sys::{
        Win32::{
            Foundation::{HWND, POINT, RECT},
            Graphics::Gdi::{BLACK_BRUSH, ClientToScreen, GetStockObject, ScreenToClient},
            System::LibraryLoader::GetModuleHandleW,
            UI::{
                Controls::WM_MOUSELEAVE,
                Input::{
                    GetCurrentInputMessageSource, IMDT_MOUSE, IMDT_TOUCHPAD, IMO_INJECTED,
                    INPUT_MESSAGE_SOURCE,
                    KeyboardAndMouse::{TME_LEAVE, TRACKMOUSEEVENT, TrackMouseEvent},
                    Pointer::{
                        GetPointerInfo, POINTER_FLAG_CANCELED, POINTER_FLAG_INCONTACT, POINTER_INFO,
                    },
                },
                TabletPC::{
                    TABLET_DISABLE_FLICKS, TABLET_DISABLE_PENTAPFEEDBACK,
                    TABLET_DISABLE_PRESSANDHOLD, WM_TABLET_QUERYSYSTEMGESTURESTATUS,
                },
                WindowsAndMessaging::*,
            },
        },
        core::w,
    };
    use wry::WebView;

    const MOUSE: u32 = 1 << 16; // WM_POINTER IDs occupy the low 16 bits.
    const POLL: Duration = Duration::from_millis(125);

    // WndProc can run reentrantly. Do not borrow the event loop's mutable
    // state or evaluate JavaScript from inside it. Messages are private, not
    // deserializable from the WebView. A new surface invalidates queued input.
    thread_local! {
        static PROXY: OnceCell<EventLoopProxy<Command>> = const { OnceCell::new() };
        static EPOCH: Cell<u32> = const { Cell::new(0) };
        static GAME: Cell<HWND> = const { Cell::new(null_mut()) };
        static LAST_MOUSE: Cell<Option<Instant>> = const { Cell::new(None) };
    }

    pub struct Input {
        epoch: u32,
        id: u32,
        phase: Phase,
        pos: POINT,
    }

    fn post(id: u32, phase: Phase, pos: POINT) {
        PROXY.with(|p| {
            if let Some(proxy) = p.get() {
                let _ = proxy.send_event(Command::NativeTouch(Input {
                    epoch: EPOCH.get(),
                    id,
                    phase,
                    pos,
                }));
            }
        });
    }

    fn pointer(hwnd: HWND, msg: u32, wp: usize) {
        let id = wp as u16 as u32;
        let mut info = POINTER_INFO::default();
        // SAFETY: Query during dispatch, before the next message invalidates
        // this packet. ptPixelLocation is signed, including negative monitors.
        if unsafe { GetPointerInfo(id, &mut info) } == 0
            || info.pointerFlags & POINTER_FLAG_CANCELED != 0
            || (msg == WM_POINTERUPDATE && info.pointerFlags & POINTER_FLAG_INCONTACT == 0)
        {
            post(id, Phase::Cancel, POINT::default());
            return;
        }
        let mut pos = info.ptPixelLocation;
        // SAFETY: pos is writable and hwnd is the current message's receiver.
        if unsafe { ScreenToClient(hwnd, &mut pos) } == 0 {
            post(id, Phase::Cancel, pos);
            return;
        }
        let phase = match msg {
            WM_POINTERDOWN => Phase::Down,
            WM_POINTERUP => Phase::Up,
            _ => Phase::Move,
        };
        post(id, phase, pos);
    }

    fn mouse(hwnd: HWND, msg: u32, lp: isize) {
        let mut source = INPUT_MESSAGE_SOURCE::default();
        // SAFETY: Read metadata for this message only. Discard touch/pen
        // compatibility packets, so one contact cannot generate two taps.
        if unsafe { GetCurrentInputMessageSource(&mut source) } == 0
            || !matches!(source.deviceType, IMDT_MOUSE | IMDT_TOUCHPAD)
            || source.originId == IMO_INJECTED
            || unsafe { GetMessageExtraInfo() } as u32 & 0xffff_ff00 == 0xff51_5700
        {
            return;
        }
        let phase = match msg {
            WM_LBUTTONDOWN => {
                // Track leave instead of taking the game's mouse capture.
                let mut tracker = TRACKMOUSEEVENT {
                    cbSize: size_of::<TRACKMOUSEEVENT>() as u32,
                    dwFlags: TME_LEAVE,
                    hwndTrack: hwnd,
                    dwHoverTime: 0,
                };
                // SAFETY: This call only tracks departure from the overlay.
                unsafe {
                    TrackMouseEvent(&mut tracker);
                }
                Phase::Down
            }
            WM_LBUTTONUP => Phase::Up,
            _ => {
                if LAST_MOUSE
                    .get()
                    .is_some_and(|t| t.elapsed() < Duration::from_millis(16))
                {
                    return;
                }
                LAST_MOUSE.set(Some(Instant::now()));
                Phase::Move
            }
        };
        post(
            MOUSE,
            phase,
            POINT {
                x: lp as i16 as i32,
                y: (lp >> 16) as i16 as i32,
            },
        );
    }

    unsafe extern "system" fn procedure(hwnd: HWND, msg: u32, wp: usize, lp: isize) -> isize {
        // Windows implicitly captures each WM_POINTER contact until release.
        // Consume the whole sequence, including hover and capture changes.
        // DefWindowProc may otherwise synthesize gestures and mouse clicks.
        match msg {
            WM_MOUSEACTIVATE => return MA_NOACTIVATE as isize,
            WM_POINTERACTIVATE => return PA_NOACTIVATE as isize,
            // This popup is only hit-testable while the game owns focus.
            // Never forward cursor selection to the owner or install a new
            // cursor over the game's. No global ShowCursor/ClipCursor changes.
            WM_SETCURSOR => {
                // Explicitly clear a stale arrow while the pointer is on
                // our protected client. A null class cursor alone inherits it.
                // SAFETY: Only operate on our own hit-tested client area.
                if wp == hwnd as usize
                    && lp as u16 as u32 == HTCLIENT
                    && !GAME.get().is_null()
                    && unsafe { GetForegroundWindow() } == GAME.get()
                {
                    unsafe {
                        SetCursor(null_mut());
                    }
                }
                return 1;
            }
            WM_TABLET_QUERYSYSTEMGESTURESTATUS => {
                return (TABLET_DISABLE_FLICKS
                    | TABLET_DISABLE_PRESSANDHOLD
                    | TABLET_DISABLE_PENTAPFEEDBACK) as isize;
            }
            WM_NCHITTEST => {
                // The foreground can change between two polls. Allow ordinary
                // WebView input immediately when Alt+Tab returns to Odyssey.
                if GAME.get().is_null() || unsafe { GetForegroundWindow() } != GAME.get() {
                    return HTTRANSPARENT as isize;
                }
                return HTCLIENT as isize;
            }
            WM_POINTERDOWN | WM_POINTERUPDATE | WM_POINTERUP => pointer(hwnd, msg, wp),
            WM_POINTERCAPTURECHANGED
            | WM_POINTERLEAVE
            | WM_POINTERROUTEDAWAY
            | WM_POINTERROUTEDRELEASED => {
                post(wp as u16 as u32, Phase::Cancel, POINT::default());
            }
            WM_POINTERENTER | WM_POINTERROUTEDTO | WM_POINTERWHEEL | WM_POINTERHWHEEL
            | WM_NCPOINTERDOWN | WM_NCPOINTERUPDATE | WM_NCPOINTERUP => {}
            WM_LBUTTONDOWN | WM_LBUTTONUP | WM_MOUSEMOVE => mouse(hwnd, msg, lp),
            WM_MOUSELEAVE | WM_CAPTURECHANGED => post(MOUSE, Phase::Cancel, POINT::default()),
            WM_CANCELMODE | WM_DESTROY => post(u32::MAX, Phase::Cancel, POINT::default()),
            // SAFETY: Pass other messages, unmodified, to the system handler.
            _ => return unsafe { DefWindowProcW(hwnd, msg, wp, lp) },
        }
        0
    }

    #[derive(Clone, Copy, PartialEq)]
    struct Area {
        x: i32,
        y: i32,
        w: i32,
        h: i32,
    }

    fn client(owner: HWND) -> Option<Area> {
        let mut r = RECT::default();
        let mut p = POINT::default();
        // SAFETY: Win32 writes the owner client rectangle and origin into
        // stack-backed structures. The owned popup excludes title bars.
        unsafe {
            if IsWindowVisible(owner) == 0
                || IsIconic(owner) != 0
                || GetClientRect(owner, &mut r) == 0
                || r.right <= 0
                || r.bottom <= 0
                || ClientToScreen(owner, &mut p) == 0
            {
                return None;
            }
        }
        Some(Area {
            x: p.x,
            y: p.y,
            w: r.right,
            h: r.bottom,
        })
    }

    pub struct Layer {
        owner: HWND,
        hwnd: HWND,
        area: Option<Area>,
        contacts: Contacts,
        cursor: crate::cursor::Recovery,
        enabled: bool,
        next: Instant,
    }

    impl Layer {
        pub fn create(owner: isize, proxy: EventLoopProxy<Command>) -> Option<Self> {
            let owner = owner as HWND;
            let name = w!("Odyssey.Touch.v4");
            // SAFETY: This class and procedure belong to our process. The
            // popup is owned by the Tao window and only touches its client.
            // Alpha 0 would be click-through. Alpha 1 keeps hit testing.
            let hwnd = unsafe {
                let instance = GetModuleHandleW(null_mut());
                let class = WNDCLASSW {
                    hInstance: instance,
                    lpszClassName: name,
                    lpfnWndProc: Some(procedure),
                    // No class cursor. Installing an arrow on the touch surface
                    // can leave it visible above the game's raw-input camera.
                    hCursor: null_mut(),
                    hbrBackground: GetStockObject(BLACK_BRUSH),
                    ..Default::default()
                };
                if RegisterClassW(&class) == 0 {
                    return None;
                }
                let window = CreateWindowExW(
                    WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_LAYERED,
                    name,
                    name,
                    WS_POPUP,
                    0,
                    0,
                    0,
                    0,
                    owner,
                    null_mut(),
                    instance,
                    null_mut(),
                );
                if window.is_null() {
                    return None;
                }
                if SetLayeredWindowAttributes(window, 0, 1, LWA_ALPHA) == 0 {
                    DestroyWindow(window);
                    return None;
                }
                window
            };
            PROXY.with(|slot| {
                let _ = slot.set(proxy);
            });
            Some(Self {
                owner,
                hwnd,
                area: None,
                contacts: Contacts::default(),
                cursor: crate::cursor::Recovery::default(),
                enabled: false,
                next: Instant::now(),
            })
        }

        pub fn refresh(&mut self) {
            self.next = Instant::now();
        }

        pub fn input(&mut self, web: &WebView, input: Input, mut guard: impl FnMut() -> bool) {
            let Some(area) = self.area else {
                return;
            };
            if input.epoch != EPOCH.get() {
                return;
            }
            // SAFETY: GetForegroundWindow returns an opaque handle for comparison.
            if unsafe { GetForegroundWindow() } != GAME.get()
                || client(self.owner) != self.area
                || client(self.hwnd) != self.area
            {
                self.hide(web);
                self.refresh();
                return;
            }
            if input.id < MOUSE && input.phase == Phase::Down {
                self.cursor.contact(Instant::now());
            }
            let send = |c| emit(web, "native_touch", json!(c));
            if input.id == u32::MAX {
                self.contacts.cancel(send);
                return;
            }
            if input.id == MOUSE && input.phase != Phase::Cancel && guard() {
                self.contacts.apply(MOUSE, Phase::Cancel, None, send);
                return;
            }
            self.contacts.apply(
                input.id,
                input.phase,
                normalize(input.pos.x, input.pos.y, area.w, area.h),
                send,
            );
        }

        fn invalidate(&mut self, web: &WebView) {
            self.cursor.cancel();
            EPOCH.set(EPOCH.get().wrapping_add(1));
            self.contacts
                .cancel(|c| emit(web, "native_touch", json!(c)));
        }

        fn hide(&mut self, web: &WebView) {
            let was_active = self.area.take().is_some();
            GAME.set(null_mut());
            // Windows may re-show an owned popup when restoring a minimized
            // owner, even if the foreground has changed since minimization.
            // SAFETY: Only the owned popup is hidden. Never change game focus.
            unsafe {
                if was_active || IsWindowVisible(self.hwnd) != 0 {
                    ShowWindow(self.hwnd, SW_HIDE);
                }
            }
            if was_active {
                self.invalidate(web);
                emit(web, "touch_protection", json!(false));
            }
        }

        fn sync(&mut self, web: &WebView) {
            // SAFETY: Query handles and z-order on the UI thread. The popup
            // stays immediately above its owner, below unrelated foreground
            // windows. Do not promote a normal Odyssey window to topmost.
            unsafe {
                let game = GetForegroundWindow();
                if !self.enabled || !controls::is_game(game) {
                    self.hide(web);
                    return;
                }
                let Some(area) = client(self.owner) else {
                    self.hide(web);
                    return;
                };
                let prev = GetWindow(self.owner, GW_HWNDPREV);
                // Hotplug and per-monitor DPI changes may relocate the popup
                // independently. Invalidate queued presses before realigning.
                let changed = self.area != Some(area)
                    || GAME.get() != game
                    || client(self.hwnd) != Some(area);
                if !changed && prev == self.hwnd {
                    return;
                }
                if changed {
                    self.invalidate(web);
                }
                let topmost = |h| GetWindowLongW(h, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST != 0;
                let insert = if prev == self.hwnd {
                    HWND_TOP
                } else if !prev.is_null() && topmost(prev) == topmost(self.owner) {
                    prev
                } else if topmost(self.owner) {
                    HWND_TOPMOST
                } else {
                    HWND_NOTOPMOST
                };
                let mut flags = SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_SHOWWINDOW;
                if prev == self.hwnd {
                    flags |= SWP_NOZORDER;
                }
                GAME.set(game);
                if SetWindowPos(self.hwnd, insert, area.x, area.y, area.w, area.h, flags) == 0 {
                    GAME.set(null_mut());
                    self.hide(web);
                    return;
                }
                if self.area.replace(area).is_none() {
                    emit(web, "touch_protection", json!(true));
                }
            }
        }

        pub fn wait(
            &mut self,
            web: &WebView,
            enabled: bool,
            recover: bool,
            flow: &mut ControlFlow,
        ) {
            if !recover {
                self.cursor.cancel();
            }
            if self.enabled != enabled || (enabled && Instant::now() >= self.next) {
                self.enabled = enabled;
                self.sync(web);
                if recover && self.area.is_some() {
                    self.cursor.poll(GAME.get(), web)
                }
                self.next = Instant::now() + POLL;
            }
            if enabled && !matches!(*flow,ControlFlow::WaitUntil(t) if t<=self.next) {
                *flow = ControlFlow::WaitUntil(self.next);
            }
        }
    }

    impl Drop for Layer {
        fn drop(&mut self) {
            GAME.set(null_mut());
            // SAFETY: Destroy our own popup on its creation thread. It may
            // already have been destroyed together with the owner.
            unsafe {
                if IsWindow(self.hwnd) != 0 {
                    DestroyWindow(self.hwnd);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_contacts_cancel_independently_and_orphan_releases_do_not_tap() {
        let mut active = Contacts::default();
        let mut out = vec![];
        let point = Some((0.5, 0.25));
        let mut send = |c: Contact| out.push((c.id, c.phase));
        active.apply(1, Phase::Down, point, &mut send);
        active.apply(2, Phase::Down, point, &mut send);
        active.apply(2, Phase::Move, point, &mut send);
        active.apply(1, Phase::Cancel, None, &mut send);
        active.apply(1, Phase::Up, point, &mut send);
        active.apply(2, Phase::Up, point, &mut send);
        active.apply(2, Phase::Cancel, None, &mut send);
        assert_eq!(
            out,
            [
                (1, Phase::Down),
                (2, Phase::Down),
                (2, Phase::Move),
                (1, Phase::Cancel),
                (2, Phase::Up)
            ]
        );
    }
    #[test]
    fn moving_or_hiding_surface_releases_all_and_outside_never_clicks() {
        let mut active = Contacts::default();
        let mut out = vec![];
        let mut send = |c: Contact| out.push(c.phase);
        let point = normalize(1280, 360, 2560, 720);
        assert_eq!(point, Some((0.5, 0.5)));
        assert_eq!(normalize(-1, 3, 100, 50), None);
        assert_eq!(normalize(4, 3, 0, 0), None);
        active.apply(1, Phase::Down, point, &mut send);
        active.apply(1, Phase::Move, normalize(2560, 359, 2560, 720), &mut send);
        active.apply(2, Phase::Down, point, &mut send);
        active.cancel(&mut send);
        active.apply(2, Phase::Up, point, &mut send);
        assert_eq!(
            out,
            [Phase::Down, Phase::Cancel, Phase::Down, Phase::Cancel]
        );
    }
}
