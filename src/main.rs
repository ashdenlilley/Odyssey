#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod controls;
#[cfg(any(windows, test))]
mod cursor;
#[cfg(any(windows, test))]
mod display;
mod profile;
mod telemetry;
#[cfg(any(windows, test))]
mod touch;

use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    borrow::Cow,
    collections::BTreeMap,
    env, fs,
    path::{Path, PathBuf},
    sync::Arc,
};
use tao::{
    dpi::{LogicalSize, PhysicalPosition, PhysicalSize},
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::{Fullscreen, WindowBuilder},
};
use wry::{WebView, WebViewBuilder, http::Response};

type Models = BTreeMap<String, PathBuf>;

// A Win32 WebView2 defaults to <exe>.WebView2 alongside the executable.
// Use per-user storage even when the executable lives under Program Files.
fn windows_data_dir(local: Option<PathBuf>, home: Option<PathBuf>) -> std::io::Result<PathBuf> {
    let root = local
        .filter(|p| p.is_absolute())
        .or_else(|| {
            home.filter(|p| p.is_absolute())
                .map(|p| p.join("AppData").join("Local"))
        })
        .ok_or_else(|| std::io::Error::other("Cannot find the Windows user data folder"))?
        .join("Odyssey");
    fs::create_dir_all(root.join("WebView2"))?;
    Ok(root)
}

fn migrate_controls(exe: &Path, profile: &Path) -> std::io::Result<()> {
    use std::io::{ErrorKind, Write};

    if profile.try_exists()? {
        return Ok(());
    }
    // Import only the previous app's profile. Never seed settings from a
    // bundled example or make changes to the installed copy.
    let bytes = match fs::read(exe.join("controls.json")) {
        Ok(data) => data,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e),
    };
    match fs::File::create_new(profile) {
        Ok(mut file) => file.write_all(&bytes),
        Err(e) if e.kind() == ErrorKind::AlreadyExists => Ok(()),
        Err(e) => Err(e),
    }
}

fn model_directory(exe: &Path) -> PathBuf {
    let home = env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .map(PathBuf::from)
        .unwrap_or_default();
    let mut args = env::args_os();
    if args.any(|a| a == "--models")
        && let Some(path) = args.next()
    {
        return path.into();
    }
    if let Some(path) = env::var_os("ODYSSEY_MODELS") {
        return path.into();
    }
    [
        exe.join("SCmodels"),
        home.join("Developer/SCmodels"),
        PathBuf::from("SCmodels"),
    ]
    .into_iter()
    .find(|p| p.is_dir())
    .unwrap_or_else(|| exe.join("SCmodels"))
}

fn discover(root: &Path) -> Models {
    fs::read_dir(root)
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            let entry = entry.ok()?;
            let path = entry.path();
            if !entry.file_type().ok()?.is_file() || !path.extension()?.eq_ignore_ascii_case("glb")
            {
                return None;
            }
            let id = path.file_stem()?.to_str()?.to_lowercase();
            (!id.is_empty()
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'))
            .then_some((id, path))
        })
        .collect()
}

// The webview sees only bundled UI files and the GLBs indexed on startup.
// No filesystem paths or network listener are exposed to the renderer.
fn resource(path: &str, models: &Models) -> Response<Cow<'static, [u8]>> {
    let mut response = Response::builder()
        .header("Access-Control-Allow-Origin", "*")
        .header("Cache-Control", "no-store")
        .header("X-Content-Type-Options", "nosniff");
    let (mime, data): (_, Cow<'static, [u8]>) = match path {
        "/" | "/index.html" => (
            "text/html; charset=utf-8",
            Cow::Borrowed(include_bytes!("../web/index.html")),
        ),
        "/bundle.js" => (
            "text/javascript",
            Cow::Borrowed(include_bytes!("../web/bundle.js")),
        ),
        "/style.css" => (
            "text/css",
            Cow::Borrowed(include_bytes!("../web/style.css")),
        ),
        "/systems.css" => (
            "text/css",
            Cow::Borrowed(include_bytes!("../web/systems.css")),
        ),
        "/landing.css" => (
            "text/css",
            Cow::Borrowed(include_bytes!("../web/landing.css")),
        ),
        "/flight.css" => (
            "text/css",
            Cow::Borrowed(include_bytes!("../web/flight.css")),
        ),
        "/recorder.css" => (
            "text/css",
            Cow::Borrowed(include_bytes!("../web/recorder.css")),
        ),
        "/models.json" => (
            "application/json",
            Cow::Owned(serde_json::to_vec(&models.keys().collect::<Vec<_>>()).unwrap()),
        ),
        _ => {
            let bytes = path
                .strip_prefix("/models/")
                .and_then(|s| s.strip_suffix(".glb"))
                .and_then(|id| models.get(id))
                .and_then(|p| fs::read(p).ok());
            match bytes {
                Some(bytes) => ("model/gltf-binary", Cow::Owned(bytes)),
                None => {
                    response = response.status(404);
                    ("text/plain", Cow::Borrowed(b"Not found"))
                }
            }
        }
    };
    response.header("Content-Type", mime).body(data).unwrap()
}

