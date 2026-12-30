//! Windows keyboard bindings for individual player-initiated taps and
//! fixed-duration power allocation holds.
//! The shortcut map is validated before use, including edits made in Settings.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::BTreeMap, fs, io::Write, path::Path, sync::mpsc, thread::JoinHandle};

type Chords = BTreeMap<String, String>;

// QCK ships one binding table for both the web preview and native builds.
// Retain the configurable 0.1 actions that are outside QCK.
fn defaults() -> Chords {
    serde_json::from_str(include_str!("../web/keys.json")).expect("bundled QCK table")
}

const EXTRA: &str = "
    power coupled speed_limiter precision gimbal gyro scan quantum
    operator_mode target_next target_previous target_clear
    weapon_group_next weapon_group_previous
    shield_front shield_aft shield_left shield_right shield_top shield_bottom shield_reset
    coolers_up coolers_down life_support_up life_support_down radar_up radar_down
    quantum_up quantum_down tractors_up tractors_down";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PowerKey {
    Tap,
    Hold,
}

impl PowerKey {
    // The renderer can request a named action, never a hold duration or
    // a series of key presses. Durations are determined here even if the
    // user assigns a different chord to the long press.
    pub fn for_action(name: &str) -> Option<Self> {
        match name.split_once('_')? {
            ("weapons" | "engines" | "shields", "up" | "down") | ("power", "reset") => {
                Some(Self::Tap)
            }
            ("weapons" | "engines" | "shields", "min" | "max") => Some(Self::Hold),
            _ => None,
        }
    }
}

// The worker exists only for the life of a single 600 ms press. Aborting
// wakes it immediately. On shutdown join it before Tao terminates the process.
pub struct PowerHold {
    cancel: mpsc::Sender<()>,
    worker: Option<JoinHandle<()>>,
}

impl PowerHold {
    pub fn cancel(&self) {
        let _ = self.cancel.send(());
    }
}

impl Drop for PowerHold {
    fn drop(&mut self) {
        self.cancel();
        if let Some(thread) = self.worker.take() {
            let _ = thread.join();
        }
    }
}

