//! Per-user, independently replaceable snapshots. Download time is stored
//! with the rows it describes so a crash cannot leave the two out of sync.
use super::market::{Feed, id, label, positive};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::Path,
};

const VERSION: u8 = 1;

#[derive(Deserialize, Serialize)]
pub(super) struct Snapshot {
    version: u8,
    key: String,
    pub updated: u64,
    pub rows: Vec<Value>,
}

fn read<T: DeserializeOwned>(path: &Path, limit: u64) -> io::Result<T> {
    let mut bytes = Vec::new();
    File::open(path)?.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(serde_json::from_slice(&bytes)?)
}

impl Snapshot {
    pub fn new(feed: Feed, rows: Vec<Value>, updated: u64) -> Self {
        Self {
            version: VERSION,
            key: feed.key().into(),
            updated,
            rows,
        }
    }

    pub fn load(dir: &Path, feed: Feed, now: u64) -> Option<Self> {
        let path = dir.join(format!("{}.json", feed.key()));
        let mut data: Self = read(&path, 8 * 1024 * 1024).ok()?;
        if data.version != VERSION || data.key != feed.key() || !(1..=now).contains(&data.updated) {
            return None;
        }
        data.rows = feed.validate(data.rows)?;
        Some(data)
    }

    pub fn save(&self, dir: &Path) -> io::Result<()> {
        fs::create_dir_all(dir)?;
        let path = dir.join(format!("{}.json", self.key));
        let temp = path.with_extension(format!("{}.tmp", std::process::id()));
        let bytes = serde_json::to_vec(self)?;
        let mut file = File::create_new(&temp)?;
        let result = file.write_all(&bytes).and_then(|_| file.sync_all());
        drop(file);
        let result = result.and_then(|_| fs::rename(&temp, path));
        if result.is_err() {
            let _ = fs::remove_file(temp);
        }
        result
    }
}

// Optional local references have no remote URL or active content. Refuse
// unknown keys, malformed ranges, and oversized or mixed-schema imports.
fn valid_reference(key: &str, row: &Value) -> bool {
    let Some(fields) = row.as_object() else {
        return false;
    };
    if !id(&row["id_commodity"]) {
        return false;
    }
    let list = |v: &Value, check: fn(&Value) -> bool| {
        v.as_array()
            .is_some_and(|a| a.len() <= 128 && a.iter().all(check))
    };
    match key {
        "mining" => fields.iter().all(|(k, v)| match k.as_str() {
            "id_commodity" => true,
            "signatures" => list(v, id),
            "aliases" | "locations" => list(v, label),
            "modes" => list(v, |mode| {
                matches!(mode.as_str(), Some("ship" | "roc" | "hand"))
            }),
            "hazard" => label(v),
            "density" => positive(v),
            _ => false,
        }),
        "crafting" => {
            label(&row["name"])
                && row["quality"].as_u64().is_some_and(|q| q <= 1000)
                && fields.iter().all(|(k, v)| match k.as_str() {
                    "id_commodity" | "name" | "quality" => true,
                    "effect" => label(v),
                    "quantity" => positive(v),
                    _ => false,
                })
        }
        _ => false,
    }
}

pub(super) fn reference(dir: &Path, key: &str) -> io::Result<Vec<Value>> {
    let rows: Vec<Value> = match read(&dir.join(format!("{key}.json")), 1024 * 1024) {
        Ok(rows) => rows,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e),
    };
    if rows.len() > 5000 || !rows.iter().all(|row| valid_reference(key, row)) {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(rows)
}
