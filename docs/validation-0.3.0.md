# Odyssey 0.3.0 verification

## Before packaging

All 27 Rust tests passed, including the CIG SDK loopback tests. Rust formatting and Clippy passed for the local build and Clippy passed for the Windows x64 target with warnings denied.

The browser tests exercised 19 MFD pages, manufacturer selection, station changes, disconnected and partial telemetry, touch message handling, shortcuts, alert playback, input isolation and display selection. These tests simulate host messages. All 177 local ship GLBs loaded with the expected colours. The model fit check evaluated 16,992 poses and checked every vertex against the projected rims at four poses per model. The smallest measured clearance was 0.028 in normalized model units.

The regression tests replayed an Idris-P using the base class ID, mixed switch and warning states, successive fractional tank readings, a change across north, zero fuel, a missing tank and a missing drive state. A separate check loaded a substitute GLB through the pilot override, then verified fallback on a broken GLB.

## Animation smoke test

Chrome 159 on Apple M4 Pro hardware using ANGLE Metal, 2560 × 720 viewport. Each measurement sampled three seconds of motion after warm-up using synthetic 20 Hz telemetry. The ship tests included changing heading, speed, fuel and shield sectors and switching the right MFD to QCK and back. The pilot test included manual rotation and changing vitals. The harness counts WebGL submissions with a changed model matrix. Estimated missed slots use rounded multiples of the 60 Hz frame period.

| Scene | Changed poses | Average FPS | Median interval | 95th percentile | Estimated missed slots | Idle redraws |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Anvil Arrow | 181 | 60.0 | 16.7 ms | 17.5 ms | 0 | 0 |
| Origin 600i | 181 | 60.0 | 16.7 ms | 18.1 ms | 0 | 0 |
| RSI Polaris | 181 | 60.0 | 16.7 ms | 17.6 ms | 0 | 0 |
| Aegis Idris-P | 180 | 60.0 | 16.7 ms | 18.0 ms | 0 | 0 |
| Pilot | 180 | 60.0 | 16.6 ms | 18.7 ms | 0 | 0 |

## Checks that require Windows and the Edge

This run cannot establish Windows WebView2 focus behaviour, uninterrupted steering, physical monitor reconnection, panel scanout rate or performance with Star Citizen running. The Windows executable was cross-compiled. Use the [display and touch guide](controls.md) to verify the green shield and try a page change while parked. Check the **Signals** screen if a reading appears to stall. The [reference notes](references.md) identify the limits of the visual comparison.
