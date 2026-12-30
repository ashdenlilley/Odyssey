# Odyssey 0.6.5 verification

## Hybrid power management

The Windows Power Management page adds a keyboard route for [13 configurable commands](bindings.md#power-allocation). The connected game still supplies switch state. Sync records counts and limits in Odyssey. Recalling a profile or opening a page cannot operate the ship.

- Profiles use the lower-case vehicle class. A normalised ship name is the fallback when that class is missing. With neither, pip tracking is unavailable. Ships of the same class share one profile. Each of up to 512 profiles can store three independent counts and ranges up to 32 pips.
- Counts change on manual sync and matched Windows delivery only. Delivery alone cannot verify what the game accepted. Unknown counts stay blank. Reset retains the limits and requires a fresh sync. An unexpected change or a failed command can be checked against the ship MFD.
- Star Citizen 5.0 does not publish live counts. An adapter test checks that a normalised future count would take precedence. A future SDK change will still require checking the actual schema and updating the native adapter.

## Automated checks

- 60 host Rust tests passed. Coverage includes validating storage, loading old shortcuts, keeping custom keys and blank assignments, hold cancellation, session and seat checks, input context validation, and the SDK loopback.
- The browser suite passed. The power checks in `scripts/power.mjs` simulate the Windows boundary and exercise both MFDs, every shortcut, reset confirmation, manual limits, delayed and rejected results, a same-session ship change, profile reload and an unbound control. The simulator cannot test real Windows key delivery.
- The motion test at 2560 × 720 used Chrome 159, Apple M4 Pro Metal and simulated 20 Hz telemetry. The cockpit case loaded 12 lit pips. Combat, quantum transit and approach each averaged 60 fps. Their 95th percentile frame intervals were 18.2, 18.4 and 18.3 ms respectively. These are local frame callbacks.
- Host and Windows x64 release builds were produced on macOS. Rust formatting, Clippy with warnings denied on both targets and workflow lint passed. Windows Setup and the Windows application are unsigned.

## Edge Direct recovery update

Offline PowerShell fixtures exercise Windows enforcement labels, active and inactive profiles, blocked policies, exact network scope, delayed policy updates, interrupted setup and a matching completed share. Browser checks at 2560 × 720 cover independent ship and theme submenus, preview isolation, the first direct touch, reconnects and disconnects. Rust tests cover contact counting and cancellation. These checks use simulated inputs.

## Physical checks still needed

1. Back up the existing profile if a rollback is planned. Check the [upgrade and Edge Direct instructions](validation-0.6.4-beta.1.md#checks-still-required-on-windows).
2. While parked, follow the [power guide](controls.md#hybrid-power-management). Verify one step in each direction and both 600 ms limit commands with the game in front. Compare the results on the game MFD, including when no spare power remains.
3. Switch ships, restart Odyssey and check that the prior count and range return for each variant. Verify Sync changes only Odyssey and that Reset asks before acting.
4. Verify menu, seat change, focus loss and exit release held shortcuts. Check input, steering and cursor behaviour on the physical Edge. Compare rendering with the game running.
