# Odyssey 0.5.0 verification

## What was tested

- The JavaScript suite passed in Chrome with a simulated desktop IPC connection. It covers the existing 19 display pages, native touch routing, focus and input guards, settings migration, live versus demo state, weapon and server summaries and LAND. The new tests use simulated telemetry, including missing or invalid readings, class changes, interrupted descents and touchdown.
- All 38 Rust tests passed on the development Mac, including loopback tests with the Star Citizen SDK and coalesced on-foot events. Native and Windows x64 Clippy checks ran with warnings denied. The Windows binary was cross-compiled for x86_64-pc-windows-gnullvm. These checks do not exercise the game or the Edge touch driver.
- All 177 local GLBs loaded across 19 manufacturer palettes and matched an approach class. Shield clearance passed 33,984 sampled poses. A separate scan found named rear thruster assemblies on 128 hulls. The other 49 use one representative exhaust glow. Static geometry cannot reflect whether a landing strut has actually moved.
- Both demo descents were checked at 20 packets per second. With the default Large profile, the normal example calls 500, 100, 50, 20, 10 and touchdown. Fast descent prioritises sink rate, terrain and pull up, then calls 10 and touchdown as the simulated pilot flares. The alert priorities intentionally skip superseded callouts.
- The 27 English clips are edited from an original private Sound voice. The clips were trimmed, levelled, pitch-adjusted and checked by ear. The German accent is subtle and varies across calls. No speech service is needed during play.

## Frame pacing at 2560 × 720

Chrome 159 with Apple M4 Pro Metal received simulated 20 Hz packets over three-second measurement windows. Tests counted WebGL submissions for changes of pose, or final projections for LAND. Dual view uses cached hull projections. Eight unchanged packets after settling produced zero extra WebGL draws in each scene.

| Scene | Frames per second | 95th percentile interval |
| --- | ---: | ---: |
| Anvil Arrow | 60.0 | 17.3 ms |
| Origin 600i | 60.0 | 17.6 ms |
| RSI Polaris | 60.0 | 17.7 ms |
| Aegis Idris-P | 60.0 | 17.9 ms |
| Anatomical pilot | 60.0 | 17.4 ms |
| Dual LAND on Origin 600i | 60.0 | 17.9 ms |
| Dual LAND on Aegis Idris-P | 60.0 | 17.7 ms |

These short measurements exclude monitor scanout, Windows driver latency and GPU contention with Star Citizen. Reproduce them with `npm run motion` using hardware WebGL 2 and the models in the table. Run `npm test`, `npm run models`, `npm run clearance` and `cargo test --locked` for the other checks.

## Checks on the Windows gaming PC

1. Extract the whole archive. Launch with `--demo`. In Settings choose Landing and test all four views and Fast descent. Verify volume, clarity and alert priority on the game audio device.
2. Connect to the game and confirm the correct manufacturer, ship and size profile. Test the gear trigger while parked or in a controlled approach. Compare altitude with the game over level ground. Odyssey cannot detect a wall, landing pad or rising terrain ahead.
3. Tap an innocuous control such as Lights with the game focused. Check steering and pointer behaviour on the actual Xeneon Edge. Confirm that EXIT, touchdown and gear retraction restore the prior displays. The automatic triggers never issue game commands.
4. Check pilot alerts on foot, in EVA and in a turret. Survival warnings should stop in vehicle and turret seats. Enable Game Telemetry Debug Info and allow one minute for the history to fill.
5. Restart Odyssey and check your settings, display pin, saved connection and key bindings. See the [Windows checklist](validation-0.4.0.md) for the watcher, pointer, monitor and credential tests.

