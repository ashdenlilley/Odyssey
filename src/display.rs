//! Windows display pin. Keep the selected physical output separate from its
//! current desktop coordinates and GDI source number: both can change on hotplug.
use serde::{Deserialize, Serialize};
use std::{fs, io, path::Path};

#[derive(Debug, Deserialize, Serialize, PartialEq)]
struct Pin {
    id: String,
    mouse: bool,
    #[serde(default = "default_refresh")]
    refresh_cursor: bool,
    #[serde(default)]
    hide_arrow: bool,
}
fn default_refresh() -> bool {
    true
}

impl Default for Pin {
    fn default() -> Self {
        Self {
            id: String::new(),
            mouse: true,
            refresh_cursor: true,
            hide_arrow: false,
        }
    }
}

impl Pin {
    fn load(path: &Path) -> io::Result<Self> {
        match fs::read(path) {
            Ok(bytes) => {
                let mut pin: Self = serde_json::from_slice(&bytes)?;
                // Match the ID exported by enumerate() and used to mark
                // the selected button, even for a mixed-case saved path.
                pin.id.make_ascii_uppercase();
                Ok(pin)
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(e),
        }
    }

    fn save(&self, path: &Path) -> io::Result<()> {
        crate::controls::replace_file(path, &serde_json::to_vec(self)?)
    }

    fn selected<'a>(&self, items: &'a [Display]) -> Option<&'a Display> {
        let mut matches = items
            .iter()
            .filter(|m| !self.id.is_empty() && m.id.eq_ignore_ascii_case(&self.id));
        let unique = matches.next()?;
        matches.next().is_none().then_some(unique)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
struct Display {
    id: String,
    label: String,
    width: u32,
    height: u32,
    #[serde(skip)]
    x: i32,
    #[serde(skip)]
    y: i32,
}

impl Display {
    // Return just inside the game window, within any existing system clip.
    // Never move a pointer on another monitor or when the game spans the pin.
    fn return_point(
        &self,
        (x, y): (i32, i32),
        [l, t, r, b]: [i32; 4],
        clip: [i32; 4],
    ) -> Option<(i32, i32)> {
        let right = self.x.saturating_add(self.width as i32);
        let bottom = self.y.saturating_add(self.height as i32);
        if !(self.x..right).contains(&x)
            || !(self.y..bottom).contains(&y)
            || (l < right && r > self.x && t < bottom && b > self.y)
        {
            return None;
        }
        let left = l.saturating_add(1).max(clip[0]);
        let top = t.saturating_add(1).max(clip[1]);
        let right = r.saturating_sub(2).min(clip[2].saturating_sub(1));
        let bottom = b.saturating_sub(2).min(clip[3].saturating_sub(1));
        if left > right || top > bottom {
            return None;
        }
        Some((x.clamp(left, right), y.clamp(top, bottom)))
    }
}

#[cfg(windows)]
pub use windows::Displays;

#[cfg(windows)]
mod windows {
    use super::*;
    use crate::{Command, controls};
    use serde_json::{Value, json};
    use std::{
        cell::OnceCell,
        path::PathBuf,
        time::{Duration, Instant},
    };
    use tao::{
        event_loop::{ControlFlow, EventLoopProxy},
        platform::windows::WindowExtWindows,
        window::Window,
    };
    use windows_sys::Win32::{
        Devices::Display::*,
        Foundation::{ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS, HWND, POINT, RECT},
        Graphics::Gdi::ClientToScreen,
        UI::{
            Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
            WindowsAndMessaging::*,
        },
    };
    const UPDATE_DELAY: Duration = Duration::from_millis(200);
    const RETRY: Duration = Duration::from_secs(4);
    thread_local! {
        static WAKE: OnceCell<EventLoopProxy<Command>> = const { OnceCell::new() };
    }

