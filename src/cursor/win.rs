use super::{Action, Cursor, Mode, Recovery, guard::Guard};
use std::{ptr::null_mut, time::Instant};
use windows_sys::Win32::{
    Foundation::{HWND, POINT, RECT},
    Graphics::Gdi::ScreenToClient,
    UI::{
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, VK_ESCAPE, VK_F, VK_F1, VK_F2, VK_F11, VK_I, VK_LWIN, VK_RWIN, VK_TAB,
        },
        WindowsAndMessaging::*,
    },
};

pub(super) fn reading(game: HWND) -> Option<(Cursor, bool)> {
    let mut info = CURSORINFO {
        cbSize: size_of::<CURSORINFO>() as u32,
        ..Default::default()
    };
    // SAFETY: Win32 checks the handles. All output objects live on this stack.
    unsafe {
        if game.is_null() || GetForegroundWindow() != game || GetCursorInfo(&mut info) == 0 {
            return None;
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
        Some((cursor, over_client(game, info.ptScreenPos)))
    }
}

fn over_client(game: HWND, mut point: POINT) -> bool {
    let mut r = RECT::default();
    // SAFETY: Read-only hit test with stack-backed point and client rect.
    unsafe {
        WindowFromPoint(point) == game
            && ScreenToClient(game, &mut point) != 0
            && GetClientRect(game, &mut r) != 0
            && (r.left..r.right).contains(&point.x)
            && (r.top..r.bottom).contains(&point.y)
            && GetForegroundWindow() == game
    }
}

pub(super) fn release_key() -> bool {
    // Only test whether a menu or interaction key is currently held. No
    // keyboard hooks, event suppression, storage or input synthesis.
    [
        VK_ESCAPE, VK_F1, VK_F2, VK_F11, VK_F, VK_I, VK_TAB, VK_LWIN, VK_RWIN,
    ]
    .into_iter()
    .any(|key| unsafe { GetAsyncKeyState(key.into()) } < 0)
}

impl Recovery {
    pub fn configure(&mut self, mode: Mode, web: &wry::WebView) {
        self.set_mode(mode);
        self.report(web);
    }

    pub fn release(&mut self, web: &wry::WebView) {
        self.cancel();
        self.status = if Guard::show() {
            "Pointer released · Ready for a new touch"
        } else {
            "Windows could not restore the pointer"
        };
        self.report(web);
    }

    fn report(&mut self, web: &wry::WebView) {
        if self.status != self.reported {
            self.reported = self.status;
            crate::emit(web, "cursor_status", serde_json::json!(self.status));
        }
    }

    pub fn watching(&self) -> bool {
        self.until.is_some()
    }

    pub fn poll(&mut self, game: HWND, web: &wry::WebView) {
        if matches!(self.mode, Mode::Waiting | Mode::Off) {
            return;
        }
        if release_key() {
            self.menu(Instant::now());
            self.report(web);
            return;
        }
        if self.paused(Instant::now()) {
            return;
        }
        if let Some(guard) = &mut self.guard {
            self.status = match guard.pulse() {
                Ok(status) => status,
                Err(reason) => {
                    self.guard = None;
                    self.reset();
                    reason
                }
            };
        } else if let Some((cursor, inside)) = reading(game) {
            match self.sample(cursor, inside, Instant::now()) {
                Action::None => {}
                Action::StartGuard => {
                    self.reset();
                    self.status = match Guard::start(game) {
                        Ok(guard) => {
                            self.guard = Some(guard);
                            "Windows arrow detected · Starting guard"
                        }
                        Err(_) => "Could not start pointer guard",
                    };
                }
                Action::Refresh => {
                    // Only WM_SETCURSOR is sent. WM_MOUSEMOVE is its reason
                    // code, not a separate mouse event.
                    let reason = ((WM_MOUSEMOVE << 16) | HTCLIENT) as isize;
                    // SAFETY: Standard notification, no pointer parameters.
                    unsafe {
                        if game != GetForegroundWindow()
                            || SendNotifyMessageW(game, WM_SETCURSOR, game as usize, reason) == 0
                        {
                            if !matches!(self.mode, Mode::Hide(_)) {
                                self.reset();
                            }
                            self.status = "Cursor refresh unavailable";
                        }
                    }
                }
            }
        } else {
            self.cancel();
            self.status = "Game focus or cursor information unavailable";
        }
        self.report(web);
    }
}
