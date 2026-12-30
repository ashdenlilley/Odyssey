//! The SDK task holds one current view. Wake the UI on changes, never on a
//! polling interval. Neither a telemetry frame nor a display wake sends input.

mod frame;

use sc_telemetry_client::{self as sdk, ConnectionStatus, Dial, Passphrase};
use sc_telemetry_proto::v1::{
    ActorCrewRole, ActorOperatorMode, GameState, TelemetryStreamResponse,
    TriggerGameActionStatus as ActionStatus, game_event::GameEventType,
};
use serde_json::{Value, json};
use std::{
    cell::Cell,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};
use tokio::sync::{mpsc, watch};

const STALE: Duration = Duration::from_secs(2);
const CONNECTING: &str = "Connecting to Star Citizen";
const FROZEN: &str = "Telemetry frozen. Waiting for a new frame.";
// A queued webview message from a previous Connect must never match a new Link.
static NEXT_SESSION: AtomicU64 = AtomicU64::new(1);

pub struct Link {
    view: watch::Receiver<View>,
    commands: mpsc::Sender<Tap>,
    pending: Arc<AtomicBool>,
    delivered: Cell<Option<(u64, u64)>>,
    sdk_actions: Cell<bool>,
    armed: Arc<AtomicU64>,
}

struct Publisher {
    armed: Arc<AtomicU64>,
    state: watch::Sender<View>,
    pending: Arc<AtomicBool>,
    wake: Box<dyn Fn() + Send>,
}

impl Publisher {
    // Set the pending bit under the watch write lock. take_update clears it
    // under the matching read lock. Call the OS proxy after releasing the lock.
    fn update(&self, change: impl FnOnce(&mut View)) {
        let mut notify = false;
        self.state.send_modify(|view| {
            notify = !self.pending.swap(true, Ordering::Relaxed);
            // No pending wake means the preceding batch was already drained.
            // Only the newest life transition within this batch may survive.
            if notify {
                view.pending_life = None;
            }
            change(view);
        });
        if notify {
            (self.wake)();
        }
    }

    // A stale or replaced stream invalidates in-flight controls, even if the
    // UI was blocked long enough to miss the intermediate disconnect.
    fn reset(&self, mut next: View) {
        self.update(|view| {
            next.session = NEXT_SESSION.fetch_add(1, Ordering::Relaxed);
            *view = next;
        });
    }
}

struct Tap {
    context: (u64, u64),
    name: String,
    hold_ms: Option<u32>,
    at: Instant,
}

// A connected SDK stream also carries the main menu and loading screens.
// Use the typed SDK state, never the UI's station or a cached vehicle frame.
#[derive(Clone, Copy, PartialEq)]
enum Play {
    Inactive,
    Suspended,
    OnFoot,
    Vehicle,
}

impl Play {
    fn from_frame(frame: &TelemetryStreamResponse) -> Self {
        match frame.game.as_ref() {
            Some(game) if game.state() == GameState::InGame => {
                if game.menu_open {
                    Self::Suspended
                } else if frame.turret.is_some()
                    || frame.vehicle.as_ref().is_some_and(|v| v.state.is_some())
                    || frame
                        .actor
                        .as_ref()
                        .and_then(|a| a.state.as_ref())
                        .is_some_and(|a| {
                            a.crew_role() == ActorCrewRole::Gunner
                                || a.operator_mode() == ActorOperatorMode::Turret
                        })
                {
                    Self::Vehicle
                } else if frame.actor.is_some() {
                    Self::OnFoot
                } else {
                    Self::Suspended
                }
            }
            _ => Self::Inactive,
        }
    }
}

struct View {
    // A fresh session invalidates queued WebView input at every game boundary.
    session: u64,
    // Seat changes and pause transitions invalidate pending input without
    // ending the current recording or changing the player's SDK preference.
    controls_since: u64,
    status: &'static str,
    message: &'static str,
    frame: Value,
    actions: Value,
    result: Value,
    updated: Option<Instant>,
    play: Play,
    pending_life: Option<(u64, &'static str, Instant)>,
}

impl View {
    fn new(status: &'static str, message: &'static str) -> Self {
        Self {
            session: 0,
            controls_since: 0,
            status,
            message,
            frame: Value::Null,
            actions: json!([]),
            result: Value::Null,
            updated: None,
            play: Play::Inactive,
            pending_life: None,
        }
    }

    fn context(&self) -> (u64, u64) {
        (self.session, self.controls_since)
    }

