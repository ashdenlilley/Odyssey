use super::*;

// Exercise the real HTTPS, cache and event serialization paths alongside a
// paced mock SDK session. No live account, passphrase or user profile is read.
#[tokio::test]
#[ignore = "opt-in public UEX API smoke test"]
async fn live_uex() {
    use sc_telemetry_mock::MockServer;
    use sc_telemetry_proto::v1::{FrameHeader, TelemetryStreamResponse};
    let frames = (1..=1800).map(|sequence| TelemetryStreamResponse {
        header: Some(FrameHeader {
            sequence,
            ..Default::default()
        }),
        ..Default::default()
    });
    let game = MockServer::builder()
        .frames(frames)
        .interval(Duration::from_millis(50))
        .passphrase("mock-pilot")
        .hang()
        .start()
        .await;
    let (wake, mut wakes) = tokio::sync::mpsc::unbounded_channel();
    let sdk = crate::telemetry::start(
        sc_telemetry_client::Passphrase::parse("mock-pilot")
            .unwrap()
            .unwrap(),
        game.addr().port(),
        false,
        move || {
            let _ = wake.send(Instant::now());
        },
    );

    let dir = directory("live");
    let (tx, events) = mpsc::channel();
    let industry = Industry::start(dir.clone(), move |event, data| {
        let script = format!("window.odyssey?.('{event}',{data})");
        let _ = tx.send((event, data, script.len()));
    });
    let (mut ads, mut synced) = (false, false);
    let mut previous = None;
    let mut intervals = Vec::new();
    while !ads || !synced {
        let at = tokio::time::timeout(Duration::from_secs(3), wakes.recv())
            .await
            .unwrap()
            .unwrap();
        let packet = sdk.take_update().unwrap();
        let Some(n) = packet["frame"]["header"]["sequence"].as_u64() else {
            continue;
        };
        if let Some((last, instant)) = previous {
            assert_eq!(n, last + 1, "SDK frame dropped");
            intervals.push(at.duration_since(instant).as_secs_f64() * 1000.);
        }
        previous = Some((n, at));
        if intervals.len() == 60 {
            assert!(industry.sync(Sync::Ready));
            assert!(industry.inspect(5907)); // Gold
        }
        for (event, data, bytes) in events.try_iter() {
            assert_eq!(data["error"].as_str().unwrap_or(""), "");
            if event == "industry_listings" {
                ads = data["item"] == 5907 && data["listings"].is_array();
            }
            synced |= data["state"] == "CURRENT";
            for (key, rows) in data.as_object().unwrap() {
                if let Some(rows) = rows.as_array() {
                    eprintln!("{key} · {} rows · {bytes} bytes", rows.len());
                }
            }
        }
    }
    assert!(game.counters().trigger_calls.is_empty());
    for (label, windows) in ["baseline", "sync"]
        .into_iter()
        .zip([&intervals[..60], &intervals[60..]])
    {
        let mut sorted = windows.to_vec();
        sorted.sort_by(f64::total_cmp);
        let n = sorted.len();
        eprintln!(
            "{label} · {n} intervals · mean {:.2} ms · p95 {:.2} ms",
            sorted.iter().sum::<f64>() / n as f64,
            sorted[n * 95 / 100]
        );
    }
    for feed in Feed::ALL {
        assert!(Snapshot::load(&dir, feed, now()).is_some());
    }
    drop(industry);
    drop(sdk);
    game.shutdown().await;
    std::fs::remove_dir_all(dir).unwrap();
}

fn example(feed: Feed) -> Value {
    match feed {
        Feed::Commodities => json!({"id":33,"id_item":5907,"name":"Gold","code":"GOLD",
            "is_raw":0, "is_illegal":0,"is_available_live":1,"is_visible":1}),
        Feed::Terminals => json!({"id":15,"name":"Port","code":"PT","id_star_system":68,
            "star_system_name":"Stanton","is_player_owned":0,"is_available_live":1,"is_visible":1}),
        Feed::Prices => json!({"id_commodity":33,"id_terminal":15,"price_sell":100,"price_buy":0,
            "date_modified":101,"scu_sell":0,"container_sizes":"1,2"}),
        Feed::RawPrices => json!({"id_commodity":34,"id_terminal":15,"price_sell":11,
            "price_buy":0,"date_modified":98}),
        Feed::Marketplace => json!({"id_item":5907,"operation":"sell","quality_tier":6,
            "currency":"UEC","unit":"scu","listings_count":0,"price_avg":"850","date_modified":99}),
        Feed::Refineries => {
            json!({"id_commodity":34,"id_terminal":15,"terminal_name":"Port","value":-5})
        }
        Feed::Distances => json!({"from":10,"to":13,"distance":"42.5"}),
    }
}

