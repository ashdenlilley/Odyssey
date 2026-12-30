//! Reject a malformed bulk response as a unit. Local snapshots go through
//! the same checks. The WebView receives only the fields used by Industry.
use serde_json::{Value, json};

#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub(super) enum Feed {
    Commodities,
    Terminals,
    Prices,
    RawPrices,
    Marketplace,
    Refineries,
    Distances,
}

impl Feed {
    pub const ALL: [Self; 7] = [
        // A new game_version here also invalidates the slower directories.
        Self::Marketplace,
        Self::Commodities,
        Self::Terminals,
        Self::Prices,
        Self::RawPrices,
        Self::Refineries,
        Self::Distances,
    ];

    pub const QUOTES: [Self; 3] = [Self::Prices, Self::RawPrices, Self::Marketplace];

    pub fn key(self) -> &'static str {
        match self {
            Self::Commodities => "commodities",
            Self::Terminals => "terminals",
            Self::Prices => "prices",
            Self::RawPrices => "rawPrices",
            Self::Marketplace => "marketplace",
            Self::Refineries => "refineries",
            Self::Distances => "distances",
        }
    }

    pub fn lifetime(self) -> u64 {
        match self {
            Self::Commodities | Self::Refineries | Self::Distances => 86400,
            Self::Terminals => 43200,
            Self::Prices | Self::RawPrices | Self::Marketplace => 3600,
        }
    }

    pub fn validate(self, mut data: Vec<Value>) -> Option<Vec<Value>> {
        if data.is_empty() || data.len() > 50_000 {
            return None;
        }
        let fields = match self {
            Self::Commodities => {
                "id id_parent id_item name code kind weight_scu is_available_live is_visible is_extractable is_mineral is_raw is_pure is_refined is_refinable is_harvestable is_buyable is_sellable is_illegal is_volatile_qt is_volatile_time is_inert is_explosive is_fuel is_buggy ids_star_systems ids_planets ids_moons ids_poi ids_orbits"
            }
            Self::Terminals => {
                "id id_star_system id_planet id_orbit id_moon id_space_station id_outpost id_poi id_city name code type nickname displayname is_available_live is_visible is_player_owned is_refinery star_system_name planet_name orbit_name moon_name space_station_name outpost_name city_name max_container_size"
            }
            Self::Prices | Self::RawPrices => {
                "id id_commodity id_terminal price_buy price_sell scu_buy scu_sell scu_sell_stock container_sizes date_modified terminal_name commodity_name quality"
            }
            Self::Marketplace => {
                "id id_item operation currency unit quality_tier listings_count price_avg price_avg_week price_avg_month date_modified game_version"
            }
            Self::Refineries => {
                "id id_commodity id_terminal value date_modified commodity_name terminal_name star_system_name space_station_name planet_name orbit_name"
            }
            Self::Distances => "from to distance",
        };
        let fields: Vec<_> = fields.split_ascii_whitespace().collect();
        for row in &mut data {
            select(row, &fields)?;
            let valid = match self {
                Self::Commodities | Self::Terminals => {
                    id(&row["id"])
                        && label(&row["name"])
                        && label(&row["code"])
                        && flag(&row["is_available_live"])
                        && flag(&row["is_visible"])
                        && if self == Self::Commodities {
                            flag(&row["is_raw"]) && flag(&row["is_illegal"])
                        } else {
                            id(&row["id_star_system"])
                                && label(&row["star_system_name"])
                                && flag(&row["is_player_owned"])
                        }
                }
                Self::Prices | Self::RawPrices => {
                    id(&row["id_commodity"])
                        && id(&row["id_terminal"])
                        && row["date_modified"].is_u64()
                        && number(&mut row["price_buy"])
                        && number(&mut row["price_sell"])
                        && ["scu_buy", "scu_sell", "scu_sell_stock"]
                            .into_iter()
                            .all(|key| row[key].is_null() || number(&mut row[key]))
                }
                Self::Marketplace => {
                    id(&row["id_item"])
                        && row["quality_tier"].as_u64().is_some_and(|v| v <= 7)
                        && label(&row["operation"])
                        && row["listings_count"].is_u64()
                        && row["date_modified"].is_u64()
                        && number(&mut row["price_avg"])
                        && ["price_avg_week", "price_avg_month"]
                            .into_iter()
                            .all(|key| row[key].is_null() || number(&mut row[key]))
                }
                Self::Refineries => {
                    id(&row["id_commodity"])
                        && id(&row["id_terminal"])
                        && label(&row["terminal_name"])
                        && row["value"]
                            .as_i64()
                            .is_some_and(|v| (-100..=100).contains(&v))
                }
                Self::Distances => {
                    id(&row["from"]) && id(&row["to"]) && number(&mut row["distance"])
                }
            };
            if !valid {
                return None;
            }
        }
        match self {
            Self::Prices | Self::RawPrices => {
                data.retain(|r| positive(&r["price_buy"]) || positive(&r["price_sell"]))
            }
            Self::Marketplace => data.retain(compatible),
            Self::Commodities | Self::Terminals => {
                let mut seen = std::collections::BTreeSet::new();
                if !data
                    .iter()
                    .any(|r| r["is_available_live"] == 1 && r["is_visible"] == 1)
                    || data.iter().any(|r| !seen.insert(r["id"].as_u64()))
                {
                    return None;
                }
            }
            _ => {}
        }
        (!data.is_empty()).then_some(data)
    }
}

