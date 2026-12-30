use super::*;
use sc_telemetry_mock::MockServer;
use sc_telemetry_proto::v1::*;

fn pilot_frame() -> TelemetryStreamResponse {
    TelemetryStreamResponse {
        header: Some(FrameHeader {
            sequence: 1,
            game_time_unix_ms: 123,
        }),
        game: Some(GameFrame {
            state: GameState::InGame as i32,
            ..Default::default()
        }),
        vehicle: Some(VehicleFrame {
            state: Some(VehicleState {
                class_name: "ORIG_400i".into(),
                health: Some(0.0),
                shields: Some(VehicleShields {
                    level: 0.5,
                    faces: vec![0.0, 0.25, 0.75, 1.0],
                }),
                flight: Some(VehicleFlight {
                    state: Some(VehicleFlightState {
                        gear: Some(VehicleComponentDeploymentState::Deployed as i32),
                        ..Default::default()
                    }),
                    instruments: Some(VehicleFlightInstruments {
                        heading: 267.5,
                        quantum_fuel: Some(0.0),
                        ..Default::default()
                    }),
                    ..Default::default()
                }),
                ..Default::default()
            }),
        }),
        ..Default::default()
    }
}

fn connect(game: &MockServer, passphrase: &str) -> (Link, mpsc::UnboundedReceiver<()>) {
    connect_with_actions(game, passphrase, true)
}

fn connect_with_actions(
    game: &MockServer,
    passphrase: &str,
    sdk_actions: bool,
) -> (Link, mpsc::UnboundedReceiver<()>) {
    let (tx, rx) = mpsc::unbounded_channel();
    let link = start(
        Passphrase::parse(passphrase).unwrap().unwrap(),
        game.addr().port(),
        sdk_actions,
        move || {
            let _ = tx.send(());
        },
    );
    (link, rx)
}

// No synthetic polling. Each change under test must wake the host.
async fn wait_for(
    link: &Link,
    wakes: &mut mpsc::UnboundedReceiver<()>,
    ready: impl Fn(&Value) -> bool,
) -> Value {
    tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            wakes.recv().await.expect("telemetry worker exited");
            let packet = link.take_update().expect("wake without a new packet");
            if ready(&packet) {
                return packet;
            }
        }
    })
    .await
    .expect("no telemetry wake")
}

#[tokio::test]
async fn sdk_loopback_preserves_readings_and_only_sends_requested_actions() {
    let game = MockServer::builder()
        .frames([pilot_frame()])
        .actions([("v_lights", "lights"), ("v_vtol_toggle", "flight")])
        .trigger_status_for("v_vtol_toggle", TriggerGameActionStatus::MapInactive)
        .passphrase("mock-pilot")
        .start()
        .await;
    let (link, mut wakes) = connect(&game, "mock-pilot");
    let packet = wait_for(&link, &mut wakes, |p| p["status"] == "connected").await;
    assert!(!packet.to_string().contains("mock-pilot"));
    let ship = &packet["frame"]["vehicle"]["state"];
    assert_eq!(ship["class_name"], "ORIG_400i");
    assert_eq!(ship["shields"]["faces"], json!([0.0, 0.25, 0.75, 1.0]));
    assert_eq!(ship["flight"]["state"]["gear"], "DEPLOYED");
    assert_eq!(ship["health"], 0.0);
    assert!(ship["power"].is_null());
    let instruments = &ship["flight"]["instruments"];
    assert_eq!(instruments["heading"], 267.5);
    assert_eq!(instruments["quantum_fuel"], 0.0);
    assert!(instruments["altitude"].is_null());
    assert_eq!(packet["canArm"], true);
    assert_eq!(packet["canSend"], true);
    assert_eq!(packet["enabled"], true);
    let session = packet["session"].as_u64().unwrap();
    assert!(!link.set_enabled(session + 1, false));
    assert!(link.trigger("unknown").is_err());
    assert!(game.counters().trigger_calls.is_empty());
    link.trigger("v_lights").unwrap();
    let accepted = wait_for(&link, &mut wakes, |p| p["result"]["id"] == 1).await;
    assert_eq!(accepted["result"]["ok"], true);
    assert_eq!(accepted["enabled"], true);
    assert_eq!(accepted["frame"]["header"]["sequence"], 1);
    assert!(accepted.get("actions").is_none());
    assert_eq!(accepted["session"].as_u64(), link.active_session());
    assert!(link.flight_active());
    link.trigger("v_vtol_toggle").unwrap();
    let rejected = wait_for(&link, &mut wakes, |p| p["result"]["id"] == 2).await;
    assert_eq!(rejected["result"]["ok"], false);
    assert_eq!(game.counters().trigger_calls, ["v_lights", "v_vtol_toggle"]);

    // The mock repeats sequence 1 indefinitely. Such frames must expire.
    let expired = wait_for(&link, &mut wakes, |p| p["status"] == "disconnected").await;
    assert!(expired["frame"].is_null());
    assert!(link.active_session().is_none());
    assert_ne!(expired["session"], accepted["session"]);
    assert_eq!(expired["actions"], json!([]));
    assert_eq!(expired["enabled"], false);
    assert_eq!(expired["canArm"], false);
    assert!(link.trigger("v_lights").is_err());
    drop(link);
    tokio::time::timeout(Duration::from_secs(3), game.shutdown())
        .await
        .unwrap();
}