fn directory(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("odyssey-industry-{name}-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    dir
}

#[test]
fn bulk_validation_keeps_forms_distinct_and_unknown_demand_absent() {
    let raw = Feed::RawPrices
        .validate(vec![example(Feed::RawPrices)])
        .unwrap();
    assert_eq!(raw[0]["id_commodity"], 34);
    assert!(raw[0].get("scu_sell").is_none());
    let prices = Feed::Prices.validate(vec![example(Feed::Prices)]).unwrap();
    assert_eq!(prices[0]["scu_sell"], 0);

    let mut historical = example(Feed::Marketplace);
    historical["external_url"] = json!("discard");
    let mut trade = historical.clone();
    trade["operation"] = json!("trade");
    let rows = Feed::Marketplace.validate(vec![historical, trade]).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["listings_count"], 0);
    assert_eq!(rows[0]["price_avg"], 850.);
    assert!(rows[0].get("external_url").is_none());

    for (feed, field, bad) in [
        (Feed::Prices, "container_sizes", json!([1, 2, 4])),
        (Feed::Prices, "container_sizes", json!("1,2,broken")),
        (Feed::Prices, "scu_sell", json!(-1)),
        (Feed::RawPrices, "price_sell", json!("NaN")),
        (Feed::Marketplace, "quality_tier", json!(8)),
        (Feed::Terminals, "space_station_name", json!(42)),
        (Feed::Terminals, "max_container_size", json!("32")),
        (Feed::Commodities, "code", json!(true)),
        (Feed::Commodities, "is_raw", json!(2)),
        (Feed::Refineries, "value", json!(300)),
        (Feed::Distances, "to", json!(0)),
    ] {
        let mut malformed = example(feed);
        malformed[field] = bad;
        assert!(
            feed.validate(vec![example(feed), malformed]).is_none(),
            "{field}"
        );
        assert!(feed.validate(vec![]).is_none());
    }
}

#[test]
fn advertisement_validation_checks_identity_quality_price_and_expiry() {
    let valid = json!({"id_item":5907,"operation":"sell","type":"item","id":12,"currency":"UEC",
        "unit":"scu","price":"25.5","quality":"916","is_sold_out":0,"in_stock":1,
        "date_added":10,"date_expiration":20,"description":"ignored"});
    let mut ads = vec![valid.clone()];
    for (field, bad) in [
        ("currency", json!("WIF")),
        ("unit", json!("unit")),
        ("price", json!(0)),
        ("is_sold_out", json!(1)),
        ("quality", Value::Null),
        ("quality", json!(1001)),
        ("date_expiration", json!(15)),
        ("date_added", json!(16)),
        ("user_username", json!(1)),
    ] {
        let mut ad = valid.clone();
        ad[field] = bad;
        ads.push(ad);
    }
    let rows = market::listings(ads, 5907, "sell", 15).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["price"], 25.5);
    assert_eq!(rows[0]["quality"], 916);
    assert!(rows[0].get("description").is_none());
    assert!(market::listings(vec![valid.clone()], 5908, "sell", 15).is_none());
    assert!(market::listings(vec![valid], 5907, "buy", 15).is_none());
}

