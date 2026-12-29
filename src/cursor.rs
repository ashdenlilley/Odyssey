//! Observe a short touch → mouse handover while the game owns the foreground.
//! The layer owns its *own* cursor. Only the game can choose its cursor.
use std::time::{Duration, Instant};

#[derive(Clone, Copy, PartialEq)]
enum Cursor {
    Hidden,
    Suppressed,
    Arrow,
    Other,
}

#[derive(Default)]
pub struct Recovery {
    hidden: bool,
    until: Option<Instant>,
    requested: Option<Instant>,
    status: &'static str,
    #[cfg(windows)]
    reported: &'static str,
}

impl Recovery {
    pub fn cancel(&mut self) {
        self.until = None;
        self.requested = None;
        self.hidden = false;
    }
    pub fn contact(&mut self, now: Instant) {
        if self.requested.is_some() {
            return;
        }
        if self.hidden || self.until.is_some() {
            self.until = Some(now + Duration::from_secs(8));
        } else if self.status.is_empty() {
            self.status = "No hidden pointer before touch";
        }
    }
    // Report a visible standard arrow once only. A visible pointer before
    // contact, a custom game cursor, or an expired opportunity never qualifies.
    fn sample(&mut self, cursor: Cursor, now: Instant) -> bool {
        if cursor != Cursor::Suppressed {
            self.hidden = cursor == Cursor::Hidden
        }
        if let Some(at) = self.requested {
            if now.duration_since(at) >= Duration::from_millis(250) {
                self.status = match cursor {
                    Cursor::Arrow => "Windows arrow still visible after refresh",
                    Cursor::Other => "Game selected another cursor",
                    Cursor::Hidden => "Pointer hidden after refresh",
                    Cursor::Suppressed => "Touch still suppressing pointer",
                };
                self.requested = None;
            }
            return false;
        }
        let Some(until) = self.until else {
            return false;
        };
        if now >= until {
            self.until = None;
            self.status = "No Windows arrow detected in 8 s";
            return false;
        }
        match cursor {
            Cursor::Arrow => {
                self.until = None;
                self.requested = Some(now);
                self.status = "Arrow detected · Refresh requested";
                true
            }
            Cursor::Other => {
                self.until = None;
                self.status = "Custom cursor left unchanged";
                false
            }
            _ => false,
        }
    }
}

#[cfg(windows)]
impl Recovery {
    pub fn poll(&mut self, game: windows_sys::Win32::Foundation::HWND, web: &wry::WebView) {
        use std::ptr::null_mut;
        use windows_sys::Win32::{
            Foundation::RECT, Graphics::Gdi::ScreenToClient, UI::WindowsAndMessaging::*,
        };
        // SAFETY: The handle belongs to the foreground game validated by the
        // input layer. All structures live on this stack. No cursor ownership,
        // clipping, mouse capture or display counters are changed here.
        unsafe {
            let mut info = CURSORINFO {
                cbSize: size_of::<CURSORINFO>() as u32,
                ..Default::default()
            };
            if game.is_null() || game != GetForegroundWindow() || GetCursorInfo(&mut info) == 0 {
                self.cancel();
                return;
            }
            let cursor = if info.flags & CURSOR_SUPPRESSED != 0 {
                Cursor::Suppressed
            } else if info.flags & CURSOR_SHOWING == 0 || info.hCursor.is_null() {
                Cursor::Hidden
            } else if info.hCursor == LoadCursorW(null_mut(), IDC_ARROW) {
                Cursor::Arrow
            } else {
                Cursor::Other
            };
            if self.sample(cursor, Instant::now()) {
                let mut pos = info.ptScreenPos;
                let mut r = RECT::default();
                // Limit the request to the game's actual client, never its
                // non-client frame, menus, overlays or another application.
                if WindowFromPoint(pos) != game
                    || ScreenToClient(game, &mut pos) == 0
                    || GetClientRect(game, &mut r) == 0
                    || !(r.left..r.right).contains(&pos.x)
                    || !(r.top..r.bottom).contains(&pos.y)
                    || GetForegroundWindow() != game
                {
                    self.requested = None;
                    self.status = "Arrow outside game client";
                } else {
                    // WM_MOUSEMOVE is a reason code in the high word. Only
                    // WM_SETCURSOR is posted. Never send a mouse or key event.
                    let reason = ((WM_MOUSEMOVE << 16) | HTCLIENT) as isize;
                    if SendNotifyMessageW(game, WM_SETCURSOR, game as usize, reason) == 0 {
                        self.requested = None;
                        self.status = "Cursor refresh unavailable";
                    }
                }
            }
            if self.status != self.reported {
                self.reported = self.status;
                crate::emit(web, "cursor_status", serde_json::json!(self.status));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recovery_is_bounded_and_ignores_existing_menu_cursors() {
        let mut r = Recovery::default();
        let t = Instant::now();
        assert!(!r.sample(Cursor::Arrow, t));
        r.contact(t);
        assert!(!r.sample(Cursor::Arrow, t));
        assert!(!r.sample(Cursor::Hidden, t));
        r.contact(t);
        assert!(!r.sample(Cursor::Suppressed, t));
        assert!(r.sample(Cursor::Arrow, t));
        assert!(!r.sample(Cursor::Arrow, t + Duration::from_millis(100)));
        assert!(!r.sample(Cursor::Arrow, t + Duration::from_millis(320)));
        assert!(r.status.contains("still visible"));
        assert!(!r.sample(Cursor::Hidden, t));
        r.contact(t);
        assert!(!r.sample(Cursor::Other, t));
        assert!(!r.sample(Cursor::Arrow, t));
        r.sample(Cursor::Hidden, t);
        r.contact(t);
        assert!(!r.sample(Cursor::Arrow, t + Duration::from_secs(9)));
        r.sample(Cursor::Hidden, t);
        r.contact(t);
        r.cancel();
        assert!(!r.sample(Cursor::Arrow, t));
    }
}
