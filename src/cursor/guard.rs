//! The visibility API affects the desktop. Only a short, renewable permission
//! from the UI keeps it active. The child owns the hide and the matching show,
//! so losing Odyssey's window, UI thread or process cannot strand a lease.
use std::{
    io::{self, Read, Write},
    sync::mpsc::{self, Receiver, RecvTimeoutError},
    time::Duration,
};

#[cfg(windows)]
mod native;
#[cfg(windows)]
pub use native::{Guard, guard_main};

use super::Cursor;

// A second finger can put the suppressed pointer over the Edge. Only carry
// suppression through an existing lease, never use it as a trigger. The
// caller already checked the focused HWND, keys and magnification state.
fn eligible(sample: Option<(Cursor, bool)>, active: bool) -> bool {
    match sample {
        Some((Cursor::Arrow, true)) => true,
        Some((Cursor::Hidden, true) | (Cursor::Suppressed, _)) => active,
        _ => false,
    }
}

const LEASE_MS: u64 = 600;
const CHECK: Duration = Duration::from_millis(20);

trait Pointer {
    fn allowed(&self, active: bool) -> bool;
    fn visible(&mut self, show: bool) -> bool;
}

// Use fixed-size, timestamped records in both directions. A delayed helper
// or a backlog after a system suspend must not act on old input.
fn records(mut source: impl Read + Send + 'static) -> io::Result<Receiver<u64>> {
    let (tx, rx) = mpsc::sync_channel(8);
    std::thread::Builder::new().spawn(move || {
        let mut buf = [0; 8];
        while source.read_exact(&mut buf).is_ok() {
            if tx.send(u64::from_le_bytes(buf)).is_err() {
                break;
            }
        }
    })?;
    Ok(rx)
}

fn valid(now: u64, stamp: u64) -> bool {
    now.checked_sub(stamp).is_some_and(|age| age < LEASE_MS)
}

#[derive(Debug, PartialEq, Clone, Copy)]
#[repr(u8)]
enum End {
    Released = 0,
    Ineligible = 2,
    HideFailed = 3,
    ShowFailed = 4,
    Expired = 5,
}