#[test]
fn restart_delivers_snapshots_before_network_and_preserves_last_good_data() {
    let dir = directory("restart");
    let mut first = Store::new(dir.clone());
    let mut events = vec![];
    first.sync(
        Sync::Ready,
        |feed, systems| {
            if feed == Feed::Distances {
                assert_eq!(systems, &BTreeSet::from([68]));
            }
            Ok(feed.validate(vec![example(feed)]).unwrap())
        },
        |event| events.push(event),
    );
    assert_eq!(events.last().unwrap()["state"], "CURRENT");
    let original = std::fs::read(dir.join("prices.json")).unwrap();
    let mut second = Store::new(dir.clone());
    events.clear();
    let mut requests = vec![];
    second.sync(
        Sync::Ready,
        |feed, _| {
            requests.push(feed);
            Err(uex::Error::Offline)
        },
        |event| events.push(event),
    );
    assert_eq!(requests, vec![Feed::Commodities]);
    let updating = events
        .iter()
        .position(|e| e["state"] == "UPDATING")
        .unwrap();
    for feed in Feed::ALL {
        assert!(events[..updating].iter().any(|e| e[feed.key()].is_array()));
    }
    assert_eq!(events.last().unwrap()["state"], "OFFLINE");
    assert_eq!(
        second.snapshots[&Feed::Prices].rows[0]["date_modified"],
        101
    );
    assert!(
        events.last().unwrap()["downloads"]["prices"]
            .as_u64()
            .unwrap()
            > 101
    );
    second.sync(
        Sync::Refresh,
        |_, _| Err(uex::Error::Invalid),
        |event| events.push(event),
    );
    assert_eq!(events.last().unwrap()["state"], "CACHED");
    assert_eq!(std::fs::read(dir.join("prices.json")).unwrap(), original);
    for feed in Feed::ALL {
        let updated = second.snapshots[&feed].updated;
        assert!(!second.due(feed, updated + feed.lifetime() - 1));
        assert!(second.due(feed, updated + feed.lifetime()));
    }
    second.snapshots.get_mut(&Feed::Prices).unwrap().updated = now() - 3600;
    assert_eq!(second.status("", "")["state"], "STALE");
    second.sync(
        Sync::Tick,
        |feed, _| {
            assert_eq!(feed, Feed::Prices);
            let mut quote = example(feed);
            quote["price_sell"] = json!(123);
            Ok(vec![quote])
        },
        |_| {},
    );
    assert_eq!(
        Snapshot::load(&dir, Feed::Prices, now()).unwrap().rows[0]["price_sell"],
        123
    );
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn rejects_corrupt_snapshots_and_malformed_local_references() {
    let dir = directory("references");
    let feed = Feed::Prices;
    let snapshot = Snapshot::new(feed, vec![example(feed)], 100);
    snapshot.save(&dir).unwrap();
    assert!(Snapshot::load(&dir, feed, 99).is_none());
    let mut json = serde_json::to_value(snapshot).unwrap();
    json["version"] = json!(2);
    std::fs::write(dir.join("prices.json"), json.to_string()).unwrap();
    assert!(Snapshot::load(&dir, feed, 101).is_none());

    assert!(cache::reference(&dir, "mining").unwrap().is_empty());
    for (key, valid, invalid) in [
        (
            "mining",
            json!({"id_commodity":34,"signatures":[3585],"modes":["ship"],"density":40}),
            json!({"id_commodity":34,"modes":["other"]}),
        ),
        (
            "crafting",
            json!({"id_commodity":33,"name":"Part","quality":555,"quantity":0.01}),
            json!({"id_commodity":33,"name":"Part","quality":1001}),
        ),
    ] {
        let path = dir.join(format!("{key}.json"));
        std::fs::write(&path, json!([valid]).to_string()).unwrap();
        assert_eq!(cache::reference(&dir, key).unwrap(), vec![valid]);
        std::fs::write(&path, json!([invalid]).to_string()).unwrap();
        assert!(cache::reference(&dir, key).is_err());
    }
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn renderer_cannot_supply_a_script_or_request_url() {
    let command = serde_json::from_value::<crate::Command>;
    assert!(matches!(
        command(json!({"cmd":"industry_listings","item":5907})),
        Ok(crate::Command::IndustryListings { item: 5907 })
    ));
    assert!(command(json!({"cmd":"industry_event","script":"anything"})).is_err());
    assert!(command(json!({"cmd":"industry_listings","item":"https://example.com"})).is_err());
}

#[test]
fn patch_transition_refreshes_even_a_recent_terminal_directory() {
    let dir = directory("patch");
    let mut store = Store::new(dir.clone());
    let quote = |version: &str| {
        let mut row = example(Feed::Marketplace);
        row["game_version"] = json!(version);
        row
    };
    assert!(market::reported_patch(&[quote("5.0.0"), quote("5.0.1")]).is_none());
    for feed in Feed::ALL {
        let snap = if feed == Feed::Marketplace {
            Snapshot::new(feed, vec![quote("5.0.0")], now() - 3600)
        } else {
            Snapshot::new(feed, vec![example(feed)], now())
        };
        store.snapshots.insert(feed, snap);
    }
    let mut requests = vec![];
    store.sync(
        Sync::Tick,
        |feed, _| {
            requests.push(feed);
            Ok(vec![if feed == Feed::Marketplace {
                quote("5.0.1")
            } else {
                example(feed)
            }])
        },
        |_| {},
    );
    assert_eq!(requests, Feed::ALL);
    std::fs::remove_dir_all(dir).unwrap();
}