    fn observe_controls(&mut self, frame: &Value, play: Play, sequence: u64) {
        let last = &self.frame["actor"]["state"];
        let actor = &frame["actor"]["state"];
        if self.play != play
            || last["crew_role"] != actor["crew_role"]
            || last["seat_name"] != actor["seat_name"]
            || (last["operator_mode"] == "TURRET") != (actor["operator_mode"] == "TURRET")
            || self.frame["turret"].is_null() != frame["turret"].is_null()
            || self.frame["vehicle"]["state"]["class_name"]
                != frame["vehicle"]["state"]["class_name"]
        {
            self.controls_since = sequence;
            self.result = Value::Null;
        }
    }

    fn observe_life(
        &mut self,
        frame: &TelemetryStreamResponse,
        play: Play,
        sequence: u64,
        at: Instant,
    ) {
        if play != Play::OnFoot
            || frame
                .actor
                .as_ref()
                .and_then(|actor| actor.state.as_ref())
                .is_some_and(|state| state.crew_role() == ActorCrewRole::Pilot)
        {
            self.pending_life = None;
            return;
        }
        let Some(events) = &frame.events else { return };
        let event = events.events.iter().rev().find_map(|e| match e.r#type() {
            GameEventType::ActorDowned => Some("ACTOR_DOWNED"),
            GameEventType::ActorDead => Some("ACTOR_DEAD"),
            GameEventType::ActorSpawn => Some("ACTOR_SPAWN"),
            GameEventType::ActorRespawn => Some("ACTOR_RESPAWN"),
            _ => None,
        });
        if let Some(kind) = event {
            self.pending_life = Some((sequence, kind, at));
        }
    }

    fn stale(&self) -> bool {
        self.updated.is_some_and(|time| time.elapsed() >= STALE)
    }

    fn fresh(&self) -> bool {
        self.status == "connected" && self.updated.is_some() && !self.stale()
    }

    fn active(&self) -> bool {
        self.fresh() && matches!(self.play, Play::OnFoot | Play::Vehicle)
    }

    fn power_ready(&self) -> bool {
        let actor = &self.frame["actor"]["state"];
        self.fresh()
            && self.play == Play::Vehicle
            && self.frame["vehicle"]["state"].is_object()
            && self.frame["turret"].is_null()
            && actor["crew_role"] != "GUNNER"
            && actor["operator_mode"] != "TURRET"
    }

    fn can_arm(&self) -> bool {
        self.fresh() && self.actions.as_array().is_some_and(|a| !a.is_empty())
    }

    fn enabled(&self, armed: &AtomicU64) -> bool {
        self.session != 0 && self.session == armed.load(Ordering::Relaxed) && self.can_arm()
    }

    fn sdk_status(&self) -> &'static str {
        if !self.fresh() {
            return self.message;
        }
        if !self.can_arm() {
            return "No SDK actions advertised. Check Game Telemetry Actions and reconnect.";
        }
        match self.play {
            Play::Inactive => "Waiting for a game session",
            Play::Suspended if self.frame["game"]["menu_open"] == true => {
                "Close the game menu to send commands"
            }
            Play::Suspended => "Waiting for a player or seat",
            _ => "SDK actions available",
        }
    }

    fn allows(&self, armed: &AtomicU64, name: &str, hold_ms: Option<u32>) -> bool {
        self.active()
            && self.enabled(armed)
            && self.actions.as_array().is_some_and(|actions| {
                actions.iter().any(|action| {
                    action["name"] == name && (hold_ms.is_none() || action["holdable"] == true)
                })
            })
    }
}

impl Link {
    /// Drain the newest view. Repeated wake events and old links cannot replay
    /// frames. The allowlist is constant during a session, so send it once.
    pub fn take_update(&self) -> Option<Value> {
        let current = self.view.borrow();
        if !self.pending.swap(false, Ordering::Relaxed) {
            return None;
        }
        let frozen;
        let view = if current.stale() {
            frozen = View::new("disconnected", FROZEN);
            &frozen
        } else {
            &current
        };
        let live = (view.status == "connected").then_some(current.context());
        let previous = self.delivered.replace(live);
        // The preference survives reconnects. Authority is issued only when
        // the UI receives the new session and its SDK action list.
        let send_actions = live.is_none() || previous.map(|p| p.0) != Some(current.session);
        if send_actions {
            let arm = self.sdk_actions.get() && view.can_arm();
            self.armed
                .store(if arm { view.session } else { 0 }, Ordering::Relaxed);
        }
        let mut packet = json!({
            "session": current.session,
            "powerEpoch": current.controls_since,
            "status": view.status,
            "message": view.message,
            "enabled": view.enabled(&self.armed),
            "canArm": view.can_arm(),
            "canSend": view.active(),
            "sdkStatus": view.sdk_status(),
        });
        packet["frame"] = view.frame.clone();
        // Keep the SDK's raw events intact. Include a missed transition only
        // if a newer frame superseded it before this wake reached the UI.
        if let Some((sequence, kind, at)) = view.pending_life
            && view.frame["header"]["sequence"] != sequence
            && at.elapsed() < STALE
        {
            packet["frame"]["life_event"] = json!({"sequence": sequence, "type": kind});
        }
        packet["result"] = view.result.clone();
        if send_actions {
            packet["actions"] = view.actions.clone();
        }
        Some(packet)
    }