    unsafe extern "system" fn changed(
        hwnd: HWND,
        msg: u32,
        wp: usize,
        lp: isize,
        id: usize,
        _: usize,
    ) -> isize {
        // Broadcasts arrive during a mode switch. Re-enumerate after the OS
        // has settled, outside the window callback and only on the UI thread.
        if matches!(msg, WM_DISPLAYCHANGE | WM_DEVICECHANGE | WM_POWERBROADCAST) {
            WAKE.with(|slot| {
                if let Some(proxy) = slot.get() {
                    let _ = proxy.send_event(Command::DisplayChanged);
                }
            });
        }
        // SAFETY: Subclassed on Odyssey's UI thread. No pointers into Rust
        // state escape. Forward all events, including teardown, to Tao.
        unsafe {
            if msg == WM_NCDESTROY {
                RemoveWindowSubclass(hwnd, Some(changed), id);
            }
            DefSubclassProc(hwnd, msg, wp, lp)
        }
    }

    fn utf16(buf: &[u16]) -> String {
        String::from_utf16_lossy(&buf[..buf.iter().position(|&c| c == 0).unwrap_or(buf.len())])
    }

    fn paths() -> io::Result<Vec<DISPLAYCONFIG_PATH_INFO>> {
        let flags = QDC_ONLY_ACTIVE_PATHS;
        // A new cable can change the counts between these two calls.
        for _ in 0..3 {
            let (mut n, mut m) = (0, 0);
            // SAFETY: Both output counts are writable u32s.
            let result = unsafe { GetDisplayConfigBufferSizes(flags, &mut n, &mut m) };
            if result != ERROR_SUCCESS {
                return Err(io::Error::from_raw_os_error(result as i32));
            }
            if n == 0 {
                return Ok(vec![]);
            }
            let mut paths = vec![DISPLAYCONFIG_PATH_INFO::default(); n as usize];
            let mut modes = vec![DISPLAYCONFIG_MODE_INFO::default(); m as usize];
            // SAFETY: Arrays match the specified counts; topology must be
            // null for QDC_ONLY_ACTIVE_PATHS.
            let result = unsafe {
                QueryDisplayConfig(
                    flags,
                    &mut n,
                    paths.as_mut_ptr(),
                    &mut m,
                    modes.as_mut_ptr(),
                    std::ptr::null_mut(),
                )
            };
            match result {
                ERROR_INSUFFICIENT_BUFFER => continue,
                ERROR_SUCCESS => {
                    paths.truncate(n as usize);
                    return Ok(paths);
                }
                code => return Err(io::Error::from_raw_os_error(code as i32)),
            }
        }
        Err(io::Error::other("Display layout is changing"))
    }

    fn enumerate(window: &Window) -> io::Result<Vec<Display>> {
        let monitors: Vec<_> = window
            .available_monitors()
            .filter_map(|m| Some((m.name()?, m)))
            .collect();
        let paths = paths()?;
        let mut items = vec![];
        for path in &paths {
            let s = path.sourceInfo;
            let t = path.targetInfo;
            // A mirrored source cannot be pinned to one physical display.
            if paths
                .iter()
                .filter(|p| {
                    p.sourceInfo.id == s.id
                        && p.sourceInfo.adapterId.HighPart == s.adapterId.HighPart
                        && p.sourceInfo.adapterId.LowPart == s.adapterId.LowPart
                })
                .count()
                != 1
            {
                continue;
            }
            let mut source = DISPLAYCONFIG_SOURCE_DEVICE_NAME {
                header: DISPLAYCONFIG_DEVICE_INFO_HEADER {
                    r#type: DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME,
                    size: size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32,
                    adapterId: s.adapterId,
                    id: s.id,
                },
                ..Default::default()
            };
            let mut target = DISPLAYCONFIG_TARGET_DEVICE_NAME {
                header: DISPLAYCONFIG_DEVICE_INFO_HEADER {
                    r#type: DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME,
                    size: size_of::<DISPLAYCONFIG_TARGET_DEVICE_NAME>() as u32,
                    adapterId: t.adapterId,
                    id: t.id,
                },
                ..Default::default()
            };
            // SAFETY: Both C-layout buffers begin with the header and
            // include exactly the requested amount of writable storage.
            if unsafe {
                DisplayConfigGetDeviceInfo(&raw mut source.header) != 0
                    || DisplayConfigGetDeviceInfo(&raw mut target.header) != 0
            } {
                continue;
            }
            let source_name = utf16(&source.viewGdiDeviceName);
            let Some((_, monitor)) = monitors
                .iter()
                .find(|(name, _)| name.eq_ignore_ascii_case(&source_name))
            else {
                continue;
            };
            let id = utf16(&target.monitorDevicePath).to_ascii_uppercase();
            let label = utf16(&target.monitorFriendlyDeviceName);
            let size = monitor.size();
            let pos = monitor.position();
            if id.is_empty() || size.width == 0 || size.height == 0 {
                continue;
            }
            let index = source_name.trim_start_matches(r"\\.\DISPLAY");
            items.push(Display {
                id,
                label: format!(
                    "{index} · {}",
                    if label.is_empty() {
                        "Display"
                    } else {
                        label.as_str()
                    }
                ),
                width: size.width,
                height: size.height,
                x: pos.x,
                y: pos.y,
            });
        }
        items.sort_by_key(|m| (m.x, m.y));
        Ok(items)
    }

