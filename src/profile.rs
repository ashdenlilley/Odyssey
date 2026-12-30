//! Persistent, per-user preferences. Only the public snapshot crosses into
//! WebView2. A saved passphrase is separate from user-editable JSON.
use crate::controls::replace_file;
use sc_telemetry_client::Passphrase;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    fs, io,
    path::{Path, PathBuf},
};

const DEFAULT_PORT: u16 = 2942;
const BAD_FILE: &str = "Check settings.json in the Odyssey user folder, then restart.";
const SAVE_ERROR: &str = "Could not save settings.json. Check access to the Odyssey user folder.";
const BAD_SECRET: &str = "Cannot read the saved passphrase. Forget it or enter it again.";
const NEW_SECRET: &str =
    "Enter a valid Game Telemetry Passphrase (up to 128 printable characters).";

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Settings {
    theme: String,
    pages: [String; 2],
    tracking: bool,
    audio: Audio,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    assist: Option<Assist>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    cockpit: Option<Cockpit>,
}
#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Cockpit {
    auto_quantum: bool,
    night: bool,
    brightness: u8,
    #[serde(default)]
    quality: RenderQuality,
    #[serde(default)]
    reduce_motion: bool,
    #[serde(default)]
    reduce_effects: bool,
    context: String,
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    allocations: std::collections::BTreeMap<String, std::collections::BTreeMap<String, PipLevel>>,
    layouts: std::collections::BTreeMap<String, Layout>,
}
#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct PipLevel {
    min: u8,
    max: u8,
    // F8 invalidates counts while preserving calibrated limits.
    current: Option<u8>,
}

