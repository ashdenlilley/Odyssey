//! Read-only UEX API 2.0. URLs, operations and requested datasets are fixed
//! here. System IDs come from the terminal directory, never from telemetry.
use super::market::{self, Feed};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::BTreeSet, time::Duration};

#[derive(Deserialize)]
struct Response {
    status: String,
    data: Vec<Value>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(super) enum Error {
    Offline,
    Invalid,
}

fn decode(bytes: &[u8]) -> Result<Vec<Value>, Error> {
    let body: Response = serde_json::from_slice(bytes).map_err(|_| Error::Invalid)?;
    if body.status != "ok" {
        return Err(Error::Invalid);
    }
    Ok(body.data)
}

pub(super) struct Client(ureq::Agent);

impl Client {
    pub fn new() -> Self {
        let tls = ureq::tls::TlsConfig::builder()
            .provider(ureq::tls::TlsProvider::NativeTls)
            .root_certs(ureq::tls::RootCerts::PlatformVerifier)
            .build();
        Self(
            ureq::Agent::config_builder()
                .tls_config(tls)
                .timeout_global(Some(Duration::from_secs(15)))
                .timeout_connect(Some(Duration::from_secs(5)))
                .max_redirects(0)
                .user_agent(concat!("Odyssey/", env!("CARGO_PKG_VERSION")))
                .build()
                .into(),
        )
    }

    fn get(&self, endpoint: &str) -> Result<Vec<Value>, Error> {
        let mut response = self
            .0
            .get(format!("https://api.uexcorp.uk/2.0/{endpoint}"))
            .header("Accept", "application/json")
            .call()
            .map_err(|e| match e {
                ureq::Error::StatusCode(_) => Error::Invalid,
                _ => Error::Offline,
            })?;
        if response.status() != 200 {
            return Err(Error::Invalid);
        }
        let bytes = response
            .body_mut()
            .with_config()
            .limit(8 * 1024 * 1024)
            .read_to_vec()
            .map_err(|_| Error::Invalid)?;
        decode(&bytes)
    }

    pub fn fetch(&self, feed: Feed, systems: &BTreeSet<u32>) -> Result<Vec<Value>, Error> {
        let data = match feed {
            Feed::Commodities => self.get("commodities")?,
            Feed::Terminals => self.get("terminals")?,
            Feed::Prices => self.get("commodities_prices_all")?,
            Feed::RawPrices => self.get("commodities_raw_prices_all")?,
            Feed::Marketplace => self.get("marketplace_prices_averages_all")?,
            Feed::Refineries => self.get("refineries_yields")?,
            Feed::Distances => {
                // Avoid unbounded requests even if the source directory is corrupt.
                if systems.is_empty() || systems.len() > 12 {
                    return Err(Error::Invalid);
                }
                let mut distances = Vec::new();
                for id in systems {
                    let rows = self.get(&format!("orbits_distances?id_star_system_origin={id}"))?;
                    if rows.is_empty() || rows.iter().any(|r| r["id_star_system_origin"] != *id) {
                        return Err(Error::Invalid);
                    }
                    distances.extend(rows.into_iter().map(|r| json!({
                        "from":r["id_orbit_origin"], "to":r["id_orbit_destination"], "distance":r["distance"],
                    })));
                }
                distances
            }
        };
        feed.validate(data).ok_or(Error::Invalid)
    }

    pub fn listings(&self, item: u32) -> Result<Vec<Value>, Error> {
        // Separate sides give a limit of 1000 per side instead of 100 total.
        let mut result = Vec::new();
        for side in ["buy", "sell"] {
            let rows = self.get(&format!(
                "marketplace_listings?id_item={item}&operation={side}"
            ))?;
            result.extend(market::listings(rows, item, side, super::now()).ok_or(Error::Invalid)?);
        }
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_error_envelopes() {
        assert_eq!(
            decode(br#"{"status":"requests_limit_reached","data":[]}"#),
            Err(Error::Invalid)
        );
        assert_eq!(decode(b"not json"), Err(Error::Invalid));
        assert!(decode(br#"{"status":"ok","data":[]}"#).unwrap().is_empty());
    }
}
