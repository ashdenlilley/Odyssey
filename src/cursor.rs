//! A protected touch can leave a Windows arrow over the game's raw-input
//! camera. Only follow an observed hidden → touch → visible-arrow transition.
use std::time::{Duration, Instant};

mod guard;
#[cfg(windows)]
pub use guard::guard_main;
#[cfg(windows)]
mod win;

#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub enum Mode {
    #[default]
    Off,
    Waiting,
    Refresh(u64),
    Hide(u64),
}

pub fn menu_command(name: &str) -> bool {
    matches!(
        name,
        "star_map" | "v_starmap" | "mobiglas" | "inventory" | "pc_pit_inventory"
    )
}

impl Mode {
    pub fn select(enabled: bool, hide: bool, session: Option<u64>) -> Self {
        match (enabled, hide, session) {
            (false, _, _) => Self::Off,
            (_, _, None) => Self::Waiting,
            (_, false, Some(id)) => Self::Refresh(id),
            (_, true, Some(id)) => Self::Hide(id),
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Cursor {
    Hidden,
    Suppressed,
    Arrow,
    Other,
}

#[derive(Debug, PartialEq)]
enum Action {
    None,
    Refresh,
    StartGuard,
}

#[derive(Default)]
pub struct Recovery {
    mode: Mode,
    hidden: bool,
    until: Option<Instant>,
    requested: bool,
    visible_since: Option<Instant>,
    menu_until: Option<Instant>,
    status: &'static str,
    #[cfg(windows)]
    reported: &'static str,
    #[cfg(windows)]
    guard: Option<guard::Guard>,
}

impl Recovery {
    fn reset(&mut self) {
        self.until = None;
        self.requested = false;
        self.visible_since = None;
        self.hidden = false;
    }

    fn set_mode(&mut self, mode: Mode) {
        if self.mode != mode {
            self.cancel();
            self.mode = mode;
        }
    }

    pub fn cancel(&mut self) {
        if self.until.is_some() {
            self.status = "Check ended · Gameplay or focus changed";
        }
        #[cfg(windows)]
        if let Some(guard) = self.guard.take() {
            self.status = guard.stop();
        }
        self.reset();
    }

    // The SDK menu flag covers pause only. A known map/inventory action
    // invalidates the whole touch even if the menu opens asynchronously.
    pub fn menu(&mut self, now: Instant) {
        self.cancel();
        self.menu_until = Some(now + Duration::from_secs(2));
        self.status = "Recovery paused · Menu or interaction";
    }

    fn paused(&self, now: Instant) -> bool {
        self.menu_until.is_some_and(|end| now < end)
    }

    pub fn contact(&mut self, now: Instant) {
        #[cfg(windows)]
        if self.guard.is_some() {
            return;
        }
        if self.requested || self.paused(now) {
            return;
        }
        match self.mode {
            Mode::Off => self.status = "Recovery paused · Check display settings",
            Mode::Waiting => self.status = "Touch detected · Waiting for live gameplay",
            _ if self.hidden || self.until.is_some() => {
                self.until = Some(now + Duration::from_secs(8));
                self.status = "Touch detected · Watching for Windows arrow";
            }
            _ => self.status = "No hidden pointer before touch",
        }
    }

    fn sample(&mut self, cursor: Cursor, in_game: bool, now: Instant) -> Action {
        // Suppression is Windows' touch mode. It is not evidence that the
        // game had previously hidden the mouse.
        if self.paused(now) {
            return Action::None;
        }
        if cursor != Cursor::Suppressed {
            self.hidden = cursor == Cursor::Hidden && in_game;
        }
        let Some(until) = self.until else {
            return Action::None;
        };
        if now >= until {
            self.reset();
            self.status = "No sustained Windows arrow over game in 8 s";
            return Action::None;
        }
        // The first visible sample can still be over the Edge. Keep the
        // opportunity open without touching the pointer on another window.
        if !in_game || cursor == Cursor::Suppressed {
            self.visible_since = None;
            return Action::None;
        }
        if self.requested {
            if cursor == Cursor::Arrow {
                let since = *self.visible_since.get_or_insert(now);
                if now.duration_since(since) < Duration::from_millis(250) {
                    return Action::None;
                }
                self.reset();
                if matches!(self.mode, Mode::Hide(_)) {
                    return Action::StartGuard;
                }
                self.status = "Windows arrow still visible after refresh";
            } else {
                self.reset();
                self.status = if cursor == Cursor::Hidden {
                    self.hidden = true;
                    "Pointer hidden after refresh"
                } else {
                    "Game selected another cursor"
                };
            }
            return Action::None;
        }
        match cursor {
            Cursor::Arrow => match self.mode {
                Mode::Hide(_) | Mode::Refresh(_) => {
                    self.requested = true;
                    self.visible_since = Some(now);
                    self.status = "Arrow detected · Refresh requested";
                    Action::Refresh
                }
                _ => Action::None,
            },
            Cursor::Other => {
                self.until = None;
                self.status = "Custom cursor left unchanged";
                Action::None
            }
            _ => Action::None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Action::*;

    #[test]
    fn a_guard_requires_the_explicit_opt_in_and_a_current_session() {
        assert_eq!(Mode::select(true, false, Some(1)), Mode::Refresh(1));
        assert_eq!(Mode::select(true, true, Some(1)), Mode::Hide(1));
        assert_eq!(Mode::select(false, true, Some(1)), Mode::Off);
        assert_eq!(Mode::select(true, true, Option::None), Mode::Waiting);
        let t = Instant::now();
        for mode in [Mode::Off, Mode::Waiting] {
            let mut r = Recovery::default();
            r.set_mode(mode);
            r.sample(Cursor::Hidden, true, t);
            r.contact(t);
            assert_eq!(r.sample(Cursor::Arrow, true, t), None);
            assert!(!r.status.is_empty());
        }
    }

    #[test]
    fn new_arrow_may_cross_from_edge_before_returning_to_game() {
        let mut r = Recovery::default();
        let t = Instant::now();
        r.set_mode(Mode::Hide(12));
        r.sample(Cursor::Hidden, true, t);
        r.sample(Cursor::Suppressed, false, t);
        r.contact(t);
        assert_eq!(r.sample(Cursor::Arrow, false, t), None);
        assert_eq!(r.sample(Cursor::Other, false, t), None);
        assert_eq!(r.sample(Cursor::Arrow, true, t), Refresh);
        assert_eq!(
            r.sample(Cursor::Arrow, false, t + Duration::from_millis(260)),
            None
        );
        assert_eq!(
            r.sample(Cursor::Arrow, true, t + Duration::from_millis(300)),
            None
        );
        assert_eq!(
            r.sample(Cursor::Arrow, true, t + Duration::from_millis(550)),
            StartGuard
        );
        assert_eq!(r.sample(Cursor::Arrow, true, t), None);
        r.contact(t);
        assert_eq!(r.status, "No hidden pointer before touch");
        assert_eq!(r.sample(Cursor::Arrow, true, t), None);
    }

    #[test]
    fn no_guard_on_suppression_alone_or_menu_custom_cursor_or_changed_session() {
        let t = Instant::now();
        let mut r = Recovery::default();
        r.set_mode(Mode::Hide(1));
        for cursor in [Cursor::Suppressed, Cursor::Arrow, Cursor::Other] {
            r.sample(cursor, true, t);
            r.contact(t);
            assert_eq!(r.sample(Cursor::Arrow, true, t), None);
        }
        for mode in [Mode::Waiting, Mode::Off, Mode::Refresh(1), Mode::Hide(2)] {
            r.set_mode(Mode::Hide(1));
            r.sample(Cursor::Hidden, true, t);
            r.contact(t);
            r.set_mode(mode);
            assert_eq!(r.sample(Cursor::Arrow, true, t), None);
        }
        r.sample(Cursor::Hidden, true, t);
        r.contact(t);
        assert_eq!(r.sample(Cursor::Other, true, t), None);
        assert_eq!(r.sample(Cursor::Arrow, true, t), None);
    }

    #[test]
    fn guard_stands_down_after_a_successful_refresh_or_session_change() {
        for cursor in [Cursor::Hidden, Cursor::Other, Cursor::Suppressed] {
            let t = Instant::now();
            let mut r = Recovery::default();
            r.set_mode(Mode::Hide(1));
            r.sample(Cursor::Hidden, true, t);
            r.contact(t);
            assert_eq!(r.sample(Cursor::Arrow, true, t), Refresh);
            assert_eq!(r.sample(cursor, true, t + Duration::from_millis(60)), None);
            if cursor == Cursor::Suppressed {
                r.set_mode(Mode::Waiting);
            }
            assert_eq!(
                r.sample(Cursor::Arrow, true, t + Duration::from_millis(500)),
                None
            );
        }
    }

    #[test]
    fn menu_commands_cancel_pending_checks_and_require_a_fresh_game_baseline() {
        for name in ["star_map", "v_starmap", "mobiglas", "pc_pit_inventory"] {
            assert!(menu_command(name));
        }
        assert!(!menu_command("v_toggle_all_ports"));
        for mode in [Mode::Hide(7), Mode::Refresh(7)] {
            let t = Instant::now();
            let mut r = Recovery::default();
            r.set_mode(mode);
            r.sample(Cursor::Hidden, false, t);
            r.contact(t);
            assert_eq!(r.sample(Cursor::Arrow, true, t), None);
            r.sample(Cursor::Hidden, true, t);
            r.contact(t);
            assert_eq!(r.sample(Cursor::Arrow, true, t), Refresh);
            r.menu(t);
            r.sample(Cursor::Hidden, true, t);
            r.contact(t);
            assert_eq!(
                r.sample(Cursor::Arrow, true, t + Duration::from_millis(500)),
                None
            );
            let after = t + Duration::from_secs(3);
            r.contact(after);
            assert_eq!(r.sample(Cursor::Arrow, true, after), None);
            r.sample(Cursor::Hidden, true, after);
            r.contact(after);
            assert_eq!(r.sample(Cursor::Arrow, true, after), Refresh);
        }
    }

    #[test]
    fn refresh_is_bounded_and_does_not_retry_on_a_persistent_arrow() {
        let mut r = Recovery::default();
        let t = Instant::now();
        r.set_mode(Mode::Refresh(5));
        r.sample(Cursor::Hidden, true, t);
        r.contact(t);
        assert_eq!(r.sample(Cursor::Suppressed, true, t), None);
        assert_eq!(r.sample(Cursor::Arrow, true, t), Refresh);
        assert_eq!(
            r.sample(Cursor::Arrow, true, t + Duration::from_millis(100)),
            None
        );
        assert_eq!(
            r.sample(Cursor::Arrow, true, t + Duration::from_millis(320)),
            None
        );
        assert!(r.status.contains("still visible"));
        r.sample(Cursor::Hidden, true, t);
        r.contact(t);
        assert_eq!(
            r.sample(Cursor::Arrow, true, t + Duration::from_secs(9)),
            None
        );
        r.sample(Cursor::Hidden, true, t);
        r.contact(t);
        r.cancel();
        assert_eq!(r.sample(Cursor::Arrow, true, t), None);
    }
}
