use super::{End, Pointer, records, supervise, valid};
use crate::{
    controls,
    cursor::win::{reading, release_key},
};
use std::{
    io::{self, Write},
    process::{Child, Command, ExitCode, Stdio},
    ptr::null,
    sync::mpsc::Receiver,
};
use windows_sys::{
    Win32::{
        Foundation::{CloseHandle, ERROR_ALREADY_EXISTS, GetLastError, HANDLE, HWND},
        System::{SystemInformation::GetTickCount64, Threading::CreateMutexW},
        UI::{Magnification::*, WindowsAndMessaging::GetForegroundWindow},
    },
    core::w,
};

fn ticks() -> u64 {
    // SAFETY: Monotonic uptime shared by both processes. No parameters.
    unsafe { GetTickCount64() }
}

struct Visibility {
    game: HWND,
    hidden: bool,
}

impl Visibility {
    fn open(game: HWND) -> Option<Self> {
        // SAFETY: One initialization per instance, balanced on this thread.
        if unsafe { MagInitialize() } == 0 {
            return None;
        }
        Some(Self {
            game,
            hidden: false,
        })
    }
}

impl Pointer for Visibility {
    fn allowed(&self, active: bool) -> bool {
        if release_key() {
            return false;
        }
        let mut scale = 0.0;
        let (mut x, mut y) = (0, 0);
        // SAFETY: Outputs are stack-backed. Do not contend with an active
        // full-screen magnifier. No transform or input settings are written.
        if unsafe { MagGetFullscreenTransform(&mut scale, &mut x, &mut y) } == 0
            || scale != 1.0
            || x != 0
            || y != 0
        {
            return false;
        }
        super::eligible(reading(self.game), active)
    }

    fn visible(&mut self, show: bool) -> bool {
        // SAFETY: Called on the initializing thread. The only false call is
        // in supervise after the live lease and foreground checks.
        if unsafe { MagShowSystemCursor(show.into()) } == 0 {
            return false;
        }
        self.hidden = !show;
        true
    }
}

impl Drop for Visibility {
    fn drop(&mut self) {
        if self.hidden {
            self.visible(true);
        }
        // SAFETY: Paired with a successful MagInitialize on this thread.
        unsafe {
            MagUninitialize();
        }
    }
}

struct Exclusive(HANDLE);
impl Drop for Exclusive {
    fn drop(&mut self) {
        // SAFETY: Owns a successful CreateMutexW result.
        unsafe {
            CloseHandle(self.0);
        }
    }
}

fn run(game: HWND) -> End {
    // SAFETY: No initial ownership. Holding the handle keeps the named
    // object alive. A second helper in this desktop session must stand down.
    let _owner = unsafe {
        let handle = CreateMutexW(null(), 0, w!("Local\\Odyssey.CursorVisibility.v1"));
        if handle.is_null() {
            return End::Ineligible;
        }
        let owner = Exclusive(handle);
        if GetLastError() == ERROR_ALREADY_EXISTS {
            return End::Ineligible;
        }
        owner
    };
    if unsafe { GetForegroundWindow() } != game || !controls::is_game(game) {
        return End::Ineligible;
    }
    let Ok(requests) = records(io::stdin()) else {
        return End::Ineligible;
    };
    let Some(mut pointer) = Visibility::open(game) else {
        return End::HideFailed;
    };
    supervise(&mut pointer, &requests, io::stdout(), ticks)
}

pub fn guard_main() -> ExitCode {
    let Some(hwnd) = std::env::args()
        .nth(2)
        .and_then(|a| a.parse::<usize>().ok())
    else {
        return ExitCode::FAILURE;
    };
    ExitCode::from(run(hwnd as HWND) as u8)
}

pub struct Guard {
    child: Child,
    replies: Receiver<u64>,
    started: u64,
    last: Option<u64>,
}

impl Guard {
    pub fn start(game: HWND) -> io::Result<Self> {
        let mut child = Command::new(std::env::current_exe()?)
            .arg("--cursor-guard")
            .arg((game as usize).to_string())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let replies = records(
            child
                .stdout
                .take()
                .ok_or_else(|| io::Error::other("No guard pipe"))?,
        )?;
        let started = ticks();
        child
            .stdin
            .as_mut()
            .ok_or_else(|| io::Error::other("No lease pipe"))?
            .write_all(&started.to_le_bytes())?;
        Ok(Self {
            child,
            replies,
            started,
            last: None,
        })
    }

    pub fn show() -> bool {
        Visibility::open(std::ptr::null_mut()).is_some_and(|mut api| api.visible(true))
    }

    pub fn stop(mut self) -> &'static str {
        // Revoke first, then restore from the UI process as well when the
        // child acknowledged the hide. Do not wait on a wedged helper.
        self.child.stdin.take();
        if self.last.is_some() || self.replies.try_recv().is_ok() {
            if !Self::show() {
                return "Restore failed · Tap Show pointer";
            }
        } else {
            // A late-starting helper may still be processing its first lease.
            let _ = std::thread::Builder::new().spawn(move || {
                let started = std::time::Instant::now();
                loop {
                    match self.child.try_wait() {
                        Ok(Some(status)) if matches!(status.code(), Some(0 | 2 | 3 | 5)) => return,
                        Ok(None) if started.elapsed().as_millis() < super::LEASE_MS.into() => {
                            std::thread::sleep(super::CHECK);
                        }
                        _ => {
                            Self::show();
                            return;
                        }
                    }
                }
            });
        }
        "Guard released · Gameplay or focus changed"
    }

    fn rescue() -> &'static str {
        if Self::show() {
            "Guard interrupted · Pointer released"
        } else {
            "Restore failed · Tap Show pointer"
        }
    }

    pub fn pulse(&mut self) -> Result<&'static str, &'static str> {
        let now = ticks();
        for stamp in self.replies.try_iter() {
            self.last = Some(stamp);
        }
        match self.child.try_wait() {
            Ok(Some(status)) => {
                return Err(match status.code() {
                    Some(code) if code == End::Released as i32 => {
                        "Guard released · Focus, menu or cursor changed"
                    }
                    Some(code) if code == End::Ineligible as i32 => {
                        "Guard skipped · Check focus, cursor or zoom"
                    }
                    Some(code) if code == End::HideFailed as i32 => {
                        "Windows could not hide the pointer"
                    }
                    Some(code) if code == End::Expired as i32 => {
                        "Guard timed out · Pointer released"
                    }
                    _ => Self::rescue(),
                });
            }
            Err(_) => return Err(Self::rescue()),
            Ok(None) => {}
        }
        // At most five outstanding 8-byte messages. Don't fill the pipe or
        // block the touch loop if the child stops responding.
        if !valid(now, self.last.unwrap_or(self.started)) {
            self.child.stdin.take();
            return Err(Self::rescue());
        }
        if let Some(pipe) = &mut self.child.stdin
            && pipe.write_all(&now.to_le_bytes()).is_err()
        {
            self.child.stdin.take();
        }
        Ok(if self.last.is_some() {
            "Windows accepted hide · Guard active"
        } else {
            "Windows arrow detected · Starting guard"
        })
    }
}
