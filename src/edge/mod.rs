//! Edge Direct (beta). Process isolated USB contacts only after a timed test
//! on the selected display. The transport never injects Windows mouse events.
mod hid;
mod usbip;

use serde::Serialize;
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

const EXPIRED: &str = "Test ended. Touch returned to Windows.";
type Checked<T> = Result<T, &'static str>;
type Emit<'a> = &'a mut dyn FnMut(&str, Value);
type Points = Vec<(u32, f64, f64)>;

enum Update {
    Connected(String),
    Frame(Instant, Points),
    Failed(&'static str),
}

#[derive(Default)]
struct Session {
    deadline: Option<Instant>,
    stopped: bool,
    pending: Vec<Update>,
}

#[derive(Default)]
struct Lease(Mutex<Session>);
impl Lease {
    fn check(&self) -> Checked<()> {
        let mut s = self.0.lock().unwrap();
        if s.stopped || s.deadline.is_some_and(|d| Instant::now() >= d) {
            s.stopped = true;
            return Err(EXPIRED);
        }
        Ok(())
    }
    fn push(&self, item: Update, wake: &impl Fn()) {
        let mut s = self.0.lock().unwrap();
        let notify = s.pending.is_empty();
        if s.pending.len() >= 64 {
            // A stalled WebView must never replay a backlog of commands.
            s.pending.clear();
            s.stopped = true;
            s.pending
                .push(Update::Failed("Touch queue stalled. Release and retry."));
        } else {
            s.pending.push(item);
        }
        drop(s);
        if notify {
            wake()
        }
    }
}

struct Receiver(Arc<Lease>);
impl Drop for Receiver {
    fn drop(&mut self) {
        self.0.0.lock().unwrap().stopped = true
    }
}
impl Receiver {
    fn start(bus: Option<String>, notify: impl Fn() + Send + 'static) -> Checked<Self> {
        let lease = Arc::new(Lease::default());
        if bus.is_none() {
            lease.0.lock().unwrap().deadline = Some(Instant::now() + Duration::from_secs(30));
        }
        let worker = lease.clone();
        std::thread::Builder::new()
            .name("edge-direct".into())
            .spawn(move || {
                let result = usbip::run(
                    &worker,
                    3240,
                    bus.as_deref(),
                    |id| worker.push(Update::Connected(id), &notify),
                    |points| worker.push(Update::Frame(Instant::now(), points), &notify),
                );
                worker.0.lock().unwrap().stopped = true;
                worker.push(
                    Update::Failed(result.err().unwrap_or("Edge disconnected.")),
                    &notify,
                );
            })
            .map_err(|_| "Cannot start Edge Direct.")?;
        Ok(Self(lease))
    }
    fn keep(&self) -> bool {
        let mut s = self.0.0.lock().unwrap();
        if s.stopped || !s.deadline.is_some_and(|d| Instant::now() < d) {
            return false;
        }
        s.deadline = None;
        true
    }
}

#[derive(Default, Clone, PartialEq, Serialize)]
struct Status {
    enabled: bool,
    testing: bool,
    ready: bool,
    signal: bool,
    bus: String,
    touches: u32,
    error: &'static str,
}

pub struct Input {
    panel: bool,
    state: Status,
    receiver: Option<Receiver>,
    changed: Instant,
    points: BTreeMap<u32, (f64, f64)>,
    active: u32,
    target: Option<usize>,
    display: String,
}

impl Default for Input {
    fn default() -> Self {
        Self {
            panel: false,
            state: Status::default(),
            receiver: None,
            changed: Instant::now(),
            points: BTreeMap::new(),
            active: 0,
            target: None,
            display: String::new(),
        }
    }
}

impl Input {
    fn send(&self, emit: Emit<'_>) {
        emit("edge", json!(self.state));
    }
    fn stop(&mut self, emit: Emit<'_>) {
        self.interrupt(emit);
        self.receiver = None;
        self.points.clear();
        self.state.testing = false;
        self.state.signal = false;
        self.state.touches = 0;
        self.state.error = "";
        if !self.state.enabled {
            self.state.bus.clear()
        }
    }

    pub fn sync(
        &mut self,
        display: &str,
        bus: Option<&str>,
        ready: bool,
        panel: Option<bool>,
        notify: impl Fn() + Send + 'static,
        emit: Emit<'_>,
    ) {
        let old = self.state.clone();
        let changed = self.display != display
            || old.ready != ready
            || old.enabled != bus.is_some()
            || bus.is_some_and(|id| id != old.bus);
        if changed || (old.testing && panel == Some(false)) {
            self.stop(emit);
            self.display = display.to_owned();
            self.state.ready = ready;
            self.state.enabled = bus.is_some();
            self.state.bus = bus.unwrap_or_default().to_owned();
        }
        if let Some(open) = panel {
            self.interrupt(emit);
            self.panel = open;
        }
        if ready && self.state.enabled && self.receiver.is_none() && changed {
            self.start(notify);
        }
        if self.state != old || panel.is_some() {
            self.send(emit)
        }
    }