#[tokio::test]
async fn connected_menus_and_unavailable_players_cannot_authorize_input() {
    let mut missing = pilot_frame();
    missing.game = None;
    let mut paused = pilot_frame();
    paused.game.as_mut().unwrap().menu_open = true;
    let mut no_player = pilot_frame();
    no_player.vehicle = None;
    let with_state = |state: i32| {
        let mut frame = pilot_frame();
        frame.game.as_mut().unwrap().state = state;
        frame
    };
    for frame in [
        missing,
        paused,
        no_player,
        with_state(GameState::Unspecified as i32),
        with_state(GameState::FrontEnd as i32),
        with_state(GameState::Loading as i32),
        with_state(999),
    ] {
        let game = MockServer::builder()
            .frames([frame])
            .actions([("v_lights", "lights")])
            .passphrase("mock-pilot")
            .hang()
            .start()
            .await;
        let (link, mut wakes) = connect(&game, "mock-pilot");
        let packet = wait_for(&link, &mut wakes, |p| p["status"] == "connected").await;
        assert_eq!(packet["actions"][0]["name"], "v_lights");
        assert_eq!(packet["canArm"], true);
        assert_eq!(packet["canSend"], false);
        assert_eq!(packet["enabled"], true);
        assert!(link.active_session().is_none());
        assert!(!link.flight_active());
        assert!(link.trigger("v_lights").is_err());
        assert!(game.counters().trigger_calls.is_empty());
    }
}

#[tokio::test]
async fn loading_between_games_revokes_old_controls_even_when_the_ui_misses_it() {
    let mut loading = pilot_frame();
    loading.header.as_mut().unwrap().sequence = 2;
    loading.game.as_mut().unwrap().state = GameState::Loading as i32;
    let mut turret = pilot_frame();
    turret.header.as_mut().unwrap().sequence = 3;
    turret.vehicle = None;
    turret.turret = Some(TurretFrame::default());
    let game = MockServer::builder()
        .frames([pilot_frame(), loading, turret])
        .interval(Duration::from_millis(150))
        .actions([("v_lights", "lights")])
        .passphrase("mock-pilot")
        .hang()
        .start()
        .await;
    let (link, mut wakes) = connect(&game, "mock-pilot");
    let first = wait_for(&link, &mut wakes, |p| p["status"] == "connected").await;
    assert_eq!(first["frame"]["game"]["state"], "IN_GAME");
    assert_eq!(first["enabled"], true);
    assert!(link.flight_active());
    let mut state = link.view.clone();
    tokio::time::timeout(
        Duration::from_secs(2),
        state.wait_for(|v| v.frame["header"]["sequence"] == 3),
    )
    .await
    .unwrap()
    .unwrap();
    assert!(link.active_session().is_none());
    assert!(link.trigger("v_lights").is_err());
    let last = wait_for(&link, &mut wakes, |_| true).await;
    assert_ne!(first["session"], last["session"]);
    assert_eq!(last["enabled"], true);
    assert!(!link.set_enabled(first["session"].as_u64().unwrap(), false));
    assert_eq!(last["session"].as_u64(), link.active_session());
    assert_eq!(last["actions"][0]["name"], "v_lights");
    assert!(link.flight_active());
    assert!(game.counters().trigger_calls.is_empty());
}

