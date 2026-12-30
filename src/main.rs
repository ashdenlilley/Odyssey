#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod controls;
#[cfg(any(windows, test))]
mod display;
#[cfg(any(windows, test))]
mod edge;
mod industry;
mod profile;
mod telemetry;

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

// Automatic discovery uses an independent, user-owned Windows library.
// An empty library must never hide an older portable collection.
fn library_or_legacy(library: PathBuf, legacy: impl IntoIterator<Item = PathBuf>) -> PathBuf {
    if !discover(&library).is_empty() {
        return library;
    }
    legacy
        .into_iter()
        .find(|p| !discover(p).is_empty())
        .unwrap_or(library)
}

fn model_directory(exe: &Path, profile: &Path) -> PathBuf {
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
    if cfg!(windows) {
        let library = profile.join("SCmodels");
        fs::create_dir_all(&library).ok();
        return library_or_legacy(
            library,
            [
                exe.join("SCmodels"),
                home.join("Developer/SCmodels"),
                PathBuf::from("SCmodels"),
            ],
        );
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
        "/instruments.css" => (
            "text/css",
            Cow::Borrowed(include_bytes!("../web/instruments.css")),
        ),
        "/industry.css" => (
            "text/css",
            Cow::Borrowed(include_bytes!("../web/industry.css")),
        ),
        "/showcase.css" => (
            "text/css",
            Cow::Borrowed(include_bytes!("../web/showcase.css")),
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
    IndustryRefresh,
    IndustryListings {
        item: u32,
    },
    #[serde(skip)]
    IndustryEvent(String),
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
    Trigger(Trigger),
    #[serde(skip)]
    PowerReleased(Result<(), String>),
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
    EdgePanel {
        open: bool,
    },
    #[cfg(windows)]
    TestEdge,
    #[cfg(windows)]
    SetEdge {
        enabled: bool,
    },
    #[cfg(windows)]
    #[serde(skip)]
    EdgeWake,
    Fullscreen,
    Exit,
}

#[derive(Deserialize)]
struct Trigger {
    name: String,
    keyboard: bool,
    hold_ms: Option<u32>,
    session: u64,
    #[serde(rename = "powerId")]
    power_id: Option<u32>,
    #[serde(rename = "powerEpoch")]
    power_epoch: Option<u64>,
}

impl Trigger {
    fn is_power(&self) -> bool {
        self.power_id.is_some()
            || self.power_epoch.is_some()
            || controls::PowerKey::for_action(&self.name).is_some()
    }

    fn power_key(&self) -> Result<(controls::PowerKey, u64), String> {
        if !self.keyboard || self.hold_ms.is_some() || self.power_id.is_none() {
            return Err("Invalid power shortcut".into());
        }
        let gesture = controls::PowerKey::for_action(&self.name).ok_or("Unknown power shortcut")?;
        Ok((gesture, self.power_epoch.ok_or("Missing cockpit context")?))
    }

    fn start_power(
        &self,
        controls: &controls::Controls,
        link: Option<&telemetry::Link>,
        wake: &tao::event_loop::EventLoopProxy<Command>,
    ) -> Result<Option<controls::PowerHold>, String> {
        let (gesture, epoch) = self.power_key()?;
        let live = link
            .and_then(|l| l.power_guard(self.session, epoch))
            .ok_or("Power requires an active cockpit")?;
        match gesture {
            controls::PowerKey::Tap => controls.trigger(&self.name).map(|()| None),
            controls::PowerKey::Hold => {
                let wake = wake.clone();
                controls
                    .hold_power(&self.name, live, move |result| {
                        let _ = wake.send_event(Command::PowerReleased(result));
                    })
                    .map(Some)
            }
        }
    }

    // A successful result means a complete Windows input chord. Only the
    // player or actual game telemetry can establish the resulting pip count.
    fn power_result(&self, result: Result<(), String>) -> Value {
        json!({
            "powerId": self.power_id,
            "session": self.session,
            "name": self.name,
            "ok": result.is_ok(),
            "error": result.err(),
        })
    }
}

fn emit(view: &WebView, event: &str, data: Value) {
    let _ = view.evaluate_script(&format!("window.odyssey?.('{event}',{data})"));
}

fn main() -> std::process::ExitCode {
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
    let dir = model_directory(&exe, &data_dir);
    let models = Arc::new(discover(&dir));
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
    displays.attach(&window, ui.clone());
    #[cfg(windows)]
    let mut context = wry::WebContext::new(Some(data_dir.join("WebView2")));
    #[cfg(windows)]
    let web_builder = {
        use wry::WebViewBuilderExtWindows;
        // F5 and Ctrl+R would reload the page, drop the telemetry link and show Demo.
        WebViewBuilder::new_with_web_context(&mut context).with_browser_accelerator_keys(false)
    };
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
    let mut direct = edge::Input::default();
    #[cfg(windows)]
    let edge_wake = ui.clone();
    #[cfg(windows)]
    let refresh_input = {
        let wake = ui.clone();
        move |direct: &mut edge::Input,
              displays: &display::Displays,
              window: &tao::window::Window,
              panel: Option<bool>,
              web: &WebView| {
            let wake = wake.clone();
            direct.sync(
                displays.selected_id(),
                displays.edge_bus(),
                displays.touch_ready(window),
                panel,
                move || {
                    let _ = wake.send_event(Command::EdgeWake);
                },
                &mut |event, data| emit(web, event, data),
            );
        }
    };
    let mut link: Option<telemetry::Link> = None;
    let industry_ui = ui.clone();
    let industry = industry::Industry::start(data_dir.join("Industry"), move |event, data| {
        // Serialize bulk responses off the UI thread. Only the native workers
        // create this command and choose its constant event name.
        let script = format!("window.odyssey?.('{event}',{data})");
        let _ = industry_ui.send_event(Command::IndustryEvent(script));
    });
    let mut holding: Option<(Trigger, controls::PowerHold)> = None;
    let power_wake = ui.clone();
    let mut skip_startup = env::args_os().any(|arg| arg == "--demo");
    let start_link = move |secret, port, sdk_actions| {
        let wake = ui.clone();
        telemetry::start(secret, port, sdk_actions, move || {
            let _ = wake.send_event(Command::FrameReady);
        })
    };
    event_loop.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        if matches!(
            event,
            Event::UserEvent(
                Command::Ready | Command::Connect { .. } | Command::Demo | Command::SaveKeys { .. }
            )
        ) && let Some((_, task)) = &holding
        {
            task.cancel();
        }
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
                direct.interrupt(&mut |event, data| emit(&web, event, data));
                refresh_input(&mut direct, &displays, &window, None, &web);
            }
            #[cfg(windows)]
            Event::WindowEvent {
                event: WindowEvent::Focused(_),
                ..
            } => {
                direct.interrupt(&mut |event, data| emit(&web, event, data));
                refresh_input(&mut direct, &displays, &window, None, &web);
            }
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            }
            | Event::UserEvent(Command::Exit)
            | Event::LoopDestroyed => {
                drop(holding.take());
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
                            "autoConnect": saved.is_some(),
                            "profile": user.snapshot(),
                        }),
                    );
                    link = saved.map(|secret| start_link(secret, user.port(), user.sdk_actions()));
                    if !industry.sync(industry::Sync::Ready) {
                        emit(
                            &web,
                            "industry",
                            json!({"state":"UNAVAILABLE","error":"Industry sync unavailable"}),
                        );
                    }
                    #[cfg(windows)]
                    {
                        emit(&web, "displays", displays.state());
                        refresh_input(&mut direct, &displays, &window, Some(false), &web);
                    }
                }
                Command::IndustryEvent(script) => {
                    let _ = web.evaluate_script(&script);
                }
                Command::IndustryRefresh => {
                    if !industry.sync(industry::Sync::Refresh) {
                        emit(
                            &web,
                            "industry",
                            json!({"error":"Industry refresh busy or unavailable"}),
                        );
                    }
                }
                Command::IndustryListings { item } => {
                    if !industry.inspect(item) {
                        emit(
                            &web,
                            "industry_listings",
                            json!({
                                "item":item,"listings":[],"updated":0,
                                "error":"UEX listings busy or unavailable"
                            }),
                        );
                    }
                }
                Command::Displays => {
                    #[cfg(windows)]
                    {
                        displays.refresh(&window);
                        emit(&web, "displays", displays.state());
                        refresh_input(&mut direct, &displays, &window, None, &web);
                    }
                    #[cfg(not(windows))]
                    emit(
                        &web,
                        "displays",
                        json!({
                            "supported": false, "items": [], "pinned": "",
                            "parked": false, "bypassed": false,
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
                    refresh_input(&mut direct, &displays, &window, None, &web);
                }
                #[cfg(windows)]
                Command::EdgePanel { open } => {
                    refresh_input(&mut direct, &displays, &window, Some(open), &web);
                }
                #[cfg(windows)]
                Command::TestEdge => {
                    refresh_input(&mut direct, &displays, &window, None, &web);
                    let proxy = edge_wake.clone();
                    direct.test(
                        move || {
                            let _ = proxy.send_event(Command::EdgeWake);
                        },
                        &mut |event, data| emit(&web, event, data),
                    );
                }
                #[cfg(windows)]
                Command::SetEdge { enabled } => {
                    refresh_input(&mut direct, &displays, &window, None, &web);
                    direct.select(enabled, |bus| displays.set_edge(bus), &mut |event, data| {
                        emit(&web, event, data)
                    });
                }
                #[cfg(windows)]
                Command::EdgeWake => {
                    direct.drain(displays.target(&window), &mut |event, data| {
                        emit(&web, event, data)
                    });
                }
                Command::Connect {
                    passphrase,
                    port,
                    remember,
                } => {
                    link = None;
                    match user.connect(port, &passphrase, remember) {
                        Ok(secret) => link = Some(start_link(secret, port, user.sdk_actions())),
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
                    if link
                        .as_ref()
                        .is_some_and(|l| l.set_enabled(session, enabled))
                    {
                        user.set_sdk_actions(enabled);
                        emit(&web, "enabled", json!(enabled));
                        emit(&web, "profile", user.snapshot());
                    }
                }
                Command::Trigger(request) if request.is_power() => {
                    let result = if holding.is_some() {
                        Err("Wait for the current power hold to finish".into())
                    } else {
                        request.start_power(&controls, link.as_ref(), &power_wake)
                    };
                    match result {
                        Ok(Some(task)) => holding = Some((request, task)),
                        other => emit(
                            &web,
                            "power_result",
                            request.power_result(other.map(|_| ())),
                        ),
                    }
                }
                Command::PowerReleased(result) => {
                    if let Some((request, _)) = holding.take() {
                        emit(&web, "power_result", request.power_result(result));
                    }
                }
                Command::Trigger(Trigger {
                    name,
                    keyboard,
                    hold_ms,
                    session,
                    ..
                }) => {
                    let result = match &link {
                        _ if keyboard && holding.is_some() => {
                            Err("Wait for the current power hold to finish".into())
                        }
                        Some(l) if l.active_session() == Some(session) => {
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
        if !matches!(*flow, ControlFlow::Exit) && displays.wait(&window, flow) {
            refresh_input(&mut direct, &displays, &window, None, &web);
            emit(&web, "displays", displays.state());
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
    #[cfg(windows)]
    fn edge_input_requires_explicit_selection_and_a_native_wake() {
        assert!(matches!(
            serde_json::from_str::<Command>(r#"{"cmd":"edge_panel","open":false}"#),
            Ok(Command::EdgePanel { open: false })
        ));
        assert!(matches!(
            serde_json::from_str::<Command>(r#"{"cmd":"set_edge","enabled":true}"#),
            Ok(Command::SetEdge { enabled: true })
        ));
        for invalid in [
            "edge_wake",
            "set_edge",
            "edge_panel",
            "display_pointer",
            "set_updd",
            "release_cursor",
            "guard_mouse",
        ] {
            assert!(serde_json::from_value::<Command>(json!({"cmd":invalid})).is_err());
        }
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
    fn power_shortcuts_require_an_id_and_cockpit_and_cannot_request_arbitrary_holds() {
        let data = json!({"cmd":"trigger","name":"weapons_min","keyboard":true,"powerId":1,
            "session":2,"powerEpoch":3});
        let parse = |v| match serde_json::from_value::<Command>(v).unwrap() {
            Command::Trigger(trigger) => trigger,
            _ => panic!("expected trigger"),
        };
        let request = parse(data.clone());
        assert!(request.is_power());
        assert_eq!(request.power_key(), Ok((controls::PowerKey::Hold, 3)));
        assert_eq!(
            request.power_result(Ok(())),
            json!({"powerId":1,"session":2,"name":"weapons_min","ok":true,"error":null})
        );
        let failed = request.power_result(Err("Focus lost".into()));
        assert_eq!(failed["ok"], false);
        assert_eq!(failed["error"], "Focus lost");
        for patch in [
            json!({"powerEpoch":null}),
            json!({"powerId":null}),
            json!({"keyboard":false}),
            json!({"hold_ms":10000}),
            json!({"name":"gear"}),
        ] {
            let mut bad = data.clone();
            bad.as_object_mut()
                .unwrap()
                .extend(patch.as_object().unwrap().clone());
            let rejected = parse(bad);
            assert!(rejected.is_power());
            assert!(rejected.power_key().is_err());
        }
        for id in [json!(-1), json!(1.5), json!("2"), json!(4294967296u64)] {
            let mut bad = data.clone();
            bad["powerId"] = id;
            assert!(serde_json::from_value::<Command>(bad).is_err());
        }
        assert!(serde_json::from_value::<Command>(json!({"cmd":"power_released"})).is_err());
        let regular = parse(json!({"cmd":"trigger","name":"gear","session":2,"keyboard":true}));
        assert!(!regular.is_power());
    }
    #[test]
    fn library_survives_installs_without_shadowing_legacy_when_empty() {
        let root = env::temp_dir().join(format!("odyssey-library-{}", std::process::id()));
        let lib = root.join("Odyssey/SCmodels");
        let old = root.join("Programs/0.6.3/SCmodels");
        fs::create_dir_all(&lib).unwrap();
        fs::create_dir_all(&old).unwrap();
        let select = || library_or_legacy(lib.clone(), [old.clone()]);
        assert_eq!(select(), lib);
        fs::write(old.join("aegis_idris-p.glb"), b"old").unwrap();
        fs::write(lib.join("README.txt"), b"").unwrap();
        assert_eq!(select(), old);
        fs::write(lib.join("aegis_idris-p.GLB"), b"new").unwrap();
        assert_eq!(select(), lib);
        fs::remove_dir_all(root.join("Programs")).unwrap();
        assert_eq!(
            fs::read(&discover(&select())["aegis_idris-p"]).unwrap(),
            b"new"
        );
        fs::remove_dir_all(root).unwrap();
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