#[derive(Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
enum Command {
    Ready,
    #[serde(skip)]
    FrameReady,
    Connect {
        passphrase: String,
        port: u16,
        #[serde(default)]
        remember: bool,
    },
    Forget,
    SaveSettings {
        settings: Value,
    },
    Demo,
    Enable {
        enabled: bool,
        session: u64,
    },
    Trigger {
        name: String,
        keyboard: bool,
        hold_ms: Option<u32>,
        session: u64,
    },
    SaveKeys {
        settings: Value,
    },
    Displays,
    #[cfg(windows)]
    #[serde(skip)]
    DisplayChanged,
    #[cfg(windows)]
    PinDisplay {
        id: String,
    },
    #[cfg(windows)]
    DisplayMouse {
        enabled: bool,
    },
    #[cfg(windows)]
    DisplayCursor {
        enabled: bool,
    },
    #[cfg(windows)]
    DisplayHideArrow {
        enabled: bool,
    },
    #[cfg(windows)]
    ReleaseCursor,
    #[cfg(windows)]
    #[serde(skip)]
    NativeTouch(touch::Input),
    #[cfg(windows)]
    GuardMouse,
    Fullscreen,
    Exit,
}

fn emit(view: &WebView, event: &str, data: Value) {
    let _ = view.evaluate_script(&format!("window.odyssey?.('{event}',{data})"));
}

fn main() -> std::process::ExitCode {
    #[cfg(windows)]
    if env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--cursor-guard")) {
        return cursor::guard_main();
    }
    if let Err(error) = launch() {
        eprintln!("Odyssey could not start: {error}");
        // Release builds on Windows have no attached console.
        #[cfg(windows)]
        {
            use windows_sys::Win32::UI::WindowsAndMessaging::{MB_ICONERROR, MB_OK, MessageBoxW};
            let text: Vec<u16> = format!("Odyssey could not start.\n\n{error}\0")
                .encode_utf16()
                .collect();
            let title: Vec<u16> = "Odyssey\0".encode_utf16().collect();
            // SAFETY: Both UTF-16 buffers remain valid until the dialog closes.
            unsafe {
                MessageBoxW(
                    std::ptr::null_mut(),
                    text.as_ptr(),
                    title.as_ptr(),
                    MB_OK | MB_ICONERROR,
                );
            }
        }
        return std::process::ExitCode::FAILURE;
    }
    std::process::ExitCode::SUCCESS
}

// Tao 0.38 on Windows calls force_window_active for initial fullscreen,
// even with focused=false. A monitor-sized undecorated client avoids this.
// A pin starts hidden until Displays has located its physical target.
fn nonactivating_display(
    builder: WindowBuilder,
    area: Option<(PhysicalPosition<i32>, PhysicalSize<u32>)>,
) -> WindowBuilder {
    let builder = builder
        .with_focused(false)
        .with_decorations(false)
        .with_resizable(false);
    match area {
        Some((position, size)) => builder.with_position(position).with_inner_size(size),
        None => builder.with_visible(false),
    }
}