    /// Only accept preference edits from a delivered, eligible session.
    pub fn set_enabled(&self, session: u64, enabled: bool) -> bool {
        let view = self.view.borrow();
        if view.session != session
            || self.delivered.get() != Some(view.context())
            || !view.can_arm()
        {
            return false;
        }
        self.sdk_actions.set(enabled);
        self.armed
            .store(if enabled { session } else { 0 }, Ordering::Relaxed);
        true
    }

    pub fn active_session(&self) -> Option<u64> {
        let view = self.view.borrow();
        (self.delivered.get() == Some(view.context()) && view.active()).then_some(view.session)
    }

    // A seat change can keep the SDK session alive. Bind both the original
    // tap and any subsequent hold to the exact cockpit the player touched.
    pub fn power_guard(
        &self,
        session: u64,
        epoch: u64,
    ) -> Option<impl Fn() -> bool + Send + 'static> {
        let context = (session, epoch);
        if self.delivered.get() != Some(context) {
            return None;
        }
        let state = self.view.clone();
        let current = move || {
            let view = state.borrow();
            view.context() == context && view.power_ready()
        };
        current().then_some(current)
    }

    #[cfg(test)]
    pub fn flight_active(&self) -> bool {
        let view = self.view.borrow();
        self.delivered.get() == Some(view.context()) && view.active() && view.play == Play::Vehicle
    }

    /// The RPC runs on the SDK thread and posts its own wake for feedback.
    pub fn trigger(&self, name: &str) -> Result<(), String> {
        self.request(name, None)
    }

    pub fn trigger_held(&self, name: &str, hold_ms: u32) -> Result<(), String> {
        if !(1..=10_000).contains(&hold_ms) {
            return Err("Hold duration must be 1–10000 ms".into());
        }
        self.request(name, Some(hold_ms))
    }

    fn request(&self, name: &str, hold_ms: Option<u32>) -> Result<(), String> {
        let view = self.view.borrow();
        if self.delivered.get() != Some(view.context()) || !view.allows(&self.armed, name, hold_ms)
        {
            return Err("Action unavailable on this telemetry link".into());
        }
        self.commands
            .try_send(Tap {
                context: view.context(),
                name: name.into(),
                hold_ms,
                at: Instant::now(),
            })
            .map_err(|_| "Telemetry controls busy or disconnected".into())
    }
}

/// Start one session on the local gaming PC. Dropping the Link closes the
/// watch receiver, which cancels the SDK task and any outstanding RPC.
pub fn start(
    passphrase: Passphrase,
    port: u16,
    sdk_actions: bool,
    wake: impl Fn() + Send + 'static,
) -> Link {
    let (state, view) = watch::channel(View::new("connecting", CONNECTING));
    let (commands, requests) = mpsc::channel(1);
    let pending = Arc::new(AtomicBool::new(false));
    let armed = Arc::new(AtomicU64::new(0));
    let link = Link {
        armed: armed.clone(),
        view,
        commands,
        pending: pending.clone(),
        delivered: Cell::new(None),
        sdk_actions: Cell::new(sdk_actions),
    };
    let output = Publisher {
        armed,
        state,
        pending,
        wake: Box::new(wake),
    };
    let dial = Dial {
        addr: format!("127.0.0.1:{port}"),
        passphrase: Some(passphrase),
        after_rejection: false,
        fast_until: None,
    };
    std::thread::spawn(move || {
        let Ok(rt) = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
        else {
            output.reset(View::new("error", "Cannot start telemetry client"));
            return;
        };
        rt.block_on(async {
            let (senders, game) = sdk::channels();
            let task = sdk::stream::spawn(dial, senders);
            tokio::select! {
                biased;
                _ = output.state.closed() => {}
                _ = read_frames(&output, game.clone()) => {
                    output.reset(View::new("error", "Telemetry client stopped"));
                }
                _ = handle_taps(&output, game.channel, requests) => {}
            }
            task.abort();
        });
    });
    link
}