fn supervise(
    pointer: &mut impl Pointer,
    requests: &Receiver<u64>,
    mut replies: impl Write,
    clock: impl Fn() -> u64,
) -> End {
    let Ok(mut last) = requests.recv_timeout(Duration::from_millis(LEASE_MS)) else {
        return End::Ineligible;
    };
    if !valid(clock(), last) || !pointer.allowed(false) {
        return End::Ineligible;
    }
    if !pointer.visible(false) {
        return End::HideFailed;
    }
    let mut pending = true;
    let end = loop {
        if pending && (replies.write_all(&last.to_le_bytes()).is_err() || replies.flush().is_err())
        {
            break End::Released;
        }
        pending = false;
        match requests.recv_timeout(CHECK) {
            Ok(stamp) => {
                if stamp < last || !valid(clock(), last) {
                    break End::Expired;
                }
                last = stamp;
                pending = true;
            }
            Err(RecvTimeoutError::Disconnected) => break End::Released,
            Err(RecvTimeoutError::Timeout) => {}
        }
        if !valid(clock(), last) {
            break End::Expired;
        }
        if !pointer.allowed(true) {
            break End::Released;
        }
    };
    if pointer.visible(true) {
        end
    } else {
        End::ShowFailed
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[derive(Default)]
    struct Fake {
        changes: Vec<bool>,
        blocked: bool,
        lost_focus: bool,
        failure: Option<bool>,
    }

    impl Pointer for Fake {
        fn allowed(&self, active: bool) -> bool {
            !(self.blocked || active && self.lost_focus)
        }
        fn visible(&mut self, show: bool) -> bool {
            self.changes.push(show);
            self.failure != Some(show)
        }
    }

    #[test]
    fn second_edge_touch_is_safe_but_visible_desktop_and_custom_pointers_release() {
        for active in [true, false] {
            assert_eq!(eligible(Some((Cursor::Suppressed, false)), active), active);
            assert_eq!(eligible(Some((Cursor::Hidden, true)), active), active);
            assert!(eligible(Some((Cursor::Arrow, true)), active));
            assert!(!eligible(Some((Cursor::Arrow, false)), active));
            assert!(!eligible(Some((Cursor::Other, true)), active));
            assert!(!eligible(None, active));
        }
    }

    #[test]
    fn helper_process_acknowledges_then_restores_on_pipe_close() {
        // Real child process and binary pipes, fake pointer on every OS.
        // Keep the test harness's stdout separate from the reply stream.
        use std::process::{Command, Stdio};
        const CHILD: &str = "ODYSSEY_TEST_FAKE_CURSOR";
        if std::env::var_os(CHILD).is_some() {
            let mut pointer = Fake::default();
            let rx = records(io::stdin()).unwrap();
            assert_eq!(
                supervise(&mut pointer, &rx, io::stderr(), || 2),
                End::Released
            );
            assert_eq!(pointer.changes, [false, true]);
            return;
        }
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                concat!(
                    module_path!(),
                    "::helper_process_acknowledges_then_restores_on_pipe_close"
                )
                .split_once("::")
                .unwrap()
                .1,
                "--nocapture",
            ])
            .env(CHILD, "1")
            .stdin(Stdio::piped())
            .stderr(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        let replies = records(child.stderr.take().unwrap()).unwrap();
        for time in [1u64, 2] {
            child
                .stdin
                .as_mut()
                .unwrap()
                .write_all(&time.to_le_bytes())
                .unwrap();
            assert_eq!(replies.recv_timeout(Duration::from_secs(5)).unwrap(), time);
        }
        child.stdin.take();
        assert!(child.wait().unwrap().success());
    }

    #[test]
    fn a_closed_or_truncated_pipe_releases_after_a_single_hide() {
        let mut bytes = [10_u64, 20, 30]
            .into_iter()
            .flat_map(u64::to_le_bytes)
            .collect::<Vec<_>>();
        let expected = bytes.clone();
        bytes.push(0);
        let mut replies = vec![];
        let rx = records(io::Cursor::new(bytes)).unwrap();
        let mut pointer = Fake::default();
        assert_eq!(
            supervise(&mut pointer, &rx, &mut replies, || 30),
            End::Released
        );
        assert_eq!(pointer.changes, [false, true]);
        assert_eq!(replies, expected);
    }

    #[test]
    fn missing_or_expired_permissions_never_hide() {
        for stamp in [None, Some(0), Some(LEASE_MS + 1)] {
            let mut pointer = Fake::default();
            let (tx, rx) = mpsc::channel();
            if let Some(t) = stamp {
                tx.send(t).unwrap()
            }
            drop(tx);
            assert_eq!(
                supervise(&mut pointer, &rx, io::sink(), || LEASE_MS),
                End::Ineligible
            );
            assert!(pointer.changes.is_empty());
        }
    }

    #[test]
    fn a_frozen_ui_and_focus_loss_both_restore_without_another_message() {
        for lost_focus in [false, true] {
            let mut pointer = Fake {
                lost_focus,
                ..Default::default()
            };
            let (tx, rx) = mpsc::channel();
            tx.send(0).unwrap();
            let millis = Cell::new(0);
            let end = supervise(&mut pointer, &rx, io::sink(), || {
                let t = millis.get();
                if !lost_focus {
                    millis.set(LEASE_MS);
                }
                t
            });
            assert_eq!(
                end,
                if lost_focus {
                    End::Released
                } else {
                    End::Expired
                }
            );
            assert_eq!(pointer.changes, [false, true]);
        }
    }

    #[test]
    fn failed_hide_and_guard_rejection_do_not_change_other_pointer_state() {
        for (blocked, failure, result, changes) in [
            (true, None, End::Ineligible, vec![]),
            (false, Some(false), End::HideFailed, vec![false]),
            (false, Some(true), End::ShowFailed, vec![false, true]),
        ] {
            let mut pointer = Fake {
                blocked,
                failure,
                ..Default::default()
            };
            let (tx, rx) = mpsc::channel();
            tx.send(1).unwrap();
            drop(tx);
            assert_eq!(supervise(&mut pointer, &rx, io::sink(), || 1), result);
            assert_eq!(pointer.changes, changes);
        }
    }
}
