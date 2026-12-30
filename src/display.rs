//! Windows display pin. Keep the selected physical output separate from its
//! current desktop coordinates and GDI source number: both can change on hotplug.
use serde::{Deserialize, Serialize};
use std::{fs, io, path::Path};

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
struct Pin {
    id: String,
    #[serde(default)]
    edge_bus: Option<String>,
}

impl Pin {
    // Direct coordinates belong to the tested panel only. Never silently
    // transfer its input source to a different display or an unpinned window.
    fn retarget(&self, id: &str) -> Self {
        Self {
            id: id.to_ascii_uppercase(),
            edge_bus: if !id.is_empty() && id.eq_ignore_ascii_case(&self.id) {
                self.edge_bus.clone()
            } else {
                None
            },
        }
    }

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
        Foundation::{ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS, HWND},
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
                "items": self.items, "pinned": self.pin.id,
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

        pub fn selected_id(&self) -> &str {
            &self.pin.id
        }

        pub fn edge_bus(&self) -> Option<&str> {
            self.pin.edge_bus.as_deref().filter(|_| self.locked())
        }

        pub fn target(&self, window: &Window) -> Option<usize> {
            if !self.touch_ready(window) {
                return None;
            }
            let owner = window.hwnd() as HWND;
            // SAFETY: These checks inspect opaque window handles without activating them.
            unsafe {
                let focus = GetForegroundWindow();
                (IsWindowVisible(owner) != 0
                    && !focus.is_null()
                    && (focus == owner || IsChild(owner, focus) != 0 || controls::is_game(focus)))
                .then_some(focus as usize)
            }
        }

        pub fn touch_ready(&self, window: &Window) -> bool {
            self.locked()
                && !self.parked
                && !window.is_minimized()
                && self
                    .pin
                    .selected(&self.items)
                    .is_some_and(|d| d.fits(window))
        }

        pub fn set_edge(&mut self, bus: Option<String>) -> Result<(), String> {
            let next = Pin {
                id: self.pin.id.clone(),
                edge_bus: bus,
            };
            if self.load_error.is_some() {
                return Err("Select a display before replacing unreadable display settings".into());
            }
            if self.pin == next {
                return Ok(());
            }
            next.save(&self.path)
                .map_err(|e| format!("Cannot save display.json: {e}"))?;
            self.pin = next;
            Ok(())
        }

        pub fn choose(&mut self, window: &Window, id: String) -> Result<(), String> {
            let next = self.pin.retarget(&id);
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
    fn edge_direct_requires_the_original_pin() {
        let pin = Pin {
            id: "EDGE-A".into(),
            edge_bus: Some("3-1".into()),
        };
        assert_eq!(pin.retarget("edge-a"), pin);
        assert!(pin.retarget("EDGE-B").edge_bus.is_none());
        assert!(pin.retarget("").retarget("EDGE-A").edge_bus.is_none());
    }

    #[test]
    fn new_profiles_are_unpinned_and_a_cleared_pin_stays_cleared() {
        let path =
            std::env::temp_dir().join(format!("odyssey-display-{}.json", std::process::id()));
        assert_eq!(Pin::load(&path).unwrap(), Pin::default());
        let pin = Pin {
            id: r"\\?\DISPLAY#EDGE#1".into(),
            edge_bus: Some("2-4".into()),
        };
        fs::write(&path, br#"{"id":"edge-a","mouse":false}"#).unwrap();
        let legacy = Pin::load(&path).unwrap();
        assert_eq!(legacy.edge_bus, None);
        let previous: Pin =
            serde_json::from_str(r#"{"id":"edge-a","updd":true,"refresh_cursor":true}"#).unwrap();
        assert!(previous.edge_bus.is_none());
        pin.save(&path).unwrap();
        assert_eq!(Pin::load(&path).unwrap(), pin);
        Pin {
            id: pin.id.to_ascii_lowercase(),
            edge_bus: Some("2-4".into()),
        }
        .save(&path)
        .unwrap();
        assert_eq!(Pin::load(&path).unwrap(), pin);
        Pin::default().save(&path).unwrap();
        assert_eq!(Pin::load(&path).unwrap(), Pin::default());
        fs::remove_file(path).unwrap();
    }
}