#[tokio::test]
async fn power_holds_cannot_follow_the_player_to_another_ship_or_a_menu() {
    let mut next = pilot_frame();
    next.header.as_mut().unwrap().sequence = 2;
    next.vehicle
        .as_mut()
        .unwrap()
        .state
        .as_mut()
        .unwrap()
        .class_name = "AEGS_Idris_P".into();
    let mut menu = next.clone();
    menu.header.as_mut().unwrap().sequence = 3;
    menu.game.as_mut().unwrap().menu_open = true;
    let game = MockServer::builder()
        .frames([pilot_frame(), next, menu])
        .interval(Duration::from_millis(150))
        .passphrase("mock-pilot")
        .hang()
        .start()
        .await;
    let (link, mut wakes) = connect_with_actions(&game, "mock-pilot", false);
    let first = wait_for(&link, &mut wakes, |p| p["status"] == "connected").await;
    let session = first["session"].as_u64().unwrap();
    let epoch = first["powerEpoch"].as_u64().unwrap();
    let valid = link.power_guard(session, epoch).unwrap();
    assert!(valid());
    assert!(link.power_guard(session + 1, epoch).is_none());
    let second = wait_for(&link, &mut wakes, |p| p["frame"]["header"]["sequence"] == 2).await;
    assert_eq!(second["session"], session);
    assert!(!valid());
    assert!(link.power_guard(session, epoch).is_none());
    let next = link
        .power_guard(session, second["powerEpoch"].as_u64().unwrap())
        .unwrap();
    assert!(next());
    let third = wait_for(&link, &mut wakes, |p| p["frame"]["header"]["sequence"] == 3).await;
    assert!(!next());
    assert!(
        link.power_guard(session, third["powerEpoch"].as_u64().unwrap())
            .is_none()
    );
    assert!(game.counters().trigger_calls.is_empty());
}

#[tokio::test]
async fn a_seat_change_blocks_cockpit_input_until_the_new_view_has_been_delivered() {
    let mut turret = pilot_frame();
    turret.header.as_mut().unwrap().sequence = 2;
    turret.turret = Some(TurretFrame::default());
    let game = MockServer::builder()
        .frames([pilot_frame(), turret])
        .interval(Duration::from_millis(150))
        .actions([("v_lights", "lights")])
        .passphrase("mock-pilot")
        .hang()
        .start()
        .await;
    let (link, mut wakes) = connect(&game, "mock-pilot");
    let first = wait_for(&link, &mut wakes, |p| p["status"] == "connected").await;
    let session = first["session"].as_u64().unwrap();
    assert_eq!(first["enabled"], true);
    let mut state = link.view.clone();
    tokio::time::timeout(
        Duration::from_secs(2),
        state.wait_for(|v| v.frame["header"]["sequence"] == 2),
    )
    .await
    .unwrap()
    .unwrap();
    assert!(link.active_session().is_none());
    assert!(link.trigger("v_lights").is_err());
    let second = wait_for(&link, &mut wakes, |_| true).await;
    assert_eq!(second["session"], session);
    assert_eq!(second["enabled"], true);
    assert!(second.get("actions").is_none());
    assert!(link.flight_active());
    assert!(
        link.power_guard(session, second["powerEpoch"].as_u64().unwrap())
            .is_none()
    );
    assert!(game.counters().trigger_calls.is_empty());
}

#[tokio::test]
async fn session_rejects_bad_credentials_and_never_exposes_them() {
    let game = MockServer::builder().passphrase("mock-pilot").start().await;
    let (link, mut wakes) = connect(&game, "wrong-test-key");
    let packet = wait_for(&link, &mut wakes, |p| p["status"] == "error").await;
    assert!(packet["frame"].is_null());
    assert!(!packet.to_string().contains("wrong-test-key"));
    assert!(link.trigger("v_lights").is_err());
}