#[derive(Clone, Default, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum RenderQuality {
    Eco,
    #[default]
    Standard,
    High,
}
#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Layout {
    sides: [Side; 2],
    pages: Vec<String>,
    keys: [String; 6],
    pose: Option<Pose>,
}
#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Side {
    page: String,
    tab: String,
    bank: String,
    pinned: bool,
}
#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Pose {
    tilt: f64,
    yaw: f64,
    roll: f64,
    zoom: f64,
    land_yaw: f64,
    land_tilt: f64,
}
impl Cockpit {
    fn valid(&self) -> bool {
        let label = |s: &String| !s.is_empty() && s.len() <= 96 && !s.chars().any(char::is_control);
        matches!(self.brightness, 40 | 55 | 70 | 85)
            && matches!(self.context.as_str(), "off" | "auto" | "suggest")
            && self.allocations.len() <= 512
            && self.allocations.iter().all(|(ship, rows)| {
                ship.strip_prefix("class_")
                    .or_else(|| ship.strip_prefix("name_"))
                    .is_some_and(|key| {
                        (1..=96).contains(&key.len())
                            && key.bytes().all(|b| {
                                b.is_ascii_lowercase()
                                    || b.is_ascii_digit()
                                    || matches!(b, b'_' | b'-')
                            })
                    })
                    && !rows.is_empty()
                    && rows.iter().all(|(id, row)| {
                        matches!(id.as_str(), "weapons" | "engines" | "shields")
                            && row.min < row.max
                            && row.max <= 32
                            && row
                                .current
                                .is_none_or(|count| (row.min..=row.max).contains(&count))
                    })
            })
            && self.layouts.len() <= 256
            && self.layouts.iter().all(|(id, l)| {
                label(id)
                    && id
                        .bytes()
                        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
                    && l.pages.len() <= 12
                    && l.pages.iter().all(label)
                    && l.keys.iter().all(label)
                    && l.sides.iter().all(|v| {
                        label(&v.page)
                            && matches!(v.tab.as_str(), "Gunnery" | "HUD" | "Vehicle")
                            && matches!(v.bank.as_str(), "flight" | "systems" | "pinned")
                    })
                    && l.pose.as_ref().is_none_or(|p| {
                        (0.01..=100.0).contains(&p.zoom)
                            && [p.tilt, p.yaw, p.roll, p.land_yaw, p.land_tilt]
                                .iter()
                                .all(|n| n.abs() < 1e9)
                    })
            })
    }
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Audio {
    volume: u8,
    hull: u8,
    // Read and validate older settings without exposing the retired alert
    // to the UI or writing it back on the next save.
    #[serde(default, rename = "gforce", skip_serializing)]
    legacy_load_limit: Option<u8>,
    #[serde(deserialize_with = "active_mutes")]
    muted: Vec<String>,
}

fn active_mutes<'de, D: serde::Deserializer<'de>>(source: D) -> Result<Vec<String>, D::Error> {
    let mut muted = Vec::<String>::deserialize(source)?;
    muted.retain(|id| id != "gforce");
    Ok(muted)
}

// Keep persisted choices and bounds in sync with web/guidance.js. Older
// profiles omit assist and receive the app's current defaults on restore.
#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Assist {
    auto_gear: bool,
    auto_descent: bool,
    altitude: u16,
    ship_class: ShipClass,
    view: LandingView,
    thresholds: Thresholds,
    limits: Limits,
    disabled: Vec<Survival>,
    silent: Vec<SoundGroup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    checklist: Option<Vec<String>>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum ShipClass {
    Auto,
    Small,
    Medium,
    Large,
    Xl,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum LandingView {
    Side,
    Perspective,
    Top,
    Dual,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Survival {
    Health,
    Oxygen,
    Cold,
    Hot,
    Radiation,
    Thirst,
    Hunger,
    Slow,
    Fast,
    Air,
    Downed,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum SoundGroup {
    Altitude,
    Terrain,
    Systems,
    Survival,
    Flight,
    Quantum,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Thresholds {
    small: Timing,
    medium: Timing,
    large: Timing,
    xl: Timing,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Timing {
    caution: u8,
    urgent: u8,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Limits {
    health: f64,
    oxygen: f64,
    cold: f64,
    hot: f64,
    radiation: f64,
    thirst: f64,
    hunger: f64,
    slow: f64,
    fast: f64,
}

impl Assist {
    fn valid(&self) -> bool {
        fn unique<T: PartialEq>(list: &[T]) -> bool {
            list.iter().enumerate().all(|(i, v)| !list[..i].contains(v))
        }
        let t = &self.thresholds;
        let l = &self.limits;
        (50..=3000).contains(&self.altitude)
            && [&t.small, &t.medium, &t.large, &t.xl]
                .iter()
                .all(|t| t.urgent >= 1 && t.urgent < t.caution && t.caution <= 60)
            && (5.0..=95.0).contains(&l.health)
            && (5.0..=99.0).contains(&l.oxygen)
            && (20.0..=36.0).contains(&l.cold)
            && (37.0..=55.0).contains(&l.hot)
            && (0.01..=20.0).contains(&l.radiation)
            && (5.0..=95.0).contains(&l.thirst)
            && (5.0..=95.0).contains(&l.hunger)
            && (5.0..=75.0).contains(&l.slow)
            && (80.0..=255.0).contains(&l.fast)
            && unique(&self.disabled)
            && unique(&self.silent)
            && self.checklist.as_ref().is_none_or(|list| {
                list.len() <= 4
                    && unique(list)
                    && list
                        .iter()
                        .all(|k| matches!(k.as_str(), "gear" | "vtol" | "lights" | "coupled"))
            })
    }
}

impl Settings {
    fn valid(&self) -> bool {
        let label = |s: &String| s.len() <= 96 && !s.chars().any(char::is_control);
        label(&self.theme)
            && self.pages.iter().all(label)
            && self.audio.volume <= 100
            && (5..=90).contains(&self.audio.hull)
            && self
                .audio
                .legacy_load_limit
                .is_none_or(|n| (2..=20).contains(&n))
            && self.audio.muted.len() <= 32
            && self.audio.muted.iter().all(label)
            && self.assist.as_ref().is_none_or(Assist::valid)
            && self.cockpit.as_ref().is_none_or(Cockpit::valid)
    }
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Data {
    port: u16,
    settings: Option<Settings>,
    #[serde(default = "default_remember")]
    remember: bool,
    #[serde(default = "default_sdk_actions", rename = "sdkActions")]
    sdk_actions: bool,
}

fn default_sdk_actions() -> bool {
    true
}

fn default_remember() -> bool {
    cfg!(windows)
}

impl Default for Data {
    fn default() -> Self {
        Self {
            port: DEFAULT_PORT,
            settings: None,
            remember: default_remember(),
            sdk_actions: default_sdk_actions(),
        }
    }
}

pub struct Profile {
    dir: PathBuf,
    data: Data,
    // A malformed file is preserved for repair, including on first-run sync.
    writable: bool,
    error: Option<&'static str>,
}

impl Profile {
    pub fn load(dir: &Path) -> Self {
        let data = match fs::read(dir.join("settings.json")) {
            Ok(bytes) => serde_json::from_slice::<Data>(&bytes)
                .ok()
                .filter(|d| d.port > 0 && d.settings.as_ref().is_none_or(Settings::valid)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Some(Data::default()),
            Err(_) => None,
        };
        let writable = data.is_some();
        let mut profile = Self {
            dir: dir.to_owned(),
            // A damaged profile might contain an explicit SDK opt-out.
            data: data.unwrap_or_else(|| Data {
                sdk_actions: false,
                ..Data::default()
            }),
            writable,
            error: (!writable).then_some(BAD_FILE),
        };
        if profile.secret_path().try_exists().is_err() {
            profile.error = Some(BAD_SECRET);
        }
        profile
    }

    fn secret_path(&self) -> PathBuf {
        self.dir.join("telemetry.dpapi")
    }

    pub fn snapshot(&self) -> Value {
        json!({
            "folder": self.dir.to_string_lossy(),
            "settings": self.data.settings,
            "port": self.data.port,
            "rememberAvailable": cfg!(windows),
            "remember": self.remember(),
            "sdkActions": self.sdk_actions(),
            "saved": self.secret_path().is_file(),
            "error": self.error,
        })
    }

    fn remember(&self) -> bool {
        cfg!(windows) && self.writable && self.data.remember
    }

    pub fn port(&self) -> u16 {
        self.data.port
    }

    pub fn sdk_actions(&self) -> bool {
        self.data.sdk_actions
    }

    pub fn set_sdk_actions(&mut self, enabled: bool) {
        let result = self.write(Data {
            sdk_actions: enabled,
            ..self.data.clone()
        });
        // Honour an opt-out on reconnect even when the file is read-only.
        self.data.sdk_actions = enabled;
        if result.is_err() || self.error == Some(SAVE_ERROR) {
            self.error = result.err();
        }
    }

    fn write(&mut self, next: Data) -> Result<(), &'static str> {
        if !self.writable {
            return Err(BAD_FILE);
        }
        let path = self.dir.join("settings.json");
        if next != self.data || self.error == Some(SAVE_ERROR) || !path.is_file() {
            let bytes = serde_json::to_vec_pretty(&next).map_err(|_| SAVE_ERROR)?;
            replace_file(&path, &bytes).map_err(|_| SAVE_ERROR)?;
            self.data = next;
        }
        Ok(())
    }

    pub fn save(&mut self, settings: Value) -> Result<(), &'static str> {
        let settings = serde_json::from_value::<Settings>(settings)
            .ok()
            .filter(Settings::valid)
            .ok_or("Invalid display, audio or assistance settings")?;
        let result = self.write(Data {
            settings: Some(settings),
            ..self.data.clone()
        });
        if result.is_err() || self.error == Some(SAVE_ERROR) {
            self.error = result.err();
        }
        result
    }

    // Forget only the persistent copy. The active SDK connection continues
    // until Demo, a different connection, or shutdown.
    pub fn forget(&mut self) -> Result<(), &'static str> {
        self.remove_secret()?;
        if self.writable {
            let result = self.write(Data {
                remember: false,
                ..self.data.clone()
            });
            self.error = result.err();
            result
        } else {
            Ok(())
        }
    }

    fn remove_secret(&mut self) -> Result<(), &'static str> {
        match fs::remove_file(self.secret_path()) {
            Ok(()) => (),
            Err(e) if e.kind() == io::ErrorKind::NotFound => (),
            Err(_) => {
                let message =
                    "Cannot remove the saved passphrase. Check access to telemetry.dpapi.";
                self.error = Some(message);
                return Err(message);
            }
        }
        self.error = (!self.writable).then_some(BAD_FILE);
        Ok(())
    }

    pub fn startup(&mut self, demo: bool) -> Option<Passphrase> {
        if demo || !self.remember() || !self.secret_path().is_file() {
            return None;
        }
        self.resume(self.port()).ok()
    }

    fn resume(&mut self, port: u16) -> Result<Passphrase, &'static str> {
        if !self.writable {
            return Err(BAD_FILE);
        }
        if port != self.port() {
            return Err("Enter the passphrase again to change the port.");
        }
        // A copied or stale vault must not undo an earlier opt-out.
        let key = self
            .remember()
            .then(|| vault::load(&self.secret_path(), port))
            .flatten();
        self.error = key.is_none().then_some(BAD_SECRET);
        key.ok_or(BAD_SECRET)
    }

    pub fn connect(
        &mut self,
        port: u16,
        text: &str,
        remember: bool,
    ) -> Result<Passphrase, &'static str> {
        if port == 0 {
            return Err("Choose a port from 1 to 65535.");
        }
        let text = text.trim();
        if text.is_empty() && remember {
            return self.resume(port);
        }
        let passphrase = Passphrase::parse(text).ok().flatten().ok_or(NEW_SECRET)?;
        // Never autoconnect tomorrow using an older key if the user has
        // opted out or if saving a replacement fails.
        self.remove_secret()?;
        if let Err(message) = self.write(Data {
            port,
            remember: remember && cfg!(windows),
            ..self.data.clone()
        }) {
            self.error = Some(message);
        } else if remember && !vault::save(&self.secret_path(), port, text) {
            self.error = Some("Passphrase could not be saved. This connection is temporary.");
        }
        Ok(passphrase)
    }
}

#[cfg(not(windows))]
mod vault {
    use super::*;
    pub fn save(_: &Path, _: u16, _: &str) -> bool {
        false
    }
    pub fn load(_: &Path, _: u16) -> Option<Passphrase> {
        None
    }
}

#[cfg(windows)]
mod vault {
    use super::*;
    use std::{
        ptr::{null, null_mut},
        slice,
    };
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
        },
    };

    fn blob(bytes: &[u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB {
            cbData: bytes.len() as u32,
            pbData: bytes.as_ptr().cast_mut(),
        }
    }

    #[derive(Default)]
    struct Buffer(CRYPT_INTEGER_BLOB);

    impl Buffer {
        fn bytes(&self) -> Option<&[u8]> {
            let len = self.0.cbData as usize;
            if self.0.pbData.is_null() || !(1..=16384).contains(&len) {
                return None;
            }
            // SAFETY: DPAPI returned a valid allocation for this blob. Its
            // lifetime ends in Drop after the last borrow.
            Some(unsafe { slice::from_raw_parts(self.0.pbData, len) })
        }
    }

    impl Drop for Buffer {
        fn drop(&mut self) {
            if !self.0.pbData.is_null() {
                // SAFETY: DPAPI allocates the output buffer with LocalAlloc.
                // Erase its contents before releasing the allocation.
                unsafe {
                    for i in 0..self.0.cbData as usize {
                        self.0.pbData.add(i).write_volatile(0);
                    }
                    LocalFree(self.0.pbData.cast());
                }
            }
        }
    }

    pub fn save(path: &Path, port: u16, text: &str) -> bool {
        // DPAPI's optional entropy binds this file to the same local service.
        // Changing the port in JSON cannot redirect a stored credential.
        let context = format!("Odyssey.telemetry.v1.127.0.0.1:{port}");
        let mut sealed = Buffer::default();
        // SAFETY: Borrowed input buffers live for this synchronous call.
        // Only the current user is allowed. Never use LOCAL_MACHINE scope.
        let ok = unsafe {
            CryptProtectData(
                &blob(text.as_bytes()),
                null(),
                &blob(context.as_bytes()),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut sealed.0,
            )
        };
        ok != 0
            && sealed
                .bytes()
                .is_some_and(|bytes| replace_file(path, bytes).is_ok())
    }

    pub fn load(path: &Path, port: u16) -> Option<Passphrase> {
        if !(1..=16384).contains(&fs::metadata(path).ok()?.len()) {
            return None;
        }
        let bytes = fs::read(path).ok()?;
        let context = format!("Odyssey.telemetry.v1.127.0.0.1:{port}");
        let mut plain = Buffer::default();
        // SAFETY: The OS checks the same current-user protection and port
        // binding. No prompt or description buffer is requested.
        let ok = unsafe {
            CryptUnprotectData(
                &blob(&bytes),
                null_mut(),
                &blob(context.as_bytes()),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut plain.0,
            )
        };
        if ok == 0 {
            return None;
        }
        let text = std::str::from_utf8(plain.bytes()?).ok()?;
        Passphrase::parse(text).ok().flatten()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(case: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("odyssey-{case}-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        dir
    }

    fn settings() -> Value {
        json!({
            "theme": "mono", "tracking": false, "pages": ["QCK", "Power Management"],
            "audio": {"volume": 55, "hull": 30, "muted": ["missile"]}
        })
    }

    #[test]
    fn retired_load_alert_migrates_without_losing_other_preferences() {
        let dir = folder("legacy-audio");
        let path = dir.join("settings.json");
        let mut old = settings();
        old["audio"]["gforce"] = json!(7);
        old["audio"]["muted"] = json!(["gforce", "missile"]);
        let data = json!({"port": 3042, "settings": old, "remember": false});
        fs::write(&path, data.to_string()).unwrap();
        let mut user = Profile::load(&dir);
        assert_eq!(user.snapshot()["settings"], settings());
        assert_eq!(user.port(), 3042);
        user.save(settings()).unwrap();
        let saved: Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
        assert_eq!(saved["settings"], settings());
        assert_eq!(saved["remember"], false);
        assert_eq!(Profile::load(&dir).snapshot()["settings"], settings());
        fs::remove_dir_all(dir).unwrap();
    }

    fn assist() -> Value {
        json!({
            "autoGear": false, "autoDescent": true, "altitude": 500,
            "shipClass": "auto", "view": "perspective",
            "thresholds": {
                "small": {"caution": 2,"urgent": 1},
                "medium": {"caution": 9,"urgent": 4},
                "large": {"caution": 14,"urgent": 6},
                "xl": {"caution": 60,"urgent": 59}
            },
            "limits": {
                "health": 30, "oxygen": 85, "cold": 33.5, "hot": 39.5, "radiation": 0.01,
                "thirst": 25, "hunger": 20, "slow": 40, "fast": 255
            },
            "disabled": ["health", "air", "downed"],
            "silent": ["altitude", "survival"]
        })
    }

    #[test]
    fn cockpit_preferences_validate_and_round_trip() {
        let dir = folder("cockpit");
        let mut profile = Profile::load(&dir);
        let mut prefs = settings();
        prefs["assist"] = assist();
        prefs["assist"]["checklist"] = json!(["gear", "vtol", "lights", "coupled"]);
        prefs["assist"]["silent"] = json!(["quantum", "flight"]);
        prefs["cockpit"] = json!({
          "night":true,"brightness":55,"autoQuantum":false,"context":"suggest",
          "layouts":{"aegsidrispseatpilot":{
            "sides":[{"page":"LOG","bank":"flight","tab":"HUD","pinned":true},
              {"page":"QCK","bank":"pinned","tab":"Gunnery","pinned":false}],
            "pose":{"yaw":1.5,"roll":-1.2,"tilt":3.12,"zoom":1.0,"landYaw":0.4,"landTilt":0.8},
            "pages":["LOG","Shields"],"keys":["gear","vtol","lights","cruise","doors","ping"]
          }}
        });
        profile.save(prefs.clone()).unwrap();
        // A pre-rendering profile keeps its brightness, controls and per-ship layout.
        let legacy = Profile::load(&dir).snapshot();
        prefs["cockpit"]["quality"] = json!("standard");
        prefs["cockpit"]["reduceMotion"] = json!(false);
        prefs["cockpit"]["reduceEffects"] = json!(false);
        assert_eq!(legacy["settings"]["cockpit"], prefs["cockpit"]);
        prefs["cockpit"]["reduceMotion"] = json!(true);
        prefs["cockpit"]["reduceEffects"] = json!(true);
        for level in ["eco", "high"] {
            prefs["cockpit"]["quality"] = json!(level);
            profile.save(prefs.clone()).unwrap();
            let fresh = Profile::load(&dir).snapshot();
            assert_eq!(fresh["settings"]["cockpit"], prefs["cockpit"]);
        }
        for (option, value) in [
            ("quality", json!("ultra")),
            ("reduceMotion", json!(1)),
            ("reduceEffects", json!("true")),
        ] {
            let mut invalid = prefs.clone();
            invalid["cockpit"][option] = value;
            assert!(profile.save(invalid).is_err());
        }
        let mut invalid = prefs.clone();
        invalid["cockpit"]["brightness"] = json!(0);
        assert!(profile.save(invalid).is_err());
        let mut invalid = prefs.clone();
        invalid["assist"]["checklist"] = json!(["gear", "gear"]);
        assert!(profile.save(invalid).is_err());
        let mut invalid = prefs.clone();
        invalid["cockpit"]["layouts"]["aegsidrispseatpilot"]["keys"] = json!(["gear"]);
        assert!(profile.save(invalid).is_err());
        let loaded = Profile::load(&dir).snapshot();
        let restored = &loaded["settings"];
        assert_eq!(restored["cockpit"], prefs["cockpit"]);
        assert_eq!(
            restored["assist"]["checklist"],
            prefs["assist"]["checklist"]
        );
        assert_eq!(restored["assist"]["silent"], prefs["assist"]["silent"]);
        assert_eq!(restored, &profile.snapshot()["settings"]);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn ship_allocations_persist_only_valid_counts_and_reset_limits() {
        let dir = folder("ship_pips");
        let mut profile = Profile::load(&dir);
        let mut prefs = settings();
        prefs["cockpit"] = json!({
            "autoQuantum":true,"night":false,"brightness":55,"context":"auto","layouts":{},
            "allocations":{
                "class_orig_600i":{"weapons":{"min":1,"max":6,"current":3},"shields":{"min":0,"max":4,"current":null}},
                "class_aegs_idris_p":{"engines":{"min":0,"max":15,"current":12}}
            }
        });
        profile.save(prefs.clone()).unwrap();
        let saved = &prefs["cockpit"]["allocations"];
        for bad in [
            json!({"class_a":{"weapons":{"min":1,"max":5,"current":0}}}),
            json!({"class_a":{"shields":{"min":0,"max":6,"current":7}}}),
            json!({"class_a":{"engines":{"min":4,"max":4,"current":4}}}),
            json!({"class_a":{"weapons":{"min":1,"max":33,"current":7}}}),
            json!({"class_a":{"coolers":{"min":0,"max":4,"current":1}}}),
            json!({"class_../":{"weapons":{"min":0,"max":5,"current":2}}}),
        ] {
            let mut invalid = prefs.clone();
            invalid["cockpit"]["allocations"] = bad;
            assert!(profile.save(invalid).is_err());
        }
        assert_eq!(
            &Profile::load(&dir).snapshot()["settings"]["cockpit"]["allocations"],
            saved
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn assistance_round_trips_and_legacy_settings_remain_readable() {
        let dir = folder("assist");
        let mut profile = Profile::load(&dir);
        let mut prefs = settings();
        profile.save(prefs.clone()).unwrap();
        assert_eq!(Profile::load(&dir).snapshot()["settings"], prefs);

        prefs["assist"] = assist();
        for (class, view, altitude) in [
            ("auto", "perspective", 500),
            ("small", "side", 50),
            ("medium", "top", 100),
            ("large", "dual", 250),
            ("xl", "perspective", 3000),
        ] {
            prefs["assist"]["shipClass"] = json!(class);
            prefs["assist"]["view"] = json!(view);
            prefs["assist"]["altitude"] = json!(altitude);
            profile.save(prefs.clone()).unwrap();
            let restored = Profile::load(&dir).snapshot();
            assert_eq!(restored["settings"], profile.snapshot()["settings"]);
            assert_eq!(restored["settings"]["assist"]["shipClass"], class);
            assert_eq!(restored["settings"]["assist"]["limits"]["cold"], 33.5);
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn invalid_assistance_never_replaces_a_valid_profile() {
        let dir = folder("invalid-assist");
        let mut profile = Profile::load(&dir);
        let mut prefs = settings();
        prefs["assist"] = assist();
        profile.save(prefs.clone()).unwrap();
        let saved = profile.snapshot()["settings"].clone();
        for (path, value) in [
            ("/altitude", json!(49)),
            ("/altitude", json!(3001)),
            ("/autoDescent", json!("true")),
            ("/shipClass", json!("unknown")),
            ("/view", json!("free")),
            ("/silent", json!(["terrain", "terrain"])),
            ("/disabled", json!(["terrain"])),
            ("/thresholds/small/urgent", json!(2)),
            ("/thresholds/medium/caution", json!(3)),
            ("/thresholds/large/urgent", json!(0)),
            ("/thresholds/xl/caution", json!(61)),
            ("/limits/health", json!(4)),
            ("/limits/oxygen", json!(100)),
            ("/limits/cold", json!(36.5)),
            ("/limits/hot", json!(36)),
            ("/limits/radiation", json!(0.001)),
            ("/limits/thirst", json!(96)),
            ("/limits/hunger", json!(0)),
            ("/limits/slow", json!(76)),
            ("/limits/fast", json!(256)),
        ] {
            let mut invalid = prefs.clone();
            *invalid["assist"].pointer_mut(path).unwrap() = value;
            assert!(profile.save(invalid).is_err(), "{path}");
        }
        prefs["assist"]["limits"]["extra"] = json!(false);
        assert!(profile.save(prefs).is_err());
        assert_eq!(Profile::load(&dir).snapshot()["settings"], saved);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn importing_settings_preserves_legacy_profiles_and_never_stores_a_plaintext_key() {
        let dir = folder("settings");
        for name in ["controls.json", "display.json"] {
            fs::write(dir.join(name), "existing user profile").unwrap();
        }
        let mut user = Profile::load(&dir);
        assert!(user.snapshot()["settings"].is_null());
        assert_eq!(user.port(), DEFAULT_PORT);
        user.save(settings()).unwrap();
        let mut unwanted = settings();
        unwanted["passphrase"] = json!("private-test");
        assert!(user.save(unwanted).is_err());
        let mut bad = settings();
        bad["audio"]["volume"] = json!(101);
        assert!(user.save(bad).is_err());

        user.connect(2944, "private-test", false).unwrap();
        let mut restored = Profile::load(&dir);
        assert_eq!(restored.snapshot()["settings"], settings());
        assert_eq!(restored.port(), 2944);
        assert_eq!(restored.snapshot()["remember"], false);
        assert!(restored.startup(false).is_none());
        assert!(!restored.snapshot().to_string().contains("private-test"));
        assert!(
            !fs::read_to_string(dir.join("settings.json"))
                .unwrap()
                .contains("private-test")
        );
        assert!(!dir.join("telemetry.dpapi").exists());
        for name in ["controls.json", "display.json"] {
            assert_eq!(
                fs::read_to_string(dir.join(name)).unwrap(),
                "existing user profile"
            );
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn sdk_actions_default_on_and_remember_opt_out_across_upgrades_and_reconnects() {
        let dir = folder("sdk-actions");
        assert!(Profile::load(&dir).sdk_actions());
        let path = dir.join("settings.json");
        let legacy = json!({"port": 3042, "settings": settings(), "remember": false});
        fs::write(&path, legacy.to_string()).unwrap();
        let mut profile = Profile::load(&dir);
        assert!(profile.sdk_actions());
        profile.set_sdk_actions(false);
        profile.connect(DEFAULT_PORT, "valid-key", false).unwrap();
        profile.save(settings()).unwrap();
        let mut reopened = Profile::load(&dir);
        assert!(!reopened.sdk_actions());
        assert_eq!(reopened.snapshot()["sdkActions"], false);
        assert_eq!(reopened.snapshot()["settings"], settings());
        reopened.set_sdk_actions(true);
        assert!(Profile::load(&dir).sdk_actions());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn malformed_preferences_are_preserved_and_never_authorize_autoconnect() {
        let dir = folder("bad-settings");
        fs::write(dir.join("settings.json"), b"{broken").unwrap();
        fs::write(dir.join("telemetry.dpapi"), b"invalid").unwrap();
        let mut user = Profile::load(&dir);
        assert!(user.startup(false).is_none());
        assert!(!user.sdk_actions());
        assert_eq!(user.snapshot()["error"], BAD_FILE);
        assert!(user.save(settings()).is_err());
        assert_eq!(fs::read(dir.join("settings.json")).unwrap(), b"{broken");
        user.forget().unwrap();
        assert!(!dir.join("telemetry.dpapi").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn connection_validation_forget_and_opt_out_are_independent_of_stream_state() {
        let dir = folder("credentials");
        let mut user = Profile::load(&dir);
        for bad in ["", " ", "test\ninvalid", &"a".repeat(129)] {
            assert!(user.connect(DEFAULT_PORT, bad, false).is_err());
        }
        assert!(user.connect(0, "valid-key", false).is_err());
        assert!(!dir.join("settings.json").exists());
        fs::write(dir.join("telemetry.dpapi"), b"unreadable").unwrap();
        assert!(user.startup(true).is_none());
        assert!(user.connect(DEFAULT_PORT + 1, "", true).is_err());
        assert!(user.connect(DEFAULT_PORT, "", true).is_err());
        assert_eq!(user.snapshot()["error"], BAD_SECRET);
        user.connect(DEFAULT_PORT, "another-key", false).unwrap();
        assert_eq!(user.snapshot()["saved"], false);
        assert!(user.snapshot()["error"].is_null());
        user.forget().unwrap();
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn forgetting_persists_opt_out_without_resetting_the_saved_port_or_preferences() {
        let dir = folder("forget");
        let path = dir.join("settings.json");
        let previous = json!({"port": 4031, "settings": settings(), "remember": true});
        fs::write(&path, previous.to_string()).unwrap();
        fs::write(dir.join("telemetry.dpapi"), b"stale").unwrap();
        let mut user = Profile::load(&dir);
        user.forget().unwrap();
        assert!(!dir.join("telemetry.dpapi").exists());
        let next: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(next["remember"], false);
        assert_eq!(next["port"], 4031);
        assert_eq!(next["settings"], settings());
        let mut reopened = Profile::load(&dir);
        assert_eq!(reopened.snapshot()["remember"], false);
        assert!(reopened.startup(false).is_none());
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(not(windows))]
    #[test]
    fn no_plaintext_fallback_when_dpapi_is_unavailable() {
        let dir = folder("no-dpapi");
        let mut user = Profile::load(&dir);
        user.connect(3123, "mock-private-pilot", true).unwrap();
        assert_eq!(user.snapshot()["rememberAvailable"], false);
        assert_eq!(user.snapshot()["saved"], false);
        assert!(user.snapshot()["error"].is_string());
        assert!(!user.snapshot().to_string().contains("mock-private-pilot"));
        assert!(user.startup(false).is_none());
        assert!(!dir.join("telemetry.dpapi").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn saved_key_restores_on_launch_only_for_the_same_port_and_without_demo_override() {
        let dir = folder("dpapi");
        let mut user = Profile::load(&dir);
        let key = user.connect(3123, "mock-private-pilot", true).unwrap();
        assert_eq!(user.snapshot()["saved"], true);
        let sealed = fs::read(dir.join("telemetry.dpapi")).unwrap();
        assert!(!String::from_utf8_lossy(&sealed).contains("mock-private-pilot"));
        assert!(!user.snapshot().to_string().contains("mock-private-pilot"));
        let mut next = Profile::load(&dir);
        assert!(next.startup(true).is_none());
        assert_eq!(next.startup(false).as_ref(), Some(&key));
        assert_eq!(next.connect(3123, "", true).unwrap(), key);
        assert!(next.connect(3124, "", true).is_err());
        fs::write(
            dir.join("settings.json"),
            r#"{"port":3124,"settings":null}"#,
        )
        .unwrap();
        let mut changed = Profile::load(&dir);
        assert!(changed.startup(false).is_none());
        assert_eq!(changed.snapshot()["error"], BAD_SECRET);
        changed.forget().unwrap();
        assert!(!dir.join("telemetry.dpapi").exists());
        let mut opted_out = Profile::load(&dir);
        assert_eq!(opted_out.snapshot()["remember"], false);
        opted_out.connect(3123, "another-key", false).unwrap();
        fs::write(dir.join("telemetry.dpapi"), sealed).unwrap();
        let mut stale = Profile::load(&dir);
        assert!(stale.startup(false).is_none());
        assert!(stale.connect(3123, "", true).is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