    pub struct Displays {
        path: PathBuf,
        pin: Pin,
        items: Vec<Display>,
        bypassed: bool,
        parked: bool,
        deadline: Option<Instant>,
        watching: bool,
        load_error: Option<String>,
        error: Option<String>,
    }

    impl Displays {
        pub fn load(dir: &Path, windowed: bool) -> Self {
            let path = dir.join("display.json");
            let (pin, error) = match Pin::load(&path) {
                Ok(pin) => (pin, None),
                Err(e) => (
                    Pin::default(),
                    Some(format!("Cannot load display.json: {e}")),
                ),
            };
            Self {
                path,
                bypassed: windowed && !pin.id.is_empty(),
                pin,
                items: vec![],
                parked: false,
                deadline: None,
                watching: false,
                load_error: error,
                error: None,
            }
        }
        pub fn locked(&self) -> bool {
            !self.bypassed && !self.pin.id.is_empty()
        }

        pub fn attach(&mut self, window: &Window, proxy: EventLoopProxy<Command>) {
            WAKE.with(|slot| {
                let _ = slot.set(proxy);
            });
            // SAFETY: Called on the owning thread of Odyssey's top-level window.
            self.watching =
                unsafe { SetWindowSubclass(window.hwnd() as HWND, Some(changed), 2, 0) != 0 };
            self.refresh(window);
        }

        pub fn state(&self) -> Value {
            json!({
                "items": self.items, "pinned": self.pin.id, "mouse": self.pin.mouse,"cursor":self.pin.refresh_cursor, "hideArrow": self.pin.hide_arrow,
                "parked": self.parked, "bypassed": self.bypassed, "supported": true,
                "error": self.error.as_ref().or(self.load_error.as_ref()),
            })
        }

        pub fn schedule(&mut self) {
            self.deadline = Some(Instant::now() + UPDATE_DELAY);
        }

        pub fn moved(&mut self, window: &Window) {
            if self.locked()
                && !window.is_minimized()
                && self
                    .pin
                    .selected(&self.items)
                    .is_some_and(|d| !d.fits(window))
            {
                self.schedule();
            }
        }

        pub fn wait(&mut self, window: &Window, flow: &mut ControlFlow) -> bool {
            let due = self.deadline.is_some_and(|d| d <= Instant::now());
            if due {
                self.refresh(window);
            }
            if let Some(deadline) = self.deadline {
                *flow = ControlFlow::WaitUntil(deadline);
            }
            due
        }

        pub fn cursor_recovery(&self) -> bool {
            self.pin.refresh_cursor && !self.parked && !self.bypassed
        }
        pub fn hide_arrow(&self) -> bool {
            self.pin.hide_arrow
        }
        pub fn set_pointer(
            &mut self,
            mouse: Option<bool>,
            cursor: Option<bool>,
            hide_arrow: Option<bool>,
        ) -> Result<(), String> {
            if self.load_error.is_some() {
                return Err("Select a display before replacing unreadable display settings".into());
            }
            let next = Pin {
                id: self.pin.id.clone(),
                mouse: mouse.unwrap_or(self.pin.mouse),
                refresh_cursor: cursor.unwrap_or(self.pin.refresh_cursor),
                hide_arrow: hide_arrow.unwrap_or(self.pin.hide_arrow),
            };
            next.save(&self.path)
                .map_err(|e| format!("Cannot save display.json: {e}"))?;
            self.pin = next;
            Ok(())
        }