#[cfg(any(windows, test))]
fn wait_for_release(
    cancel: &mpsc::Receiver<()>,
    live: impl Fn() -> bool,
    duration: std::time::Duration,
) -> Result<(), String> {
    use std::time::{Duration, Instant};
    let deadline = Instant::now() + duration;
    loop {
        if !live() {
            return Err("Power hold interrupted. Check the game and sync pips.".into());
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        match cancel.recv_timeout(remaining.min(Duration::from_millis(15))) {
            Err(mpsc::RecvTimeoutError::Timeout) if remaining.is_zero() => return Ok(()),
            Err(mpsc::RecvTimeoutError::Timeout) => (),
            _ => return Err("Power hold cancelled. Sync pips with the game.".into()),
        }
    }
}

// A one-way shortcut cannot safely stand in for a toggle. Keep these only
// for older Odyssey versions sharing the same controls.json.
const RETIRED: [&str; 6] = [
    "open_doors",
    "close_doors",
    "lock_doors",
    "unlock_doors",
    "open_ports",
    "close_ports",
];

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct Config {
    enabled: bool,
    bindings: Chords,
    // Accept older profiles without carrying this option into new settings.
    #[serde(rename = "restore_focus", skip_serializing)]
    _legacy: serde::de::IgnoredAny,
}

impl Config {
    fn fresh() -> Self {
        let mut bindings = defaults();
        for name in EXTRA.split_whitespace() {
            bindings.entry(name.to_owned()).or_default();
        }
        Self {
            enabled: true,
            bindings,
            ..Self::default()
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Changes {
    enabled: Option<bool>,
    #[serde(default)]
    bindings: Chords,
}

#[derive(Default)]
pub struct Controls {
    config: Config,
    bindings: BTreeMap<String, Vec<u16>>,
    retired: Chords,
    // Preserve a file modified outside Odyssey instead of replacing it on save.
    source: Option<String>,
}

impl Controls {
    pub fn load(path: &Path) -> Result<Self, String> {
        let source = match fs::read_to_string(path) {
            Ok(data) => data,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let data =
                    serde_json::to_string_pretty(&Config::fresh()).map_err(|e| e.to_string())?;
                // Never overwrite a profile created concurrently on first launch.
                fs::File::create_new(path)
                    .and_then(|mut file| file.write_all(data.as_bytes()))
                    .map_err(|e| format!("{}: {e}", path.display()))?;
                data
            }
            Err(e) => return Err(format!("{}: {e}", path.display())),
        };
        Self::parse(&source).map_err(|e| format!("{}: {e}", path.display()))
    }

    fn parse(source: &str) -> Result<Self, String> {
        let mut config: Config = serde_json::from_str(source.trim_start_matches('\u{feff}'))
            .map_err(|e| e.to_string())?;
        let retired = RETIRED
            .into_iter()
            .filter_map(|name| config.bindings.remove_entry(name))
            .collect();
        let known = Config::fresh().bindings;
        let mut bindings = BTreeMap::new();
        for (name, chord) in &mut config.bindings {
            if !known.contains_key(name) {
                return Err(format!("Unknown action {name}"));
            }
            *chord = chord.trim().to_owned();
            if !chord.is_empty() {
                let keys = parse_chord(chord).map_err(|e| format!("{name}: {e}"))?;
                if config.enabled {
                    bindings.insert(name.clone(), keys);
                }
            }
        }
        // A missing binding in a 0.1 profile stays unbound, even if the key
        // now has a preset for new installs.
        for name in known.into_keys() {
            config.bindings.entry(name).or_default();
        }
        Ok(Self {
            config,
            bindings,
            retired,
            source: Some(source.to_owned()),
        })
    }

    pub fn settings(&self) -> Value {
        json!({
            "enabled": self.config.enabled,
            "bindings": self.config.bindings,
            "defaults": defaults(),
            "keys": self.actions(),
        })
    }

    pub fn save(&mut self, path: &Path, mut data: Value) -> Result<(), String> {
        // Keys and presets are derived, never provided by the renderer.
        if let Some(map) = data.as_object_mut() {
            map.remove("keys");
            map.remove("defaults");
        }
        let changes: Changes = serde_json::from_value(data).map_err(|e| e.to_string())?;
        let mut config = self.config.clone();
        config.enabled = changes.enabled.unwrap_or(config.enabled);
        // The editor can only update active settings. Legacy shortcuts round
        // trip from disk unchanged, even when saving a complete settings form.
        for (name, chord) in changes.bindings {
            let binding = config
                .bindings
                .get_mut(&name)
                .ok_or_else(|| format!("Unknown action {name}"))?;
            *binding = chord;
        }
        config.bindings.extend(self.retired.clone());
        let source = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
        let next = Self::parse(&source)?;
        let current = fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
        if self.source.as_deref() != Some(current.as_str()) {
            return Err(
                "Controls file changed or failed to load. Check it and restart Odyssey.".into(),
            );
        }
        replace_file(path, source.as_bytes()).map_err(|e| format!("{}: {e}", path.display()))?;
        *self = next;
        Ok(())
    }

    pub fn actions(&self) -> Vec<&str> {
        if cfg!(windows) {
            self.bindings.keys().map(String::as_str).collect()
        } else {
            vec![]
        }
    }

    pub fn trigger(&self, action: &str) -> Result<(), String> {
        let keys = self.bindings.get(action).ok_or("Shortcut not configured")?;
        #[cfg(windows)]
        {
            win::send(keys, None)
        }
        #[cfg(not(windows))]
        {
            let _ = keys;
            Err("Shortcuts require Windows".into())
        }
    }

    pub fn hold_power(
        &self,
        action: &str,
        live: impl Fn() -> bool + Send + 'static,
        done: impl FnOnce(Result<(), String>) + Send + 'static,
    ) -> Result<PowerHold, String> {
        if PowerKey::for_action(action) != Some(PowerKey::Hold) {
            return Err("Invalid power hold".into());
        }
        let keys = self.bindings.get(action).ok_or("Shortcut not configured")?;
        #[cfg(windows)]
        {
            use std::time::{Duration, Instant};
            let keys = keys.clone();
            let (cancel, rx) = mpsc::channel();
            let requested = Instant::now();
            let worker = std::thread::Builder::new()
                .name("power-hold".into())
                .spawn(move || {
                    if requested.elapsed() > Duration::from_millis(200)
                        || !live()
                        || rx.try_recv() != Err(mpsc::TryRecvError::Empty)
                    {
                        return done(Err("Power command expired".into()));
                    }
                    done(win::send(&keys, Some((&rx, &live))));
                })
                .map_err(|e| e.to_string())?;
            Ok(PowerHold {
                cancel,
                worker: Some(worker),
            })
        }
        #[cfg(not(windows))]
        {
            let _ = (keys, live, done);
            Err("Shortcuts require Windows".into())
        }
    }
}

// Serialize and flush the replacement on the same filesystem. If the write
// or rename fails, the original profile and active shortcuts stay intact.
pub(crate) fn replace_file(path: &Path, data: &[u8]) -> std::io::Result<()> {
    let temporary = path.with_extension(format!("{}.tmp", std::process::id()));
    let mut file = fs::File::create_new(&temporary)?;
    let written = file.write_all(data).and_then(|_| file.sync_all());
    drop(file);
    let result = written.and_then(|_| fs::rename(&temporary, path));
    if result.is_err() {
        let _ = fs::remove_file(temporary);
    }
    result
}

// Keep the parser testable on all platforms. Values are Win32 virtual-key codes.
fn parse_chord(input: &str) -> Result<Vec<u16>, &'static str> {
    if input.len() > 64 || input.chars().any(char::is_control) {
        return Err("expected one short keyboard chord");
    }
    let upper = input.to_ascii_uppercase();
    let mut parts = upper.split('+').map(str::trim);
    let key = parts.next_back().ok_or("missing key")?;
    let mut keys = Vec::new();
    for part in parts {
        let code: u16 = match part {
            "SHIFT" | "LSHIFT" => 0xa0,
            "RSHIFT" => 0xa1,
            "CTRL" | "LCTRL" => 0xa2,
            "RCTRL" => 0xa3,
            "ALT" | "LALT" => 0xa4,
            "RALT" => 0xa5,
            _ => return Err("expected Ctrl, Shift or Alt before the main key"),
        };
        if keys.iter().any(|v| v / 2 == code / 2) {
            return Err("duplicate modifier");
        }
        keys.push(code);
    }
    let primary = match key {
        "BACKSPACE" => 0x08,
        "TAB" => 0x09,
        "ENTER" => 0x0d,
        "SPACE" => 0x20,
        "PAGEUP" => 0x21,
        "PAGEDOWN" => 0x22,
        "END" => 0x23,
        "HOME" => 0x24,
        "LEFT" => 0x25,
        "UP" => 0x26,
        "RIGHT" => 0x27,
        "DOWN" => 0x28,
        "INSERT" => 0x2d,
        "DELETE" => 0x2e,
        "NUMMULTIPLY" => 0x6a,
        "NUMADD" => 0x6b,
        "NUMSUBTRACT" => 0x6d,
        "NUMDECIMAL" => 0x6e,
        "NUMDIVIDE" => 0x6f,
        "SEMICOLON" | ";" => 0xba,
        "EQUAL" | "=" => 0xbb,
        "COMMA" | "," => 0xbc,
        "MINUS" | "-" => 0xbd,
        "PERIOD" | "." => 0xbe,
        "SLASH" | "/" => 0xbf,
        "BACKQUOTE" | "`" => 0xc0,
        "BRACKETLEFT" | "[" => 0xdb,
        "BACKSLASH" | "\\" => 0xdc,
        "BRACKETRIGHT" | "]" => 0xdd,
        "QUOTE" | "'" => 0xde,
        _ => match key.as_bytes() {
            [c] if c.is_ascii_alphanumeric() => *c as u16,
            [b'N', b'U', b'M', n @ b'0'..=b'9'] => 0x60 + (n - b'0') as u16,
            [b'F', n @ b'1'..=b'9'] => 0x6f + (n - b'0') as u16,
            [b'F', b'1', n @ b'0'..=b'2'] => 0x79 + (n - b'0') as u16,
            _ => return Err("expected one supported key"),
        },
    };
    let alt = keys.contains(&0xa4) || keys.contains(&0xa5);
    if alt && matches!(primary, 0x09 | 0x0d | 0x20 | 0x2e | 0x73) {
        return Err("reserved Windows shortcut");
    }
    keys.push(primary);
    Ok(keys)
}

#[cfg(windows)]
pub(crate) use win::is_game;

#[cfg(windows)]
mod win {
    use windows_sys::Win32::{
        Foundation::{CloseHandle, HWND},
        System::Threading::{
            OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
        },
        UI::{
            Input::KeyboardAndMouse::*,
            WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
        },
    };

    pub(crate) fn is_game(hwnd: HWND) -> bool {
        if hwnd.is_null() {
            return false;
        }
        // SAFETY: Win32 validates opaque window handles. The process handle
        // is used only to identify the executable, then immediately closed.
        unsafe {
            let mut pid = 0;
            if GetWindowThreadProcessId(hwnd, &mut pid) == 0 {
                return false;
            }
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if process.is_null() {
                return false;
            }
            let mut path = [0u16; 1024];
            let mut len = path.len() as u32;
            let ok = QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut len);
            CloseHandle(process);
            ok != 0
                && String::from_utf16_lossy(&path[..len as usize])
                    .rsplit('\\')
                    .next()
                    .is_some_and(|s| s.eq_ignore_ascii_case("StarCitizen.exe"))
        }
    }

    // Only key-up records for the successfully pressed prefix are retained.
    // Releasing these on cancellation must also work after Alt+Tab. Never
    // activate another window or send a replacement key-down during cleanup.
    struct Releases<'a>(&'a [INPUT]);
    impl Releases<'_> {
        fn finish(&mut self) -> Result<(), String> {
            if self.0.is_empty() {
                return Ok(());
            }
            // SAFETY: The caller builds this slice from the reverse-order
            // KEYUP suffix of a validated, live INPUT buffer.
            let sent = unsafe {
                SendInput(
                    self.0.len() as u32,
                    self.0.as_ptr(),
                    size_of::<INPUT>() as i32,
                )
            };
            self.0 = &self.0[sent as usize..];
            if self.0.is_empty() {
                Ok(())
            } else {
                Err("Windows could not release the shortcut. Check the keys and sync pips.".into())
            }
        }
    }
    impl Drop for Releases<'_> {
        fn drop(&mut self) {
            // Best effort for a partial release or unwinding during a hold.
            let _ = self.finish();
        }
    }

    type Hold<'a> = (&'a std::sync::mpsc::Receiver<()>, &'a dyn Fn() -> bool);

    pub(super) fn send(keys: &[u16], hold: Option<Hold<'_>>) -> Result<(), String> {
        // SAFETY: Only observe the foreground window. Never activate a game.
        let hwnd = unsafe { GetForegroundWindow() };
        if !is_game(hwnd) {
            return Err("Focus Star Citizen before using a shortcut".into());
        }
        let mut events = Vec::with_capacity(keys.len() * 2);
        for &key in keys {
            // SAFETY: Only validated virtual keys reach this function.
            let scan = unsafe { MapVirtualKeyW(key.into(), MAPVK_VK_TO_VSC_EX) };
            if scan == 0 {
                return Err("Key unavailable on this keyboard layout".into());
            }
            let extended = if scan >> 8 == 0xe0 {
                KEYEVENTF_EXTENDEDKEY
            } else {
                0
            };
            events.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wScan: (scan & 0xff) as u16,
                        dwFlags: KEYEVENTF_SCANCODE | extended,
                        ..Default::default()
                    },
                },
            });
        }
        // SAFETY: Every union above holds a KEYBDINPUT. The buffer is alive
        // throughout SendInput. Short taps still use one ordered batch.
        let count = if hold.is_some() {
            keys.len()
        } else {
            keys.len() * 2
        };
        let sent = unsafe {
            for i in (0..keys.len()).rev() {
                let mut up = events[i];
                up.Anonymous.ki.dwFlags |= KEYEVENTF_KEYUP;
                events.push(up);
            }
            for key in keys
                .iter()
                .chain(&[VK_SHIFT, VK_CONTROL, VK_MENU, VK_LWIN, VK_RWIN])
            {
                if GetAsyncKeyState((*key).into()) < 0 {
                    return Err("Release held shortcut keys and modifiers".into());
                }
            }
            if let Some((cancel, live)) = hold
                && (!live() || cancel.try_recv() != Err(std::sync::mpsc::TryRecvError::Empty))
            {
                return Err("Power command cancelled".into());
            }
            if !is_game(hwnd) || GetForegroundWindow() != hwnd {
                return Err("Star Citizen lost focus".into());
            }
            SendInput(count as u32, events.as_ptr(), size_of::<INPUT>() as i32) as usize
        };
        let down = sent.min(events.len() - sent);
        let mut releases = Releases(&events[events.len() - down..]);
        if sent != count {
            releases.finish()?;
            return Err("Windows did not accept the complete shortcut".into());
        }
        if let Some((cancel, live)) = hold {
            let result = super::wait_for_release(
                cancel,
                || {
                    // SAFETY: Only compare the original handle. Never restore focus.
                    live() && unsafe { GetForegroundWindow() == hwnd }
                },
                std::time::Duration::from_millis(600),
            );
            releases.finish()?;
            return result;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn profile() -> std::path::PathBuf {
        use std::sync::atomic::{AtomicUsize, Ordering};
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        std::env::temp_dir().join(format!(
            "odyssey-controls-{}-{}.json",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ))
    }

    #[test]
    fn retired_focus_setting_is_ignored_without_enabling_keys() {
        for c in [
            Controls::default(),
            Controls::parse("{}").unwrap(),
            Controls::parse(r#"{"restore_focus":false}"#).unwrap(),
            Controls::parse(r#"{"restore_focus":true}"#).unwrap(),
        ] {
            assert!(c.settings().get("restore_focus").is_none());
            assert!(!c.config.enabled);
            assert!(c.bindings.is_empty());
        }
        assert!(Controls::parse(r#"{"unknown":true}"#).is_err());
    }

    #[test]
    fn fresh_profile_loads_qck_and_only_exposes_keys_on_windows() {
        let path = profile();
        let c = Controls::load(&path).unwrap();
        let data = c.settings();
        assert_eq!(data["enabled"], true);
        assert!(data.get("restore_focus").is_none());
        assert!(!fs::read_to_string(&path).unwrap().contains("restore_focus"));
        assert_eq!(data["defaults"]["landing_request"], "LAlt+N");
        assert_eq!(data["bindings"]["noise"], "J");
        assert_eq!(data["bindings"]["doors"], "");
        assert_eq!(c.bindings["landing_request"], [0xa4, 0x4e]);
        assert_eq!(c.bindings["ports"], [0xa5, 0x4b]);
        assert_eq!(c.bindings["star_map"], [0x71]);
        assert_eq!(c.actions().contains(&"countermeasures"), cfg!(windows));
        assert!(c.trigger("doors").is_err());
        assert_eq!(c.settings(), Controls::load(&path).unwrap().settings());
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn pip_chords_are_editable_independently_of_other_taps_and_holds() {
        let path = profile();
        let mut controls = Controls::load(&path).unwrap();
        for (name, key) in [("weapons", 0x74), ("engines", 0x75), ("shields", 0x76)] {
            for (kind, gesture, keys) in [
                ("up", PowerKey::Tap, vec![key]),
                ("down", PowerKey::Tap, vec![0xa4, key]),
                ("max", PowerKey::Hold, vec![key]),
                ("min", PowerKey::Hold, vec![0xa4, key]),
            ] {
                let id = format!("{name}_{kind}");
                assert_eq!(PowerKey::for_action(&id), Some(gesture));
                assert_eq!(controls.bindings[&id], keys);
            }
        }
        assert_eq!(PowerKey::for_action("power_reset"), Some(PowerKey::Tap));
        assert_eq!(controls.bindings["power_reset"], [0x77]);
        for invalid in [
            "power",
            "gear_max",
            "engines_min_max",
            "weapons",
            "coolers_up",
        ] {
            assert_eq!(PowerKey::for_action(invalid), None);
        }
        controls
            .save(
                &path,
                json!({"bindings":{"weapons_max":"LCtrl+J","engines_down":"","power_reset":"F12"}}),
            )
            .unwrap();
        let next = Controls::load(&path).unwrap();
        assert_eq!(next.bindings["weapons_max"], [0xa2, 0x4a]);
        assert_eq!(next.bindings["weapons_up"], [0x74]);
        assert!(!next.bindings.contains_key("engines_down"));
        assert_eq!(next.bindings["engines_min"], [0xa4, 0x75]);
        assert_eq!(next.bindings["power_reset"], [0x7b]);
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn power_hold_expires_or_aborts_on_lost_focus_or_shutdown() {
        use std::time::Duration;
        let (cancel, rx) = mpsc::channel();
        assert!(wait_for_release(&rx, || true, Duration::from_millis(1)).is_ok());
        let long = Duration::from_secs(60);
        assert!(wait_for_release(&rx, || false, long).is_err());
        cancel.send(()).unwrap();
        assert!(wait_for_release(&rx, || true, long).is_err());
        let (report, result) = mpsc::channel();
        let worker = std::thread::spawn(move || {
            report.send(wait_for_release(&rx, || true, long)).unwrap();
        });
        drop(PowerHold {
            cancel,
            worker: Some(worker),
        });
        assert!(result.try_recv().unwrap().is_err());
    }

    #[test]
    fn legacy_one_way_bindings_round_trip_without_becoming_toggles() {
        let path = profile();
        let legacy = json!({
            "enabled": true,
            "bindings": {
                "open_doors": "F3", "close_doors": "F4",
                "lock_doors": "F5", "unlock_doors": "F6",
                "open_ports": "F7", "close_ports": "F8",
                "doors": "RShift+D", "lock": "", "gear": "G"
            }
        });
        fs::write(&path, legacy.to_string()).unwrap();
        let mut controls = Controls::load(&path).unwrap();
        let mut settings = controls.settings();
        assert_eq!(controls.bindings["doors"], [0xa1, 0x44]);
        assert_eq!(controls.bindings["gear"], [0x47]);
        for name in ["lock", "ports"] {
            assert_eq!(settings["bindings"][name], "");
            assert!(!controls.bindings.contains_key(name));
        }
        for name in RETIRED {
            assert!(settings["bindings"].get(name).is_none());
            assert!(settings["defaults"].get(name).is_none());
            assert!(!controls.bindings.contains_key(name));
            assert!(controls.trigger(name).is_err());
        }
        settings["bindings"]["ports"] = json!("RAlt+P");
        controls.save(&path, settings).unwrap();
        let saved: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        let reloaded = Controls::load(&path).unwrap();
        assert_eq!(reloaded.bindings["ports"], [0xa5, 0x50]);
        for name in RETIRED {
            assert_eq!(saved["bindings"][name], legacy["bindings"][name]);
            assert!(!reloaded.bindings.contains_key(name));
        }
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn upgrades_preserve_blanks_and_custom_shortcuts_even_while_disabled() {
        let path = profile();
        let existing = r#"{"enabled":false,"restore_focus":false,"bindings":{"gear":"Alt+N","vtol":"","power_reset":"F9"}}"#;
        fs::write(&path, existing).unwrap();
        let mut c = Controls::load(&path).unwrap();
        assert!(c.bindings.is_empty());
        assert_eq!(fs::read_to_string(&path).unwrap(), existing);
        c.save(&path, json!({"enabled":true})).unwrap();
        assert_eq!(c.bindings.len(), 2);
        assert_eq!(c.bindings["power_reset"], [0x78]);
        assert_eq!(c.bindings["gear"], [0xa4, 0x4e]);
        assert!(!fs::read_to_string(&path).unwrap().contains("restore_focus"));
        c.save(&path, json!({"bindings":{"gear":"","doors":"RShift+F7"}}))
            .unwrap();
        assert_eq!(c.bindings["doors"], [0xa1, 0x76]);
        assert!(!c.bindings.contains_key("gear"));
        let saved = Controls::load(&path).unwrap();
        assert_eq!(saved.settings(), c.settings());
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn invalid_edits_and_write_failures_leave_running_profile_intact() {
        let path = profile();
        let mut c = Controls::load(&path).unwrap();
        let before = c.settings();
        let original = fs::read(&path).unwrap();
        for invalid in [
            json!({"bindings":{"gear":"G,H"}}),
            json!({"bindings":{"gear":["G","H"]}}),
            json!({"bindings":{"open_doors":"Ctrl+D"}}),
            json!({"enabled":false,"bindings":{"typo":"G"}}),
            json!({"enabled":true,"other":true}),
        ] {
            assert!(c.save(&path, invalid).is_err());
        }
        let blocked = path.with_extension(format!("{}.tmp", std::process::id()));
        fs::write(&blocked, "existing file").unwrap();
        assert!(c.save(&path, json!({"enabled":false})).is_err());
        assert_eq!(fs::read_to_string(&blocked).unwrap(), "existing file");
        assert_eq!(fs::read(&path).unwrap(), original);
        fs::remove_file(blocked).unwrap();
        fs::write(&path, "{}").unwrap();
        assert!(c.save(&path, json!({"enabled":false})).is_err());
        assert_eq!(c.settings(), before);
        assert_eq!(fs::read_to_string(&path).unwrap(), "{}");
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn supplied_defaults_and_key_lists_are_never_trusted() {
        let path = profile();
        let mut c = Controls::load(&path).unwrap();
        let mut patch = c.settings();
        patch["keys"] = json!(["unknown"]);
        patch["defaults"]["gear"] = json!("Ctrl+G");
        patch["bindings"]["gear"] = json!("RAlt+BracketLeft");
        c.save(&path, patch).unwrap();
        assert_eq!(c.settings()["defaults"]["gear"], "N");
        assert_eq!(c.bindings["gear"], [0xa5, 0xdb]);
        assert!(!c.actions().contains(&"unknown"));
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn chords_have_one_key_and_distinct_modifiers() {
        assert_eq!(
            parse_chord("rCtrl + Shift + F12"),
            Ok(vec![0xa3, 0xa0, 0x7b])
        );
        assert_eq!(parse_chord("num9"), Ok(vec![0x69]));
        assert_eq!(parse_chord("Shift+;"), Ok(vec![0xa0, 0xba]));
        assert_eq!(parse_chord("LAlt+NumAdd"), Ok(vec![0xa4, 0x6b]));
        assert_eq!(parse_chord("RShift+Backslash"), Ok(vec![0xa1, 0xdc]));
        assert_eq!(parse_chord("RALT+4"), Ok(vec![0xa5, 0x34]));
        for invalid in [
            "",
            "Ctrl",
            "Alt+",
            "Alt+Tab",
            "Alt+Enter",
            "Alt+F4",
            "Ctrl+Alt+Delete",
            "LAlt+RAlt+G",
            "Ctrl++K",
            "F13",
            "F0",
            "F1+G",
            "Win+R",
            "G H",
            "Num10",
        ] {
            assert!(parse_chord(invalid).is_err(), "{invalid}");
        }
    }
}