#[tokio::test]
async fn leaving_a_seat_and_revoking_a_passphrase_clear_old_data() {
    let on_foot = TelemetryStreamResponse {
        header: Some(FrameHeader {
            sequence: 2,
            game_time_unix_ms: 133,
        }),
        game: pilot_frame().game,
        actor: Some(ActorFrame {
            state: Some(ActorState {
                locomotion: ActorLocomotionState::OnFoot as i32,
                ..Default::default()
            }),
            ..Default::default()
        }),
        ..Default::default()
    };
    let game = MockServer::builder()
        .interval(Duration::from_millis(150))
        .frames([pilot_frame(), on_foot])
        .actions([("v_lights", "lights")])
        .passphrase("mock-pilot")
        .start()
        .await;
    let (link, mut wakes) = connect(&game, "mock-pilot");
    let packet = wait_for(&link, &mut wakes, |p| p["frame"]["header"]["sequence"] == 2).await;
    let frame = &packet["frame"];
    assert!(frame["vehicle"].is_null());
    assert!(link.active_session().is_some());
    assert!(!link.flight_active());
    assert!(frame["actor"]["vitals"].is_null());
    assert!(frame["actor"]["state"]["crew_role"].is_null());
    assert_eq!(frame["actor"]["state"]["locomotion"], "ON_FOOT");

    game.reconfigure(|b| b.passphrase = Some("replacement".into()));
    let packet = wait_for(&link, &mut wakes, |p| p["status"] == "error").await;
    assert!(packet["frame"].is_null());
    assert_eq!(packet["actions"], json!([]));
    assert!(link.trigger("v_lights").is_err());
}

#[test]
fn contract_details_persist_only_for_the_current_revision() {
    let mut latch = sdk::ContractLatch::default();
    let sample = |revision, details| TelemetryStreamResponse {
        actor: Some(ActorFrame {
            state: Some(ActorState {
                tracked_contract: Some(ActorContract { revision, details }),
                ..Default::default()
            }),
            ..Default::default()
        }),
        ..Default::default()
    };
    latch.absorb(&sample(
        1,
        Some(ContractDetails {
            title: "Delivery".into(),
            ..Default::default()
        }),
    ));
    let same = sample(1, None);
    latch.absorb(&same);
    assert_eq!(
        frame::to_json(&same, &latch)["actor"]["state"]["tracked_contract"]["details"]["title"],
        "Delivery"
    );
    let next = sample(2, None);
    latch.absorb(&next);
    assert!(
        frame::to_json(&next, &latch)["actor"]["state"]["tracked_contract"]["details"].is_null()
    );
}

#[tokio::test]
async fn only_one_wake_is_queued_for_a_burst_and_it_delivers_the_latest_frame() {
    let frames = (1..=16).map(|seq| {
        let mut frame = pilot_frame();
        frame.header.as_mut().unwrap().sequence = seq;
        frame
    });
    let game = MockServer::builder()
        .frames(frames)
        .interval(Duration::from_millis(3))
        .actions([("v_lights", "lights")])
        .passphrase("mock-pilot")
        .hang()
        .start()
        .await;
    let (link, mut wakes) = connect(&game, "mock-pilot");
    // Observe the worker directly to simulate a busy UI that hasn't drained
    // its first event yet, even through multiple status notifications.
    let mut state = link.view.clone();
    tokio::time::timeout(
        Duration::from_secs(2),
        state.wait_for(|v| v.frame["header"]["sequence"] == 16),
    )
    .await
    .unwrap()
    .unwrap();
    assert!(link.active_session().is_none());
    assert!(link.trigger("v_lights").is_err());
    let latest = wait_for(&link, &mut wakes, |_| true).await;
    assert_eq!(latest["frame"]["header"]["sequence"], 16);
    assert_eq!(latest["actions"][0]["name"], "v_lights");
    assert!(wakes.is_empty());
    assert!(link.take_update().is_none());
    assert!(link.active_session().is_some());
    // A silent stream must expire without any more gRPC traffic.
    let expired = wait_for(&link, &mut wakes, |_| true).await;
    assert_eq!(expired["message"], FROZEN);
    assert!(link.active_session().is_none());
    assert!(link.take_update().is_none());
}