        // Invoked only by trusted mouse movements in the WebView. No cursor
        // clipping, input hooks or background poll. Touch pointers never call
        // this and a stale renderer cannot choose a destination.
        pub fn guard_mouse(&self, window: &Window) -> bool {
            if !self.locked() || !self.pin.mouse || self.parked || window.is_minimized() {
                return false;
            }
            let Some(target) = self.pin.selected(&self.items) else {
                return false;
            };
            if !target.fits(window) {
                return false;
            }
            // SAFETY: All coordinates come from the current desktop, with
            // initialized output buffers. The foreground HWND is checked
            // again immediately before the single cursor move.
            unsafe {
                let game = GetForegroundWindow();
                if !controls::is_game(game) || IsIconic(game) != 0 {
                    return false;
                }
                let mut origin = POINT::default();
                let mut client = RECT::default();
                let mut clip = RECT::default();
                let mut cursor = POINT::default();
                if ClientToScreen(game, &mut origin) == 0
                    || GetClientRect(game, &mut client) == 0
                    || GetClipCursor(&mut clip) == 0
                    || GetCursorPos(&mut cursor) == 0
                    || GetAncestor(WindowFromPoint(cursor), GA_ROOTOWNER) != window.hwnd() as HWND
                {
                    return false;
                }
                let bounds = [
                    origin.x,
                    origin.y,
                    origin.x.saturating_add(client.right),
                    origin.y.saturating_add(client.bottom),
                ];
                if let Some((x, y)) = target.return_point(
                    (cursor.x, cursor.y),
                    bounds,
                    [clip.left, clip.top, clip.right, clip.bottom],
                ) && GetForegroundWindow() == game
                {
                    return SetCursorPos(x, y) != 0;
                }
            }
            false
        }

        pub fn choose(&mut self, window: &Window, id: String) -> Result<(), String> {
            let next = Pin {
                id: id.to_ascii_uppercase(),
                mouse: self.pin.mouse,
                refresh_cursor: self.pin.refresh_cursor,
                hide_arrow: self.pin.hide_arrow,
            };
            if !next.id.is_empty() {
                self.items = enumerate(window).map_err(|e| format!("Cannot list displays: {e}"))?;
                if next.selected(&self.items).is_none() {
                    return Err("Select an active extended display".into());
                }
            }
            next.save(&self.path)
                .map_err(|e| format!("Cannot save display.json: {e}"))?;
            if next.id.is_empty() && self.locked() {
                release(window);
            }
            self.pin = next;
            self.bypassed = false;
            self.parked = false;
            self.load_error = None;
            self.refresh(window);
            Ok(())
        }

        pub fn refresh(&mut self, window: &Window) {
            self.deadline = None;
            match enumerate(window) {
                Ok(items) => {
                    self.items = items;
                    self.error = None;
                }
                Err(err) => {
                    self.error = Some(format!("Display discovery failed: {err}"));
                    self.items.clear();
                }
            }
            if !self.locked() {
                return;
            }
            let target = self.pin.selected(&self.items);
            if let Some(display) = target {
                if let Err(e) = display.place(window, self.parked) {
                    self.error = Some(format!("Display positioning failed: {e}"));
                    self.deadline = Some(Instant::now() + RETRY);
                    return;
                }
            } else if !self.parked || !window.is_minimized() {
                park(window);
            }
            self.parked = target.is_none();
            if self.parked || !self.watching {
                self.deadline = Some(Instant::now() + RETRY);
            }
        }
    }

    impl Display {
        fn fits(&self, window: &Window) -> bool {
            let size = window.outer_size();
            window
                .outer_position()
                .is_ok_and(|p| p.x == self.x && p.y == self.y)
                && size.width == self.width
                && size.height == self.height
        }

        fn place(&self, window: &Window, parked: bool) -> io::Result<()> {
            let hwnd = window.hwnd() as HWND;
            if window.fullscreen().is_none() && window.is_decorated() {
                window.set_decorations(false);
                window.set_resizable(false);
            }
            // Respect deliberate minimization. Only auto-restore if we parked it.
            if window.is_minimized() && !parked {
                return Ok(());
            }
            // SAFETY: The caller owns this HWND. SWP_NOACTIVATE preserves
            // the game's focus on placement, resize and hotplug.
            unsafe {
                if parked {
                    ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                }
                if SetWindowPos(
                    hwnd,
                    HWND_TOPMOST,
                    self.x,
                    self.y,
                    self.width as i32,
                    self.height as i32,
                    SWP_SHOWWINDOW | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
                ) == 0
                {
                    return Err(io::Error::last_os_error());
                }
            }
            Ok(())
        }
    }

