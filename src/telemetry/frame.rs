//! Project the SDK's typed frame onto the cockpit's JSON boundary. Missing
//! optional readings and unspecified enum variants stay null. In particular,
//! zero health, zero fuel and powered-off systems are valid readings.

use sc_telemetry_client::ContractLatch;
use sc_telemetry_proto::v1::*;
use serde_json::{Value, json};

// Leaf records retain their exact SDK field names and units.
macro_rules! fields {
    ($v:ident; $($key:ident),+ $(,)?) => {
        json!({ $((stringify!($key)): $v.$key),+ })
    };
}

fn label(name: &'static str, prefix: &str) -> Option<&'static str> {
    name.strip_prefix(prefix).filter(|s| *s != "UNSPECIFIED")
}

fn gauge(v: &Gauge) -> Value {
    fields!(v; current, max)
}

fn location(v: &LocationName) -> Value {
    fields!(v; id, display_name)
}

fn availability(v: &Availability) -> Value {
    fields!(v; enabled, active)
}

fn settings(v: &VehicleFlightSettings) -> Value {
    json!({
        "ifcs_coupled": v.ifcs_coupled.as_ref().map(availability),
        "ifcs_esp": v.ifcs_esp.as_ref().map(availability),
        "ifcs_gravity_compensation": v.ifcs_gravity_compensation.as_ref().map(availability),
        "ifcs_g_safe": v.ifcs_g_safe.as_ref().map(availability),
        "ifcs_cruise_mode": v.ifcs_cruise_mode.as_ref().map(availability),
        "ifcs_spacebreak_enables_boost": v.ifcs_spacebreak_enables_boost,
        "ifcs_speed_limiter": v.ifcs_speed_limiter.as_ref().map(availability),
        "ifcs_proximity_assist": v.ifcs_proximity_assist.as_ref().map(availability),
        "ifcs_proximity_assist_landing": v.ifcs_proximity_assist_landing.as_ref().map(availability),
        "ifcs_stability": v.ifcs_stability.as_ref().map(availability),
        "ifcs_core": v.ifcs_core.as_ref().map(availability),
        "ifcs_wind_compensation": v.ifcs_wind_compensation.as_ref().map(availability),
        "ifcs_command_behaviour": v.ifcs_command_behaviour.as_ref().map(availability),
        "ifcs_g_safe_disabled_by_boost": v.ifcs_g_safe_disabled_by_boost,
        "advanced_hud_enabled_scm": v.advanced_hud_enabled_scm,
        "advanced_hud_enabled_nav": v.advanced_hud_enabled_nav,
        "advanced_hud_labels": v.advanced_hud_labels,
        "course_prediction": v.course_prediction,
        "flight_light_amplification": v.flight_light_amplification,
    })
}

fn flight(v: &VehicleFlight) -> Value {
    let deploy = |s: VehicleComponentDeploymentState| {
        label(s.as_str_name(), "VEHICLE_COMPONENT_DEPLOYMENT_STATE_")
    };
    json!({
        "settings": v.settings.as_ref().map(settings),
        "state": v.state.as_ref().map(|s| json!({
            "is_landed": s.is_landed,
            "gear": deploy(s.gear()),
            "vtol": deploy(s.vtol()),
            "transformation": deploy(s.transformation()),
        })),
        "instruments": v.instruments.as_ref().map(|i| json!({
            "speed": i.speed,
            "hydrogen_fuel": i.hydrogen_fuel,
            "quantum_fuel": i.quantum_fuel,
            "altitude": i.altitude,
            "radar_altitude": i.radar_altitude,
            "vertical_speed_indicator": i.vertical_speed_indicator,
            "atmospheric_density": i.atmospheric_density,
            "heading": i.heading,
            "g_meter": i.g_meter.as_ref().map(gauge),
            "boost": i.boost.as_ref().map(|b| fields!(b; engaged, output, reserves, critical)),
        })),
    })
}

fn annunciators(v: &VehicleAnnunciator) -> Value {
    let state =
        |s: vehicle_annunciator::AnnunciatorState| label(s.as_str_name(), "ANNUNCIATOR_STATE_");
    json!({
        "pwr": state(v.pwr()), "wpn": state(v.wpn()),
        "thr": state(v.thr()), "shld": state(v.shld()),
        "cool": state(v.cool()), "qdrv": state(v.qdrv()),
        "radr": state(v.radr()), "prox": state(v.prox()),
        "hit": state(v.hit()), "misl": state(v.misl()),
    })
}

fn vehicle(v: &VehicleState) -> Value {
    json!({
        "name": v.name,
        "class_name": v.class_name,
        "manufacturer": v.manufacturer,
        "type": label(v.r#type().as_str_name(), "VEHICLE_TYPE_"),
        "lights_enabled": v.lights_enabled,
        "doors": v.doors.as_ref().map(|d| json!({
            "open_state": label(d.open_state().as_str_name(), "DOOR_OPEN_STATE_"),
            "lock_state": label(d.lock_state().as_str_name(), "DOOR_LOCK_STATE_"),
        })),
        "annunciators": v.annunciators.as_ref().map(annunciators),
        "flight": v.flight.as_ref().map(flight),
        "power": v.power.as_ref().map(|p| fields!(p; powerplants, engines, weapons,
            coolers, life_support, gravity_generators, sensors, shield_generators, shield_emitters)),
        "shields": v.shields.as_ref().map(|s| fields!(s; level, faces)),
        "health": v.health,
        "master_mode": v.master_mode.as_ref().map(|m| json!({
            "mode": label(m.mode().as_str_name(), "VEHICLE_MASTER_MODE_"),
            "spooled": m.spooled,
        })),
        "quantum_travel": v.quantum_travel.as_ref().map(|q| json!({
            "state": label(q.state().as_str_name(), "QUANTUM_TRAVEL_STATE_"),
            "spool_ratio": q.spool_ratio,
            "calibration_ratio": q.calibration_ratio,
            "destination": q.destination.as_ref().map(location),
            "eta_seconds": q.eta_seconds,
            "remaining_distance_m": q.remaining_distance_m,
        })),
    })
}

fn weapons(v: &WeaponsFrame) -> Value {
    json!({
        "settings": v.settings.as_ref().map(|s| fields!(s; fallback_convergence_distance,
            magnified_ui, precision_lines, staggered_fire, use_lag_pips, use_single_pips,
            use_fading_pips, gimbals_locked)),
        "preset_name": v.preset_name,
        "preset_index": v.preset_index,
        "weapons": v.weapons.iter().map(|w| fields!(w;
            name, is_powered, ready_to_fire, contained_in_preset)).collect::<Vec<_>>(),
        "countermeasures": v.countermeasures.iter().map(|c| json!({
            "type": label(c.r#type().as_str_name(), "COUNTERMEASURE_TYPE_"),
            "amount": c.amount,
        })).collect::<Vec<_>>(),
    })
}

fn contract(v: &ActorContract, latch: &ContractLatch) -> Value {
    // The stream sends details only once per revision. Never mix a new
    // revision with the previous mission's title or objective.
    let details = v.details.as_ref().or_else(|| {
        latch
            .current()
            .filter(|c| c.details_revision == v.revision)?
            .details
            .as_deref()
    });
    json!({
        "revision": v.revision,
        "details": details.map(|d| json!({
            "contract_id": d.contract_id,
            "title": d.title,
            "giver_name": d.giver_name,
            "current_objective": d.current_objective.as_ref().map(|o| fields!(o; text)),
            "objectives_completed": d.objectives_completed,
            "objectives_total": d.objectives_total,
            "ends_at_unix_ms": d.ends_at_unix_ms,
        })),
    })
}

fn actor(v: &ActorFrame, latch: &ContractLatch) -> Value {
    json!({
        "vitals": v.vitals.as_ref().map(|a| json!({
            "health": a.health.as_ref().map(gauge),
            "oxygen": a.oxygen.as_ref().map(gauge),
            "hunger": a.hunger.as_ref().map(gauge),
            "thirst": a.thirst.as_ref().map(gauge),
            "body_temperature": a.body_temperature.as_ref().map(gauge),
            "heart_rate": a.heart_rate,
            "gravity": a.gravity,
            "pressure": a.pressure,
            "intoxication_level": a.intoxication_level,
        })),
        "environment": v.environment.as_ref().map(|e| fields!(e;
            external_temperature, ambient_radiation_rate, breathable_atmosphere)),
        "state": v.state.as_ref().map(|s| json!({
            "player_name": s.player_name,
            "seat_name": s.seat_name,
            "uec_balance": s.uec_balance,
            "crime_stat": s.crime_stat,
            "locomotion": label(s.locomotion().as_str_name(), "ACTOR_LOCOMOTION_STATE_"),
            "crew_role": label(s.crew_role().as_str_name(), "ACTOR_CREW_ROLE_"),
            "operator_mode": label(s.operator_mode().as_str_name(), "ACTOR_OPERATOR_MODE_"),
            "location": s.location.as_ref().map(|l| json!({
                "hierarchy": l.hierarchy.iter().map(location).collect::<Vec<_>>(),
                "jurisdiction": l.jurisdiction.as_ref().map(location),
                "armistice_zone": l.armistice_zone,
            })),
            "tracked_contract": s.tracked_contract.as_ref().map(|c| contract(c, latch)),
        })),
    })
}

fn debug(v: &GameDebugInfo) -> Value {
    json!({
        "fps": v.fps,
        "frame_time_ms": v.frame_time_ms,
        "main_thread_ms": v.main_thread_ms,
        "render_thread_ms": v.render_thread_ms,
        "gpu_ms": v.gpu_ms,
        "vram": v.vram.as_ref().map(|r| fields!(r; used_mb, budget_mb)),
        "network": v.network.as_ref().map(|n| fields!(n;
            ping_ms, packet_loss_percent, bits_per_second_in, bits_per_second_out)),
        "server": v.server.as_ref().map(|s| fields!(s; fps, min_frame_time_ms, max_frame_time_ms, hitch_count)),
        "universe_time_unix_ms": v.universe_time_unix_ms,
        "shard_id": v.shard_id,
        "shard_name": v.shard_name,
    })
}

fn feedback_axes(axes: &FeedbackAxes) -> Value {
    let channel = |a: &AxisFeedback| fields!(a; resistance,damping);
    json!({"x":axes.x.as_ref().map(channel), "y":axes.y.as_ref().map(channel), "z":axes.z.as_ref().map(channel)})
}

pub(super) fn to_json(v: &TelemetryStreamResponse, latch: &ContractLatch) -> Value {
    json!({
        "header": v.header.as_ref().map(|h| fields!(h; sequence, game_time_unix_ms)),
        "vehicle": v.vehicle.as_ref().map(|f| json!({"state": f.state.as_ref().map(vehicle)})),
        "weapons": v.weapons.as_ref().map(weapons),
        "force_feedback": v.force_feedback.as_ref().map(|f| json!({
            "gunfire":f.gunfire, "stick_shaker":f.stick_shaker,
            "angular": f.angular.as_ref().map(feedback_axes),
            "linear": f.linear.as_ref().map(feedback_axes),
        })),
        "actor": v.actor.as_ref().map(|f| actor(f, latch)),
        "turret": v.turret.as_ref().map(|t| fields!(t; light_amplification)),
        "events": v.events.as_ref().map(|e| json!({
            "events": e.events.iter().map(|ev| json!({
                "type": label(ev.r#type().as_str_name(), "GAME_EVENT_TYPE_")
            })).collect::<Vec<_>>(),
        })),
        "game": v.game.as_ref().map(|g| json!({
            "state": label(g.state().as_str_name(), "GAME_STATE_"),
            "menu_open": g.menu_open,
            "game_mode": g.game_mode,
            "debug": g.debug.as_ref().map(debug),
        })),
    })
}