    fn start(&mut self, notify: impl Fn() + Send + 'static) {
        let bus = self.state.enabled.then(|| self.state.bus.clone());
        match Receiver::start(bus, notify) {
            Ok(receiver) => {
                self.receiver = Some(receiver);
                self.state.testing = !self.state.enabled;
            }
            Err(e) => self.state.error = e,
        }
    }

    pub fn test(&mut self, notify: impl Fn() + Send + 'static, emit: Emit<'_>) {
        if self.panel && self.state.ready && self.receiver.is_none() {
            self.stop(emit);
            self.start(notify);
        }
        self.send(emit)
    }

    pub fn select(
        &mut self,
        enabled: bool,
        save: impl FnOnce(Option<String>) -> Result<(), String>,
        emit: Emit<'_>,
    ) {
        if enabled {
            if !(self.panel
                && self.state.ready
                && self.state.testing
                && self.state.signal
                && self.state.touches > 0
                && self.active == 0
                && !self.state.bus.is_empty()
                && self.receiver.as_ref().is_some_and(Receiver::keep))
            {
                emit(
                    "notice",
                    json!("Test the pinned Edge and lift all fingers before keeping it."),
                );
                return;
            }
            self.interrupt(emit);
            match save(Some(self.state.bus.clone())) {
                Ok(()) => {
                    self.state.enabled = true;
                    self.state.testing = false;
                    // Preview contacts never qualify as a live control gesture.
                    self.state.touches = 0;
                }
                Err(e) => {
                    self.stop(emit);
                    emit("notice", json!(e))
                }
            }
        } else {
            self.stop(emit);
            match save(None) {
                Ok(()) => {
                    self.state.enabled = false;
                    self.state.bus.clear();
                }
                Err(e) => {
                    self.state.error = "Released for this session. Could not save settings.";
                    emit("notice", json!(e))
                }
            }
        }
        self.send(emit)
    }

    pub fn interrupt(&mut self, emit: Emit<'_>) {
        self.changed = Instant::now();
        self.target = None;
        for &id in self.points.keys() {
            if self.active & (1 << id) != 0 {
                self.contact("cancel", id, 0., 0., emit)
            }
        }
        self.active = 0;
    }

    pub fn drain(&mut self, target: Option<usize>, emit: Emit<'_>) {
        let Some(receiver) = &self.receiver else {
            return;
        };
        let old = self.state.clone();
        let updates = std::mem::take(&mut receiver.0.0.lock().unwrap().pending);
        if let Some(reason) = updates.iter().find_map(|u| {
            if let Update::Failed(reason) = u {
                Some(*reason)
            } else {
                None
            }
        }) {
            self.stop(emit);
            self.state.error = reason;
        } else {
            for update in updates {
                match update {
                    Update::Connected(bus) => {
                        self.state.bus = bus;
                        self.state.signal = true;
                    }
                    Update::Frame(at, next) => {
                        let valid = at >= self.changed
                            && at.elapsed() < Duration::from_millis(250)
                            && target.is_some()
                            && (self.target.is_none() || self.target == target);
                        if !valid {
                            self.interrupt(emit)
                        }
                        let points: BTreeMap<_, _> =
                            next.into_iter().map(|(id, x, y)| (id, (x, y))).collect();
                        for (&id, &(x, y)) in &self.points {
                            if !points.contains_key(&id) && self.active & (1 << id) != 0 {
                                self.contact("up", id, x, y, emit);
                                self.active &= !(1 << id);
                            }
                        }
                        if valid {
                            for (&id, &(x, y)) in &points {
                                if !self.points.contains_key(&id) {
                                    self.active |= 1 << id;
                                    self.state.touches = self.state.touches.saturating_add(1);
                                    self.contact("down", id, x, y, emit);
                                } else if self.active & (1 << id) != 0 && self.points[&id] != (x, y)
                                {
                                    self.contact("move", id, x, y, emit);
                                }
                            }
                        }
                        self.points = points;
                        self.target = if self.active == 0 { None } else { target };
                    }
                    Update::Failed(_) => unreachable!(),
                }
            }
        }
        // Outside the diagnostics panel only the first valid contact changes
        // the live indicator. Reopening the panel sends the current total.
        let mut previous = old;
        if !self.panel && previous.touches > 0 {
            previous.touches = self.state.touches;
        }
        if previous != self.state {
            self.send(emit)
        }
    }

    fn contact(&self, kind: &str, id: u32, x: f64, y: f64, emit: Emit<'_>) {
        let data = json!({"type":kind,"id":65537+id,"x":x.min(0.999999),"y":y.min(0.999999)});
        if self.panel {
            emit("edge_preview", data.clone())
        }
        if self.state.enabled && self.state.ready {
            emit("native_touch", data)
        }
    }
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod transport_tests;