    fn park(window: &Window) {
        // Keep a taskbar entry so a missing monitor never strands a hidden
        // instance. Close it there, then use --windowed to clear the pin.
        // SAFETY: Only Odyssey's own HWND is minimized.
        unsafe {
            let hwnd = window.hwnd() as HWND;
            SetWindowPos(
                hwnd,
                HWND_NOTOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
            ShowWindow(hwnd, SW_SHOWMINNOACTIVE);
        }
    }

    fn release(window: &Window) {
        // SAFETY: Only Odyssey's own z-order is changed.
        unsafe {
            SetWindowPos(
                window.hwnd() as HWND,
                HWND_NOTOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
        if window.fullscreen().is_none() {
            window.set_decorations(true);
            window.set_resizable(true);
            window.set_visible(true);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn display(id: &str, x: i32) -> Display {
        Display {
            id: id.into(),
            label: "XENEON EDGE".into(),
            width: 2560,
            height: 720,
            x,
            y: 0,
        }
    }

    #[test]
    fn pins_a_device_even_when_an_identical_model_takes_its_old_position() {
        let pin = Pin {
            id: "edge-a".into(),
            ..Pin::default()
        };
        let mut items = vec![display("EDGE-B", 0), display("EDGE-A", -2560)];
        assert_eq!(pin.selected(&items).unwrap().x, -2560);
        items[1].width = 1920;
        assert_eq!(pin.selected(&items).unwrap().width, 1920);
        items.pop();
        assert!(pin.selected(&items).is_none());
        items.extend([display("EDGE-A", 0), display("EDGE-A", 2560)]);
        assert!(pin.selected(&items).is_none());
    }

    #[test]
    fn guard_respects_the_game_client_existing_clip_and_negative_coordinates() {
        let edge = display("EDGE", -2560);
        let game = [0, 0, 1920, 1080];
        let clip = [-2560, 0, 1920, 1080];
        assert_eq!(edge.return_point((-2, 40), game, clip), Some((1, 40)));
        assert_eq!(
            edge.return_point((-2, 40), game, [5, 20, 100, 30]),
            Some((5, 29))
        );
        assert_eq!(edge.return_point((0, 40), game, clip), None);
        assert_eq!(edge.return_point((-20, 720), game, clip), None);
        assert_eq!(
            edge.return_point((-2, 40), [-1280, 0, 1920, 1080], clip),
            None
        );
        assert_eq!(edge.return_point((-2, 40), game, [-1280, 0, 0, 1080]), None);
    }

    #[test]
    fn new_profiles_are_unpinned_and_a_cleared_pin_stays_cleared() {
        let path =
            std::env::temp_dir().join(format!("odyssey-display-{}.json", std::process::id()));
        assert_eq!(Pin::load(&path).unwrap(), Pin::default());
        let pin = Pin {
            id: r"\\?\DISPLAY#EDGE#1".into(),
            mouse: false,
            refresh_cursor: false,
            hide_arrow: true,
        };
        fs::write(&path, br#"{"id":"edge-a","mouse":false}"#).unwrap();
        let legacy = Pin::load(&path).unwrap();
        assert!(legacy.refresh_cursor && !legacy.mouse && !legacy.hide_arrow);
        let previous: Pin =
            serde_json::from_str(r#"{"id":"edge-a","mouse":true,"refresh_cursor":true}"#).unwrap();
        assert!(!previous.hide_arrow && !Pin::default().hide_arrow);
        pin.save(&path).unwrap();
        assert_eq!(Pin::load(&path).unwrap(), pin);
        Pin {
            id: pin.id.to_ascii_lowercase(),
            mouse: false,
            refresh_cursor: false,
            hide_arrow: true,
        }
        .save(&path)
        .unwrap();
        assert_eq!(Pin::load(&path).unwrap(), pin);
        Pin::default().save(&path).unwrap();
        assert_eq!(Pin::load(&path).unwrap(), Pin::default());
        fs::remove_file(path).unwrap();
    }
}