// Mixed-version or unversioned responses do not prove a patch change.
pub(super) fn reported_patch(rows: &[Value]) -> Option<&str> {
    let patch = rows.first()?["game_version"].as_str()?;
    (!patch.is_empty() && rows.iter().all(|row| row["game_version"] == patch)).then_some(patch)
}

fn select(row: &mut Value, fields: &[&str]) -> Option<()> {
    let map = row.as_object_mut()?;
    map.retain(|k, _| fields.contains(&k.as_str()));
    map.iter()
        .all(|(key, value)| {
            if value.is_null() {
                return true;
            }
            match key.as_str() {
                k if k.starts_with("is_") => flag(value),
                k if k == "id" || k.starts_with("id_") => {
                    value.as_u64().is_some_and(|n| n <= u32::MAX as u64)
                }
                "max_container_size" => value.is_u64(),
                k if k.starts_with("ids_") || k == "container_sizes" => {
                    value.as_str().is_some_and(|s| {
                        s.len() <= 512
                            && (s.is_empty()
                                || s.split(',').all(|n| n.parse::<u32>().is_ok_and(|v| v > 0)))
                    })
                }
                k if k.ends_with("name")
                    || matches!(
                        k,
                        "code"
                            | "kind"
                            | "type"
                            | "unit"
                            | "currency"
                            | "operation"
                            | "game_version"
                            | "location"
                    ) =>
                {
                    value
                        .as_str()
                        .is_some_and(|s| s.len() <= 512 && !s.chars().any(char::is_control))
                }
                _ => value.is_number() || value.as_str().is_some_and(|s| s.len() <= 32),
            }
        })
        .then_some(())
}

pub(super) fn id(v: &Value) -> bool {
    v.as_u64()
        .is_some_and(|n| (1..=u32::MAX as u64).contains(&n))
}

fn flag(v: &Value) -> bool {
    matches!(v.as_u64(), Some(0 | 1))
}

pub(super) fn label(v: &Value) -> bool {
    v.as_str()
        .is_some_and(|s| !s.trim().is_empty() && s.len() <= 256 && !s.chars().any(char::is_control))
}

pub(super) fn positive(v: &Value) -> bool {
    v.as_f64().is_some_and(|n| n > 0.)
}

// UEX sends summary prices, ad prices and distances as decimal strings.
fn number(v: &mut Value) -> bool {
    if let Some(s) = v.as_str()
        && let Ok(n) = s.parse::<f64>()
    {
        *v = json!(n);
    }
    v.as_f64()
        .is_some_and(|n| (0.0..=9_007_199_254_740_991.).contains(&n))
}

fn compatible(row: &Value) -> bool {
    row["currency"] == "UEC"
        && row["unit"] == "scu"
        && matches!(row["operation"].as_str(), Some("buy" | "sell"))
}

pub(super) fn listings(
    mut rows: Vec<Value>,
    item: u32,
    side: &str,
    now: u64,
) -> Option<Vec<Value>> {
    if rows.len() > 1000
        || rows
            .iter()
            .any(|r| r["id_item"] != item || r["operation"] != side)
    {
        return None;
    }
    let fields = "id id_item operation type price currency unit quality is_sold_out in_stock date_added date_expiration user_username location";
    let fields: Vec<_> = fields.split_ascii_whitespace().collect();
    rows.retain_mut(|r| {
        // UEX documents a decimal string, while current responses use JSON integers.
        if let Some(quality) = r["quality"].as_str().and_then(|q| q.parse::<u16>().ok()) {
            r["quality"] = json!(quality);
        }
        select(r, &fields).is_some()
            && compatible(r)
            && id(&r["id"])
            && r["type"] == "item"
            && r["is_sold_out"] == 0
            && r["quality"].as_u64().is_some_and(|q| q <= 1000)
            && r["date_expiration"].as_u64().is_some_and(|t| t > now)
            && r["date_added"].as_u64().is_some_and(|t| t > 0 && t <= now)
            && r["in_stock"].is_u64()
            && number(&mut r["price"])
            && positive(&r["price"])
    });
    Some(rows)
}