#[tokio::test]
async fn a_stall_and_recovery_coalesced_into_one_wake_still_revoke_the_old_session() {
    let mut next = pilot_frame();
    next.header.as_mut().unwrap().sequence = 2;
    let game = MockServer::builder()
        .frames([pilot_frame(), next])
        .interval(STALE + Duration::from_millis(250))
        .actions([("v_lights", "lights")])
        .passphrase("mock-pilot")
        .hang()
        .start()
        .await;
    let (link, mut wakes) = connect(&game, "mock-pilot");
    let first = wait_for(&link, &mut wakes, |p| p["status"] == "connected").await;
    assert!(link.active_session().is_some());
    assert!(link.set_enabled(first["session"].as_u64().unwrap(), false));
    let mut state = link.view.clone();
    tokio::time::timeout(
        Duration::from_secs(5),
        state.wait_for(|v| v.frame["header"]["sequence"] == 2),
    )
    .await
    .unwrap()
    .unwrap();
    assert_ne!(first["session"], link.view.borrow().session);
    assert!(link.active_session().is_none());
    assert!(link.trigger("v_lights").is_err());
    assert!(game.counters().trigger_calls.is_empty());
    let latest = wait_for(&link, &mut wakes, |_| true).await;
    assert_eq!(latest["status"], "connected");
    assert_eq!(latest["canArm"], true);
    assert_eq!(latest["enabled"], false);
    assert!(link.trigger("v_lights").is_err());
    assert_eq!(latest["session"].as_u64(), link.active_session());
    assert_eq!(latest["actions"][0]["name"], "v_lights");
    assert!(link.active_session().is_some());
    assert!(wakes.is_empty());
}

#[tokio::test]
async fn held_input_requires_bounded_duration_and_an_advertised_holdable_action() {
    use sc_telemetry_mock::ListActions;
    let game = MockServer::builder()
        .frames([pilot_frame()])
        .list_actions(ListActions::Ok(vec![
            TriggerableAction {
                action_name: "v_invoke_ping".into(),
                category: "ping".into(),
                holdable: true,
            },
            TriggerableAction {
                action_name: "v_lights".into(),
                category: "lights".into(),
                holdable: false,
            },
        ]))
        .passphrase("mock-pilot")
        .hang()
        .start()
        .await;
    let (link, mut wakes) = connect(&game, "mock-pilot");
    let first = wait_for(&link, &mut wakes, |p| p["status"] == "connected").await;
    assert_eq!(first["actions"][0]["holdable"], true);
    assert_eq!(first["enabled"], true);
    assert!(link.trigger_held("v_lights", 500).is_err());
    assert!(link.trigger_held("unknown", 500).is_err());
    assert!(link.trigger_held("v_invoke_ping", 0).is_err());
    assert!(link.trigger_held("v_invoke_ping", 10_001).is_err());
    for (index, duration) in [1, 500, 10_000].into_iter().enumerate() {
        link.trigger_held("v_invoke_ping", duration).unwrap();
        let feedback = wait_for(&link, &mut wakes, |_| true).await;
        assert_eq!(feedback["result"]["id"], index + 1);
        assert_eq!(feedback["result"]["ok"], true);
    }
    assert_eq!(
        game.counters().trigger_holds,
        [Some(1), Some(500), Some(10_000)]
    );
}

#[tokio::test]
async fn replacing_the_link_cannot_reuse_an_old_command_session() {
    let game = MockServer::builder()
        .frames([pilot_frame()])
        .actions([("v_lights", "lights")])
        .passphrase("mock-pilot")
        .hang()
        .start()
        .await;
    let (first, mut wakes) = connect(&game, "mock-pilot");
    let original = wait_for(&first, &mut wakes, |p| p["status"] == "connected").await;
    let previous = original["session"].as_u64().unwrap();
    assert!(first.set_enabled(previous, false));
    assert!(first.trigger("v_lights").is_err());
    drop(first);
    let (second, mut wakes) = connect_with_actions(&game, "mock-pilot", false);
    let current = wait_for(&second, &mut wakes, |p| p["status"] == "connected").await;
    assert_eq!(current["session"].as_u64(), second.active_session());
    assert_ne!(original["session"], current["session"]);
    assert_eq!(current["canArm"], true);
    assert_eq!(current["enabled"], false);
    assert!(!second.set_enabled(previous, true));
    assert!(second.trigger("v_lights").is_err());
    assert!(game.counters().trigger_calls.is_empty());
}