async fn read_frames(output: &Publisher, mut game: sdk::Receivers) {
    let mut sequence = None;
    let mut live = false;
    let expiry = tokio::time::sleep(STALE);
    tokio::pin!(expiry);
    loop {
        tokio::select! {
            biased;
            change = game.status.changed() => {
                if change.is_err() { return; }
                sequence = None;
                live = false;
                let next = match &*game.status.borrow_and_update() {
                    ConnectionStatus::Unauthenticated => View::new("error", "Game Telemetry Passphrase rejected"),
                    ConnectionStatus::Disconnected { .. } | ConnectionStatus::Stale =>
                        View::new("disconnected", "Game unavailable. Retrying."),
                    ConnectionStatus::Connecting => View::new("connecting", CONNECTING),
                    ConnectionStatus::Connected => View::new("connecting", "Waiting for first frame"),
                };
                output.reset(next);
            }
            // The one-shot also wakes the UI on a completely silent stream.
            // Keep sequence: repeats of the last frame cannot revive controls.
            _ = &mut expiry, if live => {
                live = false;
                output.reset(View::new("disconnected", FROZEN));
            }
            change = game.frames.changed() => {
                if change.is_err() { return; }
                let current = game.frames.borrow_and_update();
                let Some(frame) = current.as_ref() else {continue};
                let Some(header) = &frame.header else {continue};
                if sequence.is_some_and(|previous| header.sequence <= previous) { continue; }
                sequence = Some(header.sequence);
                let now = Instant::now();
                expiry.as_mut().reset((now + STALE).into());
                let play = Play::from_frame(frame);
                let rendered = frame::to_json(frame, &game.contract.borrow());
                let actions = (!live).then(|| Value::Array(game.actions.borrow().iter()
                    .flat_map(|list| list.iter())
                    .filter(|a| !matches!(a.action_name.as_str(),
                       "v_open_all_doors" | "v_close_all_doors" | "v_lock_all_doors" |
                       "v_unlock_all_doors" | "v_lock_all_ports" | "v_unlock_all_ports" |
                       "v_open_all_ports" | "v_close_all_ports"))
                    .map(|a| json!({"name": a.action_name, "category": a.category, "holdable": a.holdable}))
                    .collect()));
                output.update(|view| {
                    // Loading can end one game and start another without
                    // closing gRPC. Revoke old commands even if the UI misses
                    // every intermediate frame. Pause only suspends input.
                    if live && (view.play == Play::Inactive) != (play == Play::Inactive) {
                        view.session = NEXT_SESSION.fetch_add(1, Ordering::Relaxed);
                    }
                    if let Some(actions) = actions { view.actions = actions; }
                    view.observe_controls(&rendered, play, header.sequence);
                    view.observe_life(frame, play, header.sequence, now);
                    view.play = play;
                    view.frame = rendered;
                    view.updated = Some(now);
                    view.status = "connected";
                    view.message = "Live";
                });
                live = true;
            }
        }
    }
}

async fn handle_taps(
    output: &Publisher,
    channel: sdk::ChannelReceiver,
    mut requests: mpsc::Receiver<Tap>,
) {
    let mut id = 0u64;
    while let Some(tap) = requests.recv().await {
        let Some(link) = channel.borrow().clone() else {
            continue;
        };
        if output.state.borrow().context() != tap.context {
            continue;
        }
        // Never replay a stale tap after an RPC timeout or a session change.
        let (ok, message) = if tap.at.elapsed() > Duration::from_millis(250)
            || !output
                .state
                .borrow()
                .allows(&output.armed, &tap.name, tap.hold_ms)
        {
            (false, "Tap expired")
        } else {
            match sdk::trigger_game_action(&link, &tap.name, tap.hold_ms).await {
                Ok(ActionStatus::Ok) => (true, "Action accepted"),
                Ok(ActionStatus::UnknownAction) => (false, "Unknown action"),
                Ok(ActionStatus::MapInactive) => (false, "Unavailable in this mode"),
                Ok(ActionStatus::RateLimited) => (false, "Game rate limit"),
                Ok(ActionStatus::HoldNotAllowed) => (false, "Hold unavailable for this action"),
                Ok(ActionStatus::Filtered) => (false, "Blocked by game"),
                Ok(_) => (false, "Action rejected"),
                Err(_) => (false, "Check Game Telemetry Actions"),
            }
        };
        // Both publishers run in one select! on the same task. No await
        // separates this session check from the write.
        if output.state.borrow().context() == tap.context {
            id += 1;
            output.update(|view| {
                view.result = json!({"id": id, "name": tap.name, "ok": ok, "message": message});
            });
        }
    }
}

#[cfg(test)]
mod tests;
