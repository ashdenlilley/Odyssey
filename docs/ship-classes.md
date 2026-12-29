# LAND and terrain alerts

Odyssey chooses a warning profile from the ship reported by telemetry. Changing the hologram leaves the profile alone. An unrecognised ship uses Medium until you select a class manually. Each class has two adjustable time limits. These presets give larger ships more time to react. They are estimates for gameplay and do not measure any ship’s braking performance.

| Profile | Local models | Terrain | Pull up | Examples |
| --- | ---: | ---: | ---: | --- |
| Small | 96 | 6 s | 3 s | Arrow, Gladius, 325a |
| Medium | 41 | 9 s | 4 s | Cutlass Black, Vanguard, Starlancer MAX |
| Large | 32 | 14 s | 6 s | Hammerhead, Starlancer TAC, 600i |
| XL | 8 | 20 s | 9 s | Idris, Polaris, 890 Jump |

The model list in the source file `web/ship-classes.js` covers all 177 GLBs in the development collection. It follows the [RSI Ship Matrix](https://robertsspaceindustries.com/en/ship-matrix), combining Snub with Small and mapping Capital to XL. Paint variants and equivalent licensed hulls share the base class. Two additional sources cover the [Drake command module](https://starcitizen.tools/Command_module) and the [Vanduul Mauler](https://starcitizen.tools/Vanduul_mauler). Surface vehicles without a matrix size are grouped under Small for catalogue coverage. LAND ignores ground vehicles, gravlevs and boats.

## How warnings work

The [SDK flight instruments](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/api/sc-game-telemetry-v1/messages/vehicleflightinstruments/) provide radar height over terrain in metres and vertical speed in metres per second. As in [CIG’s altitude tape](https://github.com/cig-oss/starcitizen-sdk/blob/sc-5.0.5/tools/telemetry-viewer/src/dashboard/widgets/altitude-tape.ts#L130-L146), negative vertical speed means descent. Odyssey divides radar height by downward speed. At 90 m and 10 m/s down, the estimate is nine seconds. It assumes a constant descent over level terrain and cannot predict a ridge ahead or identify a landing pad.

- A positive radar height and the SDK’s near-planet altitude field must both be present. A zero radar reading can be a missing sample. Sea-level altitude may be zero or negative. Airless moons still qualify. Missing surface or vertical speed data immediately hides time estimates. After two seconds Odyssey exits a descent-triggered display and rearms the warning system. Gear and manual entry stay available.
- Terrain and pull-up warnings work in the cockpit and in LAND from 4 m/s down. LAND also gives an earlier sink-rate warning from 8 m/s down within 1.5 times the terrain threshold. Escalation can interrupt a lower-priority cue. Two seconds of reduced risk rearm the warnings.
- LAND calls downward crossings at 500, 100, 50, 20 and 10 m and gives a gear reminder at or below 100 m when descending at least 1 m/s with gear retracted. A skipped interval produces at most one call. Higher-priority warnings win.
- [Gear deployment and touchdown](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/api/sc-game-telemetry-v1/messages/vehicleflightstate/) work independently of radar. Automatic entry on gear deployment and on sustained descent can be switched off separately. Descent requires at least 1 m/s down for 1.5 seconds at or below the selected height, initially 500 m.
- Tap LAND to switch manually. Retraction or touchdown restores the cockpit. After dismissal, cycle the gear to trigger that rule again. To rearm descent, climb at least 2 m/s for two seconds or exceed the entry height by 15%.

## Clearance and contact in 0.6.0

- The five-second trace samples at up to 20 Hz. Gaps over 750 ms, missing radar, landing or changing ships clear it. Ship PROX comes directly from the game, independently of computed warnings.
- Odyssey compares measured closure over 0.6 to 1 second with the vertical speed over that interval. It compares both halves for consistency. A clearance warning needs at least 4 m/s of closure, at least 3 m/s and 40% more than sink, radar height at or below 500 m and a short time remaining at that closure rate. The warning suppresses the optimistic level-ground estimate.
- In LAND, an increase of at least 3 m/s in sink rate within a second while below 100 m can trigger **Unstable approach**. Sink must reach 4 m/s and persist for 250 ms. A controlled slow flare avoids the red urgent scale.
- The touchdown grade uses the final available airborne sample with a radar return. Up to 2 m/s down is Soft, up to 4 m/s is Firm and faster is Hard. Unavailable readings or a climb give Unrated. The game provides no contact-force measurement.
- The model and level plane are a visual reference. A location colour comes from the reported hierarchy or jurisdiction. Known places use individual tints, other names get stable colours and missing locations fall back to neutral. No terrain mesh, pad position, slope or obstacle map is implied.

Run `node scripts/approach.mjs` to exercise the logic. Set `ODYSSEY_MODELS` to check another GLB directory.