fn launch() -> Result<(), Box<dyn std::error::Error>> {
    let exe = env::current_exe()?.parent().unwrap().to_owned();
    let dir = model_directory(&exe);
    let models = Arc::new(discover(&dir));
    let data_dir = if cfg!(windows) {
        windows_data_dir(
            env::var_os("LOCALAPPDATA").map(PathBuf::from),
            env::var_os("USERPROFILE").map(PathBuf::from),
        )
        .map_err(|e| format!("Check write access to %LOCALAPPDATA%\\Odyssey.\n{e}"))?
    } else if cfg!(target_os = "macos") {
        let path = PathBuf::from(env::var_os("HOME").ok_or("Missing home folder")?)
            .join("Library/Application Support/Odyssey");
        fs::create_dir_all(&path)?;
        path
    } else {
        let path = env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
            .or_else(|| env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
            .ok_or("Missing user configuration folder")?
            .join("Odyssey");
        fs::create_dir_all(&path)?;
        path
    };
    let mut user = profile::Profile::load(&data_dir);
    let profile = data_dir.join("controls.json");
    let migration = if cfg!(windows) {
        migrate_controls(&exe, &profile).map_err(|e| format!("Could not import controls.json: {e}"))
    } else {
        Ok(())
    };
    let (mut controls, config_error) =
        match migration.and_then(|()| controls::Controls::load(&profile)) {
            Ok(c) => (c, None),
            Err(e) => (controls::Controls::default(), Some(e)),
        };
    let event_loop = EventLoopBuilder::<Command>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    let ui = proxy.clone();
    let windowed_size = LogicalSize::new(1536., 432.);
    let mut builder = WindowBuilder::new()
        .with_title(concat!(
            "Odyssey ",
            env!("CARGO_PKG_VERSION"),
            "  /  Flight displays"
        ))
        .with_inner_size(windowed_size)
        .with_min_inner_size(LogicalSize::new(890., 250.));
    #[cfg(windows)]
    {
        use tao::{platform::windows::WindowBuilderExtWindows, window::Icon};
        const RGBA: &[u8; 64 * 64 * 4] = include_bytes!("../assets/odyssey.rgba");
        let icon = Icon::from_rgba(RGBA.to_vec(), 64, 64).ok();
        builder = builder
            .with_window_icon(icon.clone())
            .with_taskbar_icon(icon);
    }
    let windowed = env::args_os().any(|a| a == "--windowed");
    let background = env::args_os().any(|a| a == "--background");
    if background {
        builder = builder.with_focused(false);
    }
    #[cfg(windows)]
    let mut displays = display::Displays::load(&data_dir, windowed);
    #[cfg(windows)]
    let pinned = displays.locked();
    #[cfg(not(windows))]
    let pinned = false;
    #[cfg(windows)]
    if pinned {
        builder = nonactivating_display(builder, None);
    }
    if !windowed
        && !pinned
        && let Some(edge) = event_loop
            .available_monitors()
            .find(|m| m.size().width == 2560 && m.size().height == 720)
    {
        builder = if cfg!(windows) && background {
            nonactivating_display(builder, Some((edge.position(), edge.size())))
        } else {
            builder
                .with_position(edge.position())
                .with_fullscreen(Some(Fullscreen::Borderless(Some(edge))))
        };
    }
    let window = builder.build(&event_loop)?;
    #[cfg(windows)]
    let focus_available = {
        use tao::platform::windows::WindowExtWindows;
        controls.attach_window(window.hwnd())
    };
    #[cfg(not(windows))]
    let focus_available = true;
    #[cfg(windows)]
    displays.attach(&window, ui.clone());
    #[cfg(windows)]
    let mut context = wry::WebContext::new(Some(data_dir.join("WebView2")));
    #[cfg(windows)]
    let web_builder = WebViewBuilder::new_with_web_context(&mut context);
    #[cfg(not(windows))]
    let web_builder = WebViewBuilder::new();
    let web = web_builder
        .with_focused(!pinned && !background)
        .with_asynchronous_custom_protocol("odyssey".into(), move |_, request, responder| {
            if request.uri().path().starts_with("/models/") {
                // A ship swap may read tens of MB. Keep the UI and telemetry pump responsive.
                let catalog = Arc::clone(&models);
                std::thread::spawn(move || {
                    responder.respond(resource(request.uri().path(), &catalog))
                });
            } else {
                responder.respond(resource(request.uri().path(), &models));
            }
        })
        .with_navigation_handler(|url| {
            matches!(
                url.trim_end_matches('/'),
                "odyssey://localhost" | "http://odyssey.localhost" | "https://odyssey.localhost"
            )
        })
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
        .with_ipc_handler(move |request| {
            if let Ok(command) = serde_json::from_str::<Command>(request.body()) {
                let _ = proxy.send_event(command);
            }
        })
        .with_devtools(false)
        .with_url("odyssey://localhost/")
        .build(&window)
        .map_err(|e| if cfg!(windows) {
            format!("Check the Microsoft Edge WebView2 Runtime and %LOCALAPPDATA%\\Odyssey\\WebView2.\n{e}")
        } else {
            e.to_string()
        })?;

    #[cfg(windows)]
    let mut touch = {
        use tao::platform::windows::WindowExtWindows;
        touch::Layer::create(window.hwnd(), ui.clone())
    };
    #[cfg(windows)]
    let focus_available = focus_available && touch.is_some();
    let mut link: Option<telemetry::Link> = None;
    let mut skip_startup = env::args_os().any(|arg| arg == "--demo");
    let start_link = move |secret, port| {
        let wake = ui.clone();
        telemetry::start(secret, port, move || {
            let _ = wake.send_event(Command::FrameReady);
        })
    };
    event_loop.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        match event {
            #[cfg(windows)]
            Event::WindowEvent {
                event:
                    WindowEvent::Moved(_)
                    | WindowEvent::Resized(_)
                    | WindowEvent::ScaleFactorChanged { .. },
                ..
            } => {
                displays.moved(&window);
                if let Some(layer) = &mut touch {
                    layer.refresh();
                }
            }
            #[cfg(windows)]
            Event::WindowEvent {
                event: WindowEvent::Focused(_),
                ..
            } => {
                if let Some(layer) = &mut touch {
                    layer.refresh();
                }
            }
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            }
            | Event::UserEvent(Command::Exit) => {
                *flow = ControlFlow::Exit;
            }
            Event::UserEvent(cmd) => match cmd {
                Command::Ready => {
                    let saved = user.startup(skip_startup);
                    skip_startup = true;
                    emit(
                        &web,
                        "init",
                        json!({
                            "keyConfig": controls.settings(), "configError": config_error,
                            "folder": dir.to_string_lossy(), "windows": cfg!(windows),
                            "focusAvailable": focus_available,
                            "autoConnect": saved.is_some(),
                            "profile": user.snapshot(),
                        }),
                    );
                    link = saved.map(|secret| start_link(secret, user.port()));
                    #[cfg(windows)]
                    emit(&web, "displays", displays.state());
                }
                Command::Displays => {
                    #[cfg(windows)]
                    {
                        displays.refresh(&window);
                        emit(&web, "displays", displays.state());
                    }
                    #[cfg(not(windows))]
                    emit(
                        &web,
                        "displays",
                        json!({
                            "supported": false, "items": [], "pinned": "",
                            "parked": false, "bypassed": false, "mouse": true,
                        }),
                    );
                }
                #[cfg(windows)]
                Command::DisplayChanged => displays.schedule(),
                #[cfg(windows)]
                Command::PinDisplay { id } => {
                    if let Err(err) = displays.choose(&window, id) {
                        emit(&web, "notice", json!(err));
                    }
                    emit(&web, "displays", displays.state());
                }
                #[cfg(windows)]
                Command::DisplayMouse { enabled } => {
                    if let Err(err) = displays.set_pointer(Some(enabled), None, None) {
                        emit(&web, "notice", json!(err));
                    }
                    emit(&web, "displays", displays.state());
                }
                #[cfg(windows)]
                Command::DisplayCursor { enabled } => {
                    if let Err(err) = displays.set_pointer(None, Some(enabled), None) {
                        emit(&web, "notice", json!(err));
                    }
                    emit(&web, "displays", displays.state());
                }
                #[cfg(windows)]
                Command::DisplayHideArrow { enabled } => {
                    if let Err(err) = displays.set_pointer(None, None, Some(enabled)) {
                        emit(&web, "notice", json!(err));
                    }
                    emit(&web, "displays", displays.state());
                }
                #[cfg(windows)]
                Command::ReleaseCursor => {
                    if displays.hide_arrow()
                        && let Some(layer) = &mut touch
                    {
                        layer.release_cursor(&web);
                    }
                }
                #[cfg(windows)]
                Command::NativeTouch(input) => {
                    if let Some(layer) = &mut touch {
                        layer.input(&web, input, || {
                            link.as_ref().is_some_and(telemetry::Link::flight_active)
                                && displays.guard_mouse(&window)
                        });
                    }
                }
                #[cfg(windows)]
                Command::GuardMouse => {
                    if link.as_ref().is_some_and(telemetry::Link::flight_active) {
                        displays.guard_mouse(&window);
                    }
                }
                Command::Connect {
                    passphrase,
                    port,
                    remember,
                } => {
                    link = None;
                    match user.connect(port, &passphrase, remember) {
                        Ok(secret) => link = Some(start_link(secret, port)),
                        Err(message) => emit(
                            &web,
                            "packet",
                            json!({
                                "session": 0, "status": "error", "message": message,
                                "frame": null, "actions": [], "enabled": false,
                                "canArm": false, "canSend": false, "sdkStatus": message
                            }),
                        ),
                    }
                    emit(&web, "profile", user.snapshot());
                }
                Command::Forget => {
                    if let Err(message) = user.forget() {
                        emit(&web, "notice", json!(message));
                    }
                    emit(&web, "profile", user.snapshot());
                }
                Command::SaveSettings { settings } => {
                    if let Err(message) = user.save(settings) {
                        emit(&web, "notice", json!(message));
                    }
                    emit(&web, "profile", user.snapshot());
                }
                Command::FrameReady => {
                    if let Some(packet) = link.as_ref().and_then(telemetry::Link::take_update) {
                        emit(&web, "packet", packet);
                    }
                }
                Command::SaveKeys { settings } => match controls.save(&profile, settings) {
                    Ok(()) => emit(&web, "keys", controls.settings()),
                    Err(msg) => emit(&web, "key_error", json!(msg)),
                },
                Command::Demo => link = None,
                Command::Enable { enabled, session } => {
                    let armed = link.as_ref().is_some_and(|l| l.enable(session, enabled));
                    emit(&web, "enabled", json!(armed));
                }
                Command::Trigger {
                    name,
                    keyboard,
                    hold_ms,
                    session,
                } => {
                    let result = match &link {
                        Some(l) if l.active_session() == Some(session) => {
                            #[cfg(windows)]
                            if cursor::menu_command(&name)
                                && let Some(layer) = &mut touch
                            {
                                layer.menu_opening();
                            }
                            if keyboard {
                                controls.trigger(&name)
                            } else if let Some(ms) = hold_ms {
                                l.trigger_held(&name, ms)
                            } else {
                                l.trigger(&name)
                            }
                        }
                        _ => Err("Live controls disabled".to_owned()),
                    };
                    if let Err(message) = result {
                        emit(&web, "notice", json!(message));
                    } else if keyboard {
                        emit(&web, "notice", json!("Shortcut sent"));
                    }
                }
                #[cfg(windows)]
                Command::Fullscreen if displays.locked() => {
                    emit(
                        &web,
                        "notice",
                        json!("Unlock the display in Settings first"),
                    );
                }
                #[cfg(windows)]
                Command::Fullscreen
                    if background && window.fullscreen().is_none() && !window.is_decorated() =>
                {
                    // The automatic Edge filled the monitor without entering
                    // Tao fullscreen. The first F11 should still restore it.
                    window.set_decorations(true);
                    window.set_resizable(true);
                    window.set_inner_size(windowed_size);
                }
                Command::Fullscreen => {
                    window.set_fullscreen(if window.fullscreen().is_some() {
                        None
                    } else {
                        Some(Fullscreen::Borderless(window.current_monitor()))
                    });
                }
                Command::Exit => unreachable!(),
            },
            _ => {}
        }
        #[cfg(windows)]
        if !matches!(*flow, ControlFlow::Exit) {
            if displays.wait(&window, flow) {
                emit(&web, "displays", displays.state());
                if let Some(layer) = &mut touch {
                    layer.refresh();
                }
            }
            if let Some(layer) = &mut touch {
                layer.wait(
                    &web,
                    controls.keep_game_focused(),
                    cursor::Mode::select(
                        displays.cursor_recovery(),
                        displays.hide_arrow(),
                        link.as_ref().and_then(telemetry::Link::active_session),
                    ),
                    flow,
                );
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn background_edge_and_pinned_startup_avoid_tao_fullscreen_activation() {
        let position = PhysicalPosition::new(-2560, 140);
        let size = PhysicalSize::new(2560, 720);
        let auto = nonactivating_display(WindowBuilder::new(), Some((position, size))).window;
        assert!(auto.visible);
        assert_eq!(auto.position, Some(position.into()));
        assert_eq!(auto.inner_size, Some(size.into()));
        let pinned = nonactivating_display(WindowBuilder::new(), None).window;
        assert!(!pinned.visible);
        for attributes in [auto, pinned] {
            assert!(attributes.fullscreen.is_none());
            assert!(!attributes.focused);
            assert!(attributes.focusable);
            assert!(!attributes.decorations);
            assert!(!attributes.resizable);
        }
    }

    #[test]
    fn windows_storage_is_per_user_and_imports_legacy_controls_once() {
        let root = env::temp_dir().join(format!("odyssey-migration-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let exe = root.join("Program Files/Odyssey");
        fs::create_dir_all(&exe).unwrap();
        let local = root.join("Local");
        let data = windows_data_dir(Some(local.clone()), Some(root.clone())).unwrap();
        assert_eq!(data, local.join("Odyssey"));
        assert!(data.join("WebView2").is_dir());
        assert!(!exe.join("odyssey.exe.WebView2").exists());
        let profile = data.join("controls.json");
        let legacy = exe.join("controls.json");
        fs::write(exe.join("controls.example.json"), "{}").unwrap();
        migrate_controls(&exe, &profile).unwrap();
        assert!(!profile.exists());
        let original =
            r#"{"enabled":false,"restore_focus":false,"bindings":{"gear":"Alt+N","doors":""}}"#;
        fs::write(&legacy, original).unwrap();
        migrate_controls(&exe, &profile).unwrap();
        assert_eq!(fs::read_to_string(&profile).unwrap(), original);
        let mut c = controls::Controls::load(&profile).unwrap();
        assert_eq!(c.settings()["enabled"], false);
        assert_eq!(c.settings()["bindings"]["gear"], "Alt+N");
        c.save(&profile, json!({"bindings":{"gear":"Ctrl+N"}}))
            .unwrap();
        migrate_controls(&exe, &profile).unwrap();
        let latest = controls::Controls::load(&profile).unwrap();
        assert_eq!(latest.settings()["bindings"]["gear"], "Ctrl+N");
        assert_eq!(fs::read_to_string(legacy).unwrap(), original);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn windows_storage_never_falls_back_to_the_executable_directory() {
        let home = env::temp_dir().join(format!("odyssey-user-profile-{}", std::process::id()));
        fs::create_dir(&home).unwrap();
        let data = windows_data_dir(Some(PathBuf::from(".")), Some(home.clone())).unwrap();
        assert_eq!(data, home.join("AppData").join("Local").join("Odyssey"));
        assert!(data.join("WebView2").is_dir());
        assert!(windows_data_dir(None, None).is_err());
        fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn enable_and_trigger_require_a_session() {
        assert!(serde_json::from_str::<Command>(r#"{"cmd":"enable","enabled":true}"#).is_err());
        assert!(
            serde_json::from_str::<Command>(r#"{"cmd":"trigger","name":"gear","keyboard":true}"#)
                .is_err()
        );
    }
    #[test]
    fn serve_only_registered_models() {
        let models = Models::new();
        assert_eq!(resource("/models/../../Cargo.toml", &models).status(), 404);
        assert_eq!(resource("/models/unregistered.glb", &models).status(), 404);
        assert_eq!(resource("/models.json", &models).body().as_ref(), b"[]");
    }
    #[test]
    fn port_validation() {
        assert!(
            serde_json::from_str::<Command>(r#"{"cmd":"connect","passphrase":"x","port":65536}"#)
                .is_err()
        );
    }
}