#[test]
fn vehicle_context_follows_turret_roles_in_actor_only_frames() {
    let mut f = pilot_frame();
    f.vehicle = None;
    for (role, mode, guard) in [
        (ActorCrewRole::Gunner, ActorOperatorMode::Combat, true),
        (ActorCrewRole::Crew, ActorOperatorMode::Turret, true),
        (ActorCrewRole::Crew, ActorOperatorMode::Inactive, false),
    ] {
        f.actor = Some(ActorFrame {
            state: Some(ActorState {
                crew_role: role as i32,
                operator_mode: Some(mode as i32),
                ..Default::default()
            }),
            ..Default::default()
        });
        assert_eq!(Play::from_frame(&f) == Play::Vehicle, guard);
    }
}

#[tokio::test]
async fn sdk_loopback_keeps_changing_fuel_heading_and_switches_without_drive_state() {
    // The drive's travel state is optional even on vehicles with a tank.
    let samples = [
        (359.6_f32, Some(0.724_f32), true),
        (359.8, Some(0.721), false),
        (360.0, Some(0.0), true),
        (0.1, None, false),
    ];
    let frames = samples
        .into_iter()
        .enumerate()
        .map(|(i, (heading, fuel, weapons))| {
            let mut f = pilot_frame();
            f.header.as_mut().unwrap().sequence = i as u64 + 1;
            let vehicle = f.vehicle.as_mut().unwrap().state.as_mut().unwrap();
            vehicle.class_name = "AEGS_Idris_P".into();
            vehicle.power = Some(VehiclePowerState {
                weapons,
                engines: !weapons,
                ..Default::default()
            });
            let instruments = vehicle
                .flight
                .as_mut()
                .unwrap()
                .instruments
                .as_mut()
                .unwrap();
            instruments.heading = heading;
            instruments.quantum_fuel = fuel;
            f
        });
    let game = MockServer::builder()
        .frames(frames)
        .interval(Duration::from_millis(125))
        .passphrase("mock-pilot")
        .hang()
        .start()
        .await;
    let (link, mut wakes) = connect(&game, "mock-pilot");
    for (idx, (heading, fuel, wpn)) in samples.into_iter().enumerate() {
        let seq = idx as u64 + 1;
        let packet = wait_for(&link, &mut wakes, |p| {
            p["frame"]["header"]["sequence"]
                .as_u64()
                .is_some_and(|n| n >= seq)
        })
        .await;
        assert_eq!(packet["frame"]["header"]["sequence"], seq);
        let v = &packet["frame"]["vehicle"]["state"];
        let instruments = &v["flight"]["instruments"];
        assert_eq!(v["class_name"], "AEGS_Idris_P");
        assert!(v["quantum_travel"].is_null());
        assert_eq!(instruments["heading"], json!(heading));
        assert_eq!(instruments["quantum_fuel"], json!(fuel));
        assert_eq!(v["power"]["weapons"], wpn);
        assert_eq!(v["power"]["engines"], !wpn);
    }
}

#[tokio::test]
async fn arming_in_lobby_carries_into_the_next_game_without_accepting_lobby_input() {
    let mut lobby = pilot_frame();
    lobby.game.as_mut().unwrap().state = GameState::FrontEnd as i32;
    let mut game_frame = pilot_frame();
    game_frame.header.as_mut().unwrap().sequence = 2;
    let game = MockServer::builder()
        .frames([lobby, game_frame])
        .interval(Duration::from_millis(180))
        .actions([("v_lights", "lights")])
        .passphrase("mock-pilot")
        .hang()
        .start()
        .await;
    let (link, mut wakes) = connect_with_actions(&game, "mock-pilot", false);
    let first = wait_for(&link, &mut wakes, |p| p["status"] == "connected").await;
    let lobby_session = first["session"].as_u64().unwrap();
    assert_eq!(first["canArm"], true);
    assert_eq!(first["canSend"], false);
    assert_eq!(first["enabled"], false);
    assert!(link.set_enabled(lobby_session, true));
    assert!(link.trigger("v_lights").is_err());
    let next = wait_for(&link, &mut wakes, |p| p["frame"]["header"]["sequence"] == 2).await;
    let game_session = next["session"].as_u64().unwrap();
    assert_ne!(game_session, lobby_session);
    assert_eq!(next["enabled"], true);
    assert_eq!(next["canSend"], true);
    assert_eq!(link.active_session(), Some(game_session));
    assert!(!link.set_enabled(lobby_session, false));
    assert!(game.counters().trigger_calls.is_empty());
    link.trigger("v_lights").unwrap();
    let result = wait_for(&link, &mut wakes, |p| p["result"]["id"] == 1).await;
    assert_eq!(result["result"]["ok"], true);
    assert!(link.set_enabled(game_session, false));
    assert!(link.trigger("v_lights").is_err());
    assert_eq!(game.counters().trigger_calls, ["v_lights"]);
}

