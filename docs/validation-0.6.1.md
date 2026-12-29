# Odyssey 0.6.1 verification

The [0.6.0 roadmap audit](validation-0.6.0.md) records the preceding release. This report covers the changed behaviour. The Windows executable was cross-compiled on macOS. Windows touch routing and Star Citizen were unavailable for a live run.

## Changes checked before packaging

| Request | Implementation and evidence | Limits |
| --- | --- | --- |
| Preserve the menu cursor | The non-activating Edge surface no longer calls `SetCursor(NULL)`. Recovery requires a hidden pointer over the game before a touch. The tests cover existing cursors, transient contact outside the game, a successful refresh, a changed session and menu cancellation. | The SDK [pause flag](https://github.com/cig-oss/starcitizen-sdk/blob/sc-5.0.5/crates/sc-telemetry-proto/proto/sc/game/telemetry/v1/types.proto#L692-L695) cannot identify every mobiGlas, map or inventory interaction. Detection of physical keys can miss short presses, controllers or remaps. |
| Optional Windows visibility fallback | **Hide arrow** defaults off. Only a standard Windows arrow that persists over the foreground game for 250 ms after the refresh can start it. The executable imports `MagShowSystemCursor`. A real child-process test used a simulated pointer to verify acknowledgements and restoration on pipe closure. Additional tests exercise timeouts, repeated touches, focus loss and API failures. | Visibility changes are desktop-wide. An accepted Windows request cannot prove what rendered on the monitor. No hardware confirmation of actual hide or restore. |
| Three access toggles | **All doors**, **Door locks** and **Item ports** replace the six one-way actions. Browser tests cover keyboard, SDK and mixed routes, one command per tap, no predicted state, missing data, pin migration and duplicate removal. Rust tests check compatibility with saved bindings. | The [SDK](https://github.com/cig-oss/starcitizen-sdk/blob/sc-5.0.5/crates/sc-telemetry-proto/proto/sc/game/telemetry/v1/types.proto#L264-L292) reports door position and door locks. Item port status is unavailable. |
| Master mode | Tested the shared cockpit control across MFD changes, LAND, quantum and gunner. Exercised SDK, configured key, missing binding, pending feedback, spooling, demo isolation and transitions to foot and EVA. | The current seat and server determine availability. The separate short-press command is unbound by default. |
| Remove high-G warnings | Removed warning generation, active warnings, new warning events, threshold, audio tests, tone and voice. Old audio settings migrate. G-only test frames produce no cue. | The numeric instrument, historical records and in-game G-safe setting remain. |
| Smooth boost | Tested eased changes between 20 Hz readings, retargeting, shutdown, a missing feed, reduced motion, cached geometry and return to idle. Nozzle rings and layered exhaust share one draw call. | The game supplies aggregate boost. Exhaust geometry is an illustration. |

## Build and motion checks

- 55 Rust tests passed, including telemetry mock sessions. Rust formatting and Clippy with warnings denied passed for native and Windows targets.
- The full `npm test` suite passed. It includes 20 MFD pages, touch simulation, alert playback, QCK and profile migration, LAND, replay, model rendering and theme updates.
- Windows x64 and macOS release builds compiled. The Windows build uses the bundled WebView2 loader.
- `npm run motion` ran at 2560 × 720 in Chrome 159 on Apple M4 Pro with simulated 20 Hz input. Each measurement window lasted about three seconds. These are browser frame intervals and WebGL submissions.

| Scene | Mean FPS | 95th percentile interval |
| --- | ---: | ---: |
| Combat with boost | 60.0 | 17.4 ms |
| Quantum travel | 60.0 | 17.1 ms |
| Landing | 60.0 | 17.1 ms |
| Idris-P changing pose | 60.0 | 18.1 ms |
| Idris-P dual LAND | 60.0 | 17.6 ms |

## Checks remaining on the Windows PC

1. With **Keep game focused** on and **Hide arrow** off, test a protected touch while looking around on foot and again while parked in a ship. Verify that steering still works.
2. Open mobiGlas, the map and inventory by the usual keys and via any remaps. Tap the Edge and move the mouse in each open menu. Verify that the menu pointer remains usable.
3. Only if a Windows arrow still leaks into gameplay, enable **Hide arrow**. Test the same transitions, **Show pointer**, Alt+Tab and closing Odyssey. See [recovery behaviour](controls.md#pointer-recovery-and-game-menus).
4. Verify door, lock, port and master-mode commands against the live control profile. Check the game state directly for item ports. Observe frame timing on the actual Edge while boosting.
