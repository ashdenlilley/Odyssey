# Odyssey 0.4.0 verification

## Release checks

All 35 Rust tests passed on macOS, including mock SDK sessions, handling stale streams, transitions from the lobby, manual binding profiles, touch cancellation, display recovery and non-activating startup selection. Rust formatting and Clippy passed, including Windows x64 target Clippy with all warnings denied.

The Chrome suite exercised 19 MFD pages using simulated IPC. It verified both power layouts in the requested order, missing readings, contradictory switch and warning states, profile migration, saved-key UI, connection status, session consent, manufacturer changes, countermeasure inventory changes and missile alert audio. Additional checks covered health shading, a custom pilot file and fallback, heading wrap, two-finger roll, the two mirrored projections, reduced motion and idle rendering.

All 177 local ship files loaded with the expected automatic theme across 19 palettes. The fit test sampled 33,984 poses. Eight poses per model were also checked vertex by vertex against both shield rims. Minimum measured clearance was 0.028 normalized units.

## Animation smoke test

In Chrome 159 on an Apple M4 Pro using Metal, a synthetic 20 Hz telemetry source ran at 2560 × 720. The test counted changed WebGL poses and exercised MFD page changes while flying. The pilot test dragged the model with live-changing simulated vitals. No estimated 60 Hz slots were missed in these samples. Eight repeated idle packets after settling produced zero additional WebGL draws per scene.

| Scene | Changed poses per second | 95th percentile interval |
| --- | ---: | ---: |
| Anvil Arrow | 60.0 | 17.7 ms |
| Origin 600i | 60.0 | 17.5 ms |
| RSI Polaris | 60.0 | 17.7 ms |
| Aegis Idris-P | 60.0 | 17.6 ms |
| Anatomical pilot | 60.0 | 17.3 ms |

These measurements describe browser render submissions on the development Mac. Game latency, monitor scanout, driver behaviour and Windows frame times require the actual PC and Edge.

## Windows checks still needed

1. Extract the package. Open Odyssey, enable **Keep game focused**, pin the Edge, and verify the green shield appears after returning to the game. With the ship parked, tap, swipe and twist on the Edge while using the camera. Verify normal pointer visibility in a game menu and after Alt+Tab. See [cursor troubleshooting](controls.md).
2. Enter the telemetry passphrase once with **Save on this PC** on. Confirm a green **Live** indicator, close the app and open it again. Check automatic connection, the disabled SDK actions on restart, and the effect of **Forget passphrase**. The DPAPI round-trip test requires Windows.
3. Enable game telemetry actions, arm Odyssey while connected and test a light toggle in a supported seat. Compare **Signals** with the game during a turn in an Idris. A fixed compass value in advancing frames cannot supply new attitude data.
4. Verify **Demo → Missile test**, QCK decoy and noise effects, then confirm the live warning and inventory changes during play. Compare frame pacing with and without the companion running.
5. Run the watcher check and optionally install it following the [launch guide](../README.md). Confirm a new game process launches one background instance, closing Odyssey leaves it closed until the next game, and uninstall removes the watcher. The Windows workflow includes parser and process-transition tests. It was not run from the Mac.