#[tokio::test]
async fn no_advertised_actions_means_no_sdk_arming_but_keyboard_remains_available() {
    let game = MockServer::builder()
        .frames([pilot_frame()])
        .list_actions(sc_telemetry_mock::ListActions::Ok(vec![]))
        .passphrase("mock-pilot")
        .hang()
        .start()
        .await;
    let (link, mut wakes) = connect(&game, "mock-pilot");
    let packet = wait_for(&link, &mut wakes, |p| p["status"] == "connected").await;
    assert_eq!(packet["canArm"], false);
    assert_eq!(packet["canSend"], true);
    assert!(
        packet["sdkStatus"]
            .as_str()
            .unwrap()
            .contains("Game Telemetry Actions")
    );
    assert_eq!(packet["enabled"], false);
    assert!(!link.set_enabled(packet["session"].as_u64().unwrap(), true));
    assert!(link.trigger("v_lights").is_err());
    assert!(game.counters().trigger_calls.is_empty());
}

#[test]
fn pending_actor_events_survive_ui_coalescing_once_within_the_same_seat() {
    use game_event::GameEventType::{ActorDead, ActorDowned, ActorRespawn};
    let (state, view) = watch::channel(View::new("connected", "Live"));
    let pending = Arc::new(AtomicBool::new(false));
    let armed = Arc::new(AtomicU64::new(0));
    let output = Publisher {
        state,
        armed: armed.clone(),
        pending: pending.clone(),
        wake: Box::new(|| {}),
    };
    let link = Link {
        view,
        pending,
        armed,
        delivered: Cell::new(None),
        sdk_actions: Cell::new(true),
        commands: mpsc::channel(1).0,
    };
    let publish = |sequence: u64, play, events: &[GameEventType]| {
        let frame = TelemetryStreamResponse {
            actor: Some(ActorFrame::default()),
            events: (!events.is_empty()).then(|| EventsFrame {
                events: events
                    .iter()
                    .map(|kind| GameEvent {
                        r#type: *kind as i32,
                    })
                    .collect(),
            }),
            ..Default::default()
        };
        output.update(|view| {
            view.observe_life(&frame, play, sequence, Instant::now());
            view.frame = json!({"header":{"sequence":sequence}});
        });
    };
    publish(1, Play::OnFoot, &[ActorDowned]);
    publish(2, Play::OnFoot, &[]);
    let packet = link.take_update().unwrap();
    assert_eq!(packet["frame"]["header"]["sequence"], 2);
    assert_eq!(
        packet["frame"]["life_event"],
        json!({"sequence":1, "type":"ACTOR_DOWNED"})
    );
    publish(3, Play::OnFoot, &[]);
    assert!(link.take_update().unwrap()["frame"]["life_event"].is_null());

    publish(4, Play::OnFoot, &[ActorDowned]);
    publish(5, Play::OnFoot, &[ActorDead, ActorRespawn]);
    publish(6, Play::OnFoot, &[]);
    assert_eq!(
        link.take_update().unwrap()["frame"]["life_event"]["type"],
        "ACTOR_RESPAWN"
    );
    publish(7, Play::OnFoot, &[ActorDead]);
    publish(8, Play::Vehicle, &[]);
    publish(9, Play::OnFoot, &[]);
    assert!(link.take_update().unwrap()["frame"]["life_event"].is_null());
    publish(10, Play::OnFoot, &[ActorDead]);
    output.reset(View::new("disconnected", FROZEN));
    assert!(link.take_update().unwrap()["frame"].is_null());
}
