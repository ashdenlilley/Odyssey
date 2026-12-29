# Odyssey 0.6.0 pre-package audit

The six implementation sections are present. Section 7 describes nine limits of the [CIG sc-5.0.5 telemetry schema](https://github.com/cig-oss/starcitizen-sdk/blob/sc-5.0.5/crates/sc-telemetry-proto/proto/sc/game/telemetry/v1/types.proto). Verification used local fixtures, CIG SDK loopback tests and Chrome on an Apple M4 Pro. Windows checks used the x64 cross-toolchain. The physical Edge, the game client, GPU contention during play and device-specific cursor recovery remain unverified.

## 1. Telemetry coverage

| Roadmap item | Implementation and audit result |
| --- | --- |
| Master mode readiness | The animated mode readout follows the master-mode ready flag, separately from quantum spool and calibration. |
| Operator mode | Combat, missile, mining, salvage, scanning, refuelling and quantum navigation can suggest or automatically apply MFD pairs. Manual pins protect either side. Mining and salvage use existing available data. |
| Seat transitions | Seat events cancel queued UI input. Role, name, class and session changes invalidate stale controls. Preferences restore by class and seat name when supplied. Identically named seats share a profile. |
| Proximity | The game’s PROX signal remains independently visible in LAND. It can warn even without a radar height. |
| Stick shaker | Measured strength drives vibration and a separate voice warning with hysteresis and cooldown. |
| Gunfire | Aggregate recoil drives discharge and hull motion. No invented gun identification. |
| Shield changes | Individual face drops, breaks and increases animate. Power loss and NAV are handled separately. |
| Atmosphere | Entry and exit sweeps, entry call and density trend on Flight. |
| Journey | Location and jurisdiction changes, visited places and quantum events appear in LOG. |
| Contracts | Tracks mission IDs, active objectives and completion counts as the game reports them. Losing a tracked mission does not establish success. |
| Fuel | LOG tracks both tank changes. Flight and LOG show measured hydrogen burn and endurance after sufficient samples. Both reserves warn at 15%. Distance per unit of quantum fuel is unavailable. |
| Performance | Checks GPU, main and render threads, VRAM, network and server conditions when telemetry debug data is available. These are diagnostic hints. |

## 2. LAND 2.0

- A five-second clearance trace compares radar-height loss with measured descent. A controlled low-rate flare avoids the urgent colour scale. Ship PROX remains separate from the computed warnings.
- Optional terrain callouts include clearance falling and unstable approach. Touchdown is graded Soft, Firm, Hard or Unrated using the last reliable descent sample. [Thresholds and limits](ship-classes.md) cover go-arounds, gaps and rearming.
- The configurable checklist reads gear, exterior lights, VTOL and coupled mode. The user still issues commands. There is no separate touchdown-light signal.
- Side, 3D, Top and Dual share an azimuth. The 3D view starts at 45° and supports elevation changes with a level, location-tinted reference. The fallback is neutral when no location is available. The reference gives no terrain geometry.

## 3. Quantum travel

The full-width optional view presents destination, spool, calibration, mode readiness, countdown, reported distance, fuel and active objective where available. Directional streaks, a tunnel and a transition flash surround the existing hologram. LAND has priority. Exit restores the previous pages, with automatic return after cooldown or idle. Demo includes a complete timed trip.

Five voice events cover spool, calibration, a 30-second crossing, inferred interruption and cooldown. The spool call says “Quantum drive spooled” because calibration is a separate step. An early exit needs recent ETA evidence. The progress bar describes only the part of the journey observed. Gaps clear that estimate.

## 4. Reactive hologram

Section ripples, recharge illumination, break fragments, hull damage pulses, recoil discharge, red missile perimeter, manufacturer-tinted boost and power fade are implemented. Reduced motion avoids continuous effects. The main camera supports unrestricted pitch and yaw, finger twist or Shift-drag for roll, pinch zoom and double-tap reset. The game drives heading only. Tested full flips, pose recall, shield clearance and gesture isolation.

## 5. Recorder and debrief

LOG shows ships and time aboard, visited places and jumps, peak speed and G, fuel usage, shield breaks, hull loss, countermeasures, landing grades, tracked missions, objectives, net aUEC changes, incapacitations, deaths and respawns. A seat-exit summary links the flight to LOG without opening a blocking screen.

The 60-second rolling sample buffer stays in memory. The replay controls select channels, play, pause and scrub while fresh readings continue. History storage is optional and local. Tests verify demo separation, clearing, session changes, no secret in saved summaries and no game actions during replay. Counts reflect observed changes and may miss events between samples.

## 6. UX, voice and logic checks

- The glass pass layers manufacturer grids, a cached refracted rim, tactile control edges and a reactive projection. All 19 manufacturer palettes were exercised. The [cockpit reference notes](references.md) separate observed cues from original styling. Exact visual parity with every 5.0 cockpit is unverified.
- The audit covered all 20 MFD choices, the three station types, LAND, quantum, LOG, preferences and modal navigation. It checked two independent displays, six pinned QCK positions per ship, favourite swipes, pinning, gesture cancellation, saved poses, warning priority, history and four night levels.
- Configuration and QCK distinguish deployment in progress from settled states. Missing readings cannot confirm a change. Countermeasure totals aggregate pods. A sent command remains distinct from a confirmed state.
- Corrected missing zero CrimeStat, inconsistent vitals, VRAM units, fuel precision, radar validity, duplicate IFCS titles, repeated gunner role, invalid objective progress and stale demo quantum data. Fixed a suggestion overlay on LAND, restored the quantum model aspect ratio and added a centring regression test.
- All 39 offline callouts use one British English male Sound voice. The final set was trimmed, pitch and pace adjusted, level matched and reviewed. The four existing warning tones remain available. Voice categories can be switched independently.
- The Windows touch layer handles its cursor locally. The new default-on recovery option requests a single cursor refresh from the focused game after an observed hidden-to-arrow change. It never sends a menu command or changes system-wide cursors. [Controls and diagnostic steps](controls.md#when-steering-works-but-the-windows-arrow-appears) explain what to check. The game can ignore the refresh.

## 7. Boundaries of live telemetry

| Desired reading | Behaviour in this build |
| --- | --- |
| Actual pitch and roll | Manual viewing axes, live heading only |
| Missile distance or impact ETA | Incoming indicator, sound and perimeter only |
| Radar contacts | No fabricated contacts |
| Terrain mesh or forward radar | Level plane and reactive vertical measurements |
| Per-component damage | Overall vehicle health and system warnings |
| Individual gun ammunition | Readiness, group information and reported countermeasure inventory |
| Mining and salvage resources | Context layouts only |
| Localised injuries | Overall health and supplied vital signs |
| Actual power allocation pips | Live switches and drive state, simulated pips only in Demo |

## Test evidence

- **Rust** — 42 tests passed, including legacy settings, profile validation, cursor gating, display handling, seat changes and the mock telemetry service. Formatting and Clippy passed for the native host and the Windows x64 target.
- **Browser** — `npm test` passed, including the recorder, replay touch controls, quantum transitions, pinned layouts, state changes and 2560 × 720 fit checks. Targeted LAND tests also exercised 77 panel combinations.
- **Model library** — all 177 local GLBs loaded. The fit test checked 84,960 poses including inversions. Minimum normalised rim clearance was approximately 0.028.
- **Motion** — `npm run motion` at 2560 × 720 under Chrome 159 and Metal with simulated 20 Hz packets measured 60 changed poses per second for the Arrow, 600i, Polaris, Idris-P and pilot. Dual LAND measured 60 frames per second for the 600i and Idris-P. Unchanged packets produced no idle WebGL draws in this test.
- **Whole screen** — three-second runs measured 60 browser frames per second for combat, quantum and LAND. Respective 95th-percentile frame intervals were 17.7, 17.5 and 17.3 ms. These are local measurements, with no guarantee of the same timing under a game load.

## Windows acceptance still needed

1. Start with the ship parked. Verify connection, the shield icon and a previous profile. Change seats and test reconnect, menu entry and display sleep.
2. With the game focused, touch a page, swipe favourites and orbit in both views. Move the mouse after each touch. Check **Settings → Enforce display → Last check** if an arrow remains. Verify the game menu retains its cursor.
3. Compare heading, fuel, switches, a quantum trip, a controlled flare and a go-around to the in-game instruments. Confirm an active session records only observed changes.
4. Check audio routing, touch-driver behaviour and frame pacing while Star Citizen renders on the primary monitor.
