//! Market sync and ad inspection run independently of each other, the
//! window loop and the SDK. Neither worker receives a telemetry handle.
mod cache;
mod market;
mod uex;

use cache::Snapshot;
use market::Feed;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::PathBuf,
    sync::mpsc::{self, RecvTimeoutError, SyncSender},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[derive(Clone, Copy, PartialEq)]
pub enum Sync {
    Ready,
    Refresh,
    Tick,
}

pub struct Industry {
    sync: SyncSender<Sync>,
    ads: SyncSender<u32>,
}

impl Industry {
    pub fn start(
        dir: PathBuf,
        emit: impl Fn(&'static str, Value) + Clone + Send + 'static,
    ) -> Self {
        let (sync, requests) = mpsc::sync_channel(2);
        let (ads, items) = mpsc::sync_channel(8);
        let notify = emit.clone();
        let _ = thread::Builder::new()
            .name("industry".into())
            .spawn(move || {
                let mut store = Store::new(dir);
                let client = uex::Client::new();
                let mut manual = None;
                loop {
                    let mode = match requests.recv_timeout(Duration::from_secs(60)) {
                        Ok(mode) => mode,
                        Err(RecvTimeoutError::Timeout) => Sync::Tick,
                        Err(RecvTimeoutError::Disconnected) => return,
                    };
                    if mode == Sync::Refresh {
                        if manual.is_some_and(|t: Instant| t.elapsed() < Duration::from_secs(60)) {
                            notify(
                                "industry",
                                json!({"error":"Refresh limited to once a minute"}),
                            );
                            continue;
                        }
                        manual = Some(Instant::now());
                    }
                    store.sync(
                        mode,
                        |feed, systems| client.fetch(feed, systems),
                        |data| notify("industry", data),
                    );
                }
            });
        let _ = thread::Builder::new()
            .name("industry-listings".into())
            .spawn(move || {
                let client = uex::Client::new();
                for item in items {
                    let started = Instant::now();
                    let data = match client.listings(item) {
                        Ok(rows) => json!({"item":item,"listings":rows,"updated":now()}),
                        Err(_) => json!({
                            "item":item,"error":"UEX listings unavailable","listings":[],"updated":0
                        }),
                    };
                    emit("industry_listings", data);
                    // Leave room under UEX's 120 requests/min for bulk updates.
                    thread::sleep(Duration::from_secs(2).saturating_sub(started.elapsed()));
                }
            });
        Self { sync, ads }
    }

    pub fn sync(&self, mode: Sync) -> bool {
        self.sync.try_send(mode).is_ok()
    }

    pub fn inspect(&self, item: u32) -> bool {
        item != 0 && self.ads.try_send(item).is_ok()
    }
}

struct Store {
    dir: PathBuf,
    snapshots: BTreeMap<Feed, Snapshot>,
}

impl Store {
    fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            snapshots: BTreeMap::new(),
        }
    }

    fn due(&self, feed: Feed, time: u64) -> bool {
        self.snapshots
            .get(&feed)
            .is_none_or(|s| time < s.updated || time - s.updated >= feed.lifetime())
    }

    fn status(&self, state: &str, error: &str) -> Value {
        let downloads: BTreeMap<_, _> = self
            .snapshots
            .iter()
            .map(|(f, s)| (f.key(), s.updated))
            .collect();
        let updated = Feed::QUOTES
            .iter()
            .filter_map(|f| downloads.get(f.key()))
            .min()
            .copied()
            .unwrap_or(0);
        let state = if !state.is_empty() {
            state
        } else if updated == 0 {
            "UNAVAILABLE"
        } else if Feed::QUOTES.iter().any(|&f| self.due(f, now())) {
            "STALE"
        } else if !error.is_empty() {
            "CACHED"
        } else {
            "CURRENT"
        };
        json!({"state":state,"downloads":downloads,"updated":updated,"error":error})
    }

    fn sync(
        &mut self,
        mode: Sync,
        mut fetch: impl FnMut(Feed, &BTreeSet<u32>) -> Result<Vec<Value>, uex::Error>,
        mut emit: impl FnMut(Value),
    ) {
        let time = now();
        let mut errors = Vec::new();
        if mode == Sync::Ready {
            for feed in Feed::ALL {
                if let Some(s) = Snapshot::load(&self.dir, feed, time) {
                    self.snapshots.insert(feed, s);
                }
                if let Some(s) = self.snapshots.get(&feed) {
                    emit(json!({(feed.key()):s.rows}));
                }
            }
            if !self.snapshots.is_empty() {
                emit(self.status("CACHED", ""));
            }
        }
        if mode != Sync::Tick {
            for key in ["mining", "crafting"] {
                match cache::reference(&self.dir, key) {
                    Ok(rows) => emit(json!({(key):rows})),
                    Err(_) => errors.push(format!("Invalid {key}.json")),
                }
            }
        }
        let mut state = "";
        let mut started = false;
        let mut force = mode == Sync::Refresh;
        for feed in Feed::ALL {
            if !force
                && !(mode == Sync::Ready && feed == Feed::Commodities)
                && !self.due(feed, time)
            {
                continue;
            }
            if !started {
                emit(self.status("UPDATING", ""));
                started = true;
            }
            let mut systems = BTreeSet::new();
            if feed == Feed::Distances
                && let Some(terminals) = self.snapshots.get(&Feed::Terminals)
            {
                for row in &terminals.rows {
                    if let Some(id) = row["id_star_system"].as_u64() {
                        systems.insert(id as u32);
                    }
                }
            }
            let rows = match fetch(feed, &systems) {
                Ok(rows) => rows,
                Err(uex::Error::Offline) => {
                    state = "OFFLINE";
                    errors.push("UEX offline".to_string());
                    break;
                }
                Err(uex::Error::Invalid) => {
                    errors.push(format!("UEX {} unavailable", feed.key()));
                    continue;
                }
            };
            if feed == Feed::Marketplace
                && let Some(old) = self.snapshots.get(&feed)
                && let (Some(previous), Some(current)) = (
                    market::reported_patch(&old.rows),
                    market::reported_patch(&rows),
                )
                && previous != current
            {
                force = true;
            }
            let next = Snapshot::new(feed, rows, now());
            if next.save(&self.dir).is_err() {
                errors.push(format!("Cannot save {}", feed.key()));
            }
            let changed = self
                .snapshots
                .get(&feed)
                .is_none_or(|s| s.rows != next.rows);
            self.snapshots.insert(feed, next);
            if changed {
                let mut update = self.status("UPDATING", "");
                update[feed.key()] = json!(self.snapshots[&feed].rows);
                emit(update);
            }
        }
        if started {
            emit(self.status(state, &errors.join(" · ")));
        }
    }
}

#[cfg(test)]
mod tests;
