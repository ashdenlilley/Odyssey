# Star Citizen 5.0 telemetry

## Connect on the gaming PC

1. In Star Citizen, open **Options → Comms, FOIP, VR & Head Tracking**. Keep **Local Services Access** on **Local Only**.
2. Set **Game Telemetry** to **Yes**. Copy the **Game Telemetry Passphrase** into Odyssey. The standard port is **2942**. This passphrase belongs to the telemetry service. Never enter a game account password.
3. Take a pilot seat for vehicle data. The service can connect in menus or on foot, when there may be no ship to display.
4. For the optional performance readings, enable **Game Telemetry Debug Info**. For SDK controls, enable **Game Telemetry Actions** in the game. Odyssey enables them by default and remembers your preference when you change it. Windows [keyboard shortcuts](controls.md) are separate and enabled by default on fresh profiles. For read-only use, disable keyboard shortcuts as well as SDK controls.

The [RSI telemetry guide](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/) describes the game settings. Regenerating the passphrase breaks existing connections. Reconnect with the new value if the game rejects the old one.

## Reading connection status

In Odyssey 0.7.1, **Live** means fresh telemetry is arriving. **Armed** adds an enabled SDK command route and a list of actions from the game. A menu, a loading screen or a missing player can still prevent commands. Open the connection panel to check availability. A connected stream can carry useful data even when the game advertises no actions.

[Industry](industry.md) uses the reported location hierarchy for local filters and route origins, and the ship name for equipment suggestions. Enter rock readings, actual equipment, capacity, quantity and work orders manually. The separate Rust workers fetch public market reports from UEX. They have no access to the telemetry connection.

The optional [Edge Direct (Beta)](edge-direct.md) connection is independent of game telemetry. **Edge Direct active** under **Settings → Touch input** confirms a direct contact since connecting and saving the touch source. You can test that connection in Demo. Its test contacts only draw dots in the preview. Windows keyboard shortcuts require Star Citizen in front during live gameplay.

## What a live frame can supply

| Topic | Available when reported by the game | Limits in 5.0 |
| --- | --- | --- |
| Ship | Class ID, manufacturer, localized name and vehicle type | A GLB filename may differ from the class ID. |
| Attitude and flight | Compass heading in degrees, speed, climb, altitude, G-force, hydrogen, quantum fuel and boost | No pitch or roll. Heading alone cannot reconstruct full attitude. |
| Protection | Shield level and one bubble, two faces or four faces in forward, aft, left, right order. Overall vehicle health includes equipment and structural damage. | No separate hull integrity, damage locations, individual component health or color thresholds. A health tint is illustrative. |
| Power and systems | Nine system switches, ten warning lights, doors, flight assists, HUD settings, master mode, landing gear and VTOL | No power allocation counts, generation totals or emission signatures. |
| Weapons | Current preset, each weapon's power and readiness, preset membership, weapon settings, decoy and noise counts | No per-gun ammunition counts, target telemetry, scan results or communications roster. |
| Travel | Named location hierarchy, jurisdiction, armistice status, quantum drive state and calibration | Destination, remaining distance and arrival estimate are conditional. |
| Player | Vitals, local environment, seat, role, operator mode, credits, CrimeStat, tracked contract and life events | Contracts can be absent. The game sends details once per revision. |
| Performance | Optional frame times, memory, network, shard and server metrics | The game refreshes debug statistics about once per second. |

The [5.0.0 API reference](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/api/) and the SDK's [message definitions](https://github.com/cig-oss/starcitizen-sdk/blob/sc-5.0.5/crates/sc-telemetry-proto/proto/sc/game/telemetry/v1/types.proto) define availability and units. The interface may change between releases.

## Weapon names

The SDK provides one name per weapon. A live name can contain a class and a long numeric identifier unique to that gun. Odyssey looks up the class locally, ignoring case and the trailing identifier. For example, `HRST_LaserScatterGun_S2` displays as [Dominance-2 Scattergun](https://api.star-citizen.wiki/items/dominance-2-scattergun) with size S2. Unrecognised classes use readable spacing and retain their model and variant codes. The original telemetry stays unchanged. No name lookups leave the device.

The bundled name and size table covers 178 gun classes and 19 mining laser classes from the [Star Citizen Wiki API](https://api.star-citizen.wiki/developers), build 5.0.0-LIVE.13486822. Game data belongs to Cloud Imperium Games. To refresh it, save all pages from `/api/items?filter[type]=WeaponGun` and `/api/items?filter[type]=WeaponMining` for one LIVE build. Run `node scripts/weapon-names.mjs <page files...>` with the original JSON responses, then `npm run build` and `node scripts/systems.mjs`.

## Warnings, controls and sensors

The [MISL annunciator](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/api/sc-game-telemetry-v1/messages/vehicleannunciator/) drives an on-screen warning while minor or major alerts are active. The sound plays once per onset subject to cooldown. The feed gives no incoming missile range, direction or time to impact. Quantum travel ETA relates only to the drive. [Countermeasure counts](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/api/sc-game-telemetry-v1/messages/countermeasures/) are summed by type. A decrease with the same number of reporting units in consecutive received inventories triggers the corresponding effect. A gap, rearm, change of seat or new vehicle establishes a fresh baseline.

Both power pages use Weapons, Thrusters, Shield, Quantum, Radar, Life support and Coolers in that order. The nine [power switches](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/api/sc-game-telemetry-v1/messages/vehiclepowerstate/) include separate shield generators and emitters. The Shield column represents generators. Emitters, power plant and gravity appear in the top strip. [Quantum travel state](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/api/sc-game-telemetry-v1/enums/quantumtravelstate/) provides the read-only fourth column when present. The game does not publish a cockpit column order or component-level pips. The checked [5.0 action list](https://github.com/Sokren/sc-telemetry-deck/blob/f708cf718ad0048d321e0afceacd89ab907815ef/schema/actions.json) provides group switches and no allocation actions. The current connection determines which actions can actually be sent.

[Force feedback](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/api/sc-game-telemetry-v1/messages/forcefeedbackframe/) provides axis resistance and damping. These values have no attitude angles or signed angular rates. **Signals** labels these separately from the compass and shows how long a heading has remained unchanged. **Performance** adds stick shaker and recoil intensity and the optional universe clock. [Actor vitals](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/api/sc-game-telemetry-v1/messages/actorvitals/) supply an overall health gauge. The pilot displays that gauge and reacts to [downed and death events](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/api/sc-game-telemetry-v1/messages/gameevent/). No injury sites or limb severities are inferred.

## Hybrid pip estimates

The [5.0 SDK](https://github.com/cig-oss/starcitizen-sdk/releases/tag/sc-5.0.5) provides switches without per-system power levels. Odyssey treats **Sync** values as a local estimate. It updates a count only after a matching command result for the current ship and cockpit. A successful Windows key release cannot confirm the game accepted or had power available for that assignment. See [hybrid power management](controls.md#hybrid-power-management).

The native client checks that the seat context and active session still match before sending a shortcut. A ship or seat change discards pending responses. Losing the foreground window or leaving the cockpit interrupts held keys. The Power page tracks estimates separately from the raw readings used by Diagnostics, Signals and QCK.

## Checking readings in flight

Tap the connection indicator and choose **Signals**. The frame counter, class ID, selected model file and higher precision numbers come from the latest received frame and local lookup. A changing counter with a fixed value means the received frames contain the same reading to the displayed precision. Signals only displays this data while the dialog is open. It writes no log.

[RSI’s flight instrument schema](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/api/sc-game-telemetry-v1/messages/vehicleflightinstruments/) supplies a compass bearing in degrees, plus a separate optional quantum fuel fraction from 0 to 1. The cockpit and Flight displays wrap to 000.0° at north. The center meter, Flight and Quantum Travel use the same tank value even without a drive state. Zero is an empty tank. No reading hides the meter. Spool and calibration are separate values.

Power switches supply the state for the interactive controls, subsystem icons and normal on/off status lamps. An illuminated icon has a bright filled background. A hatched switch is read-only. Dashed pip buttons open key assignment. A minor or major warning always takes precedence in the warning strip. **Diagnostics** and **Signals** let you compare the reported power switch with the raw cockpit annunciator, which can differ. A keyboard tap alone never changes a live switch on screen.

## Automatic layout

The app ignores leftover vehicle and actor readings on the front end and loading screen. A turret frame, GUNNER crew role or TURRET operator mode selects the gunner layout first. Otherwise a vehicle state opens the two MFDs. An actor without vehicle controls opens the pilot layout, including EVA and passenger seats. An empty frame gives a waiting view. A ship name or location alone cannot identify a cockpit. The location hierarchy uses the last available display name for the local area. This API provides named places, with no on-foot terrain map or precise map coordinates.

The pilot uses the [actor vitals](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/api/sc-game-telemetry-v1/messages/actorvitals/) and environmental messages. For timed contracts it subtracts the server-synchronized frame time from the contract deadline. Debug readings and contextual shortcuts are one tap away. Available QCK actions depend on the session and the local keyboard profile.

## Data handling and failure behavior

The Rust adapter uses the unmodified [CIG Rust SDK sc-5.0.5](https://github.com/cig-oss/starcitizen-sdk/releases/tag/sc-5.0.5) with the 5.0.4 schema. It only connects to the IPv4 loopback address. The game's gRPC endpoint uses an unencrypted local connection. The adapter excludes the passphrase from display packets. The flight recorder keeps up to a minute of selected replay samples in memory. If you enable **Save locally** under LOG, Odyssey stores session summaries on this device. On Windows the optional **Save on this PC** choice uses [Windows DPAPI](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata) under the current Windows user with a port-bound secret. No passphrase is written to JSON or browser storage. Saving occurs when a syntactically valid key is submitted. If the game rejects it, replace or forget it. Other platforms use the key for the current connection only.

## Update timing

The game's default 20 Hz stream provides a new frame about every 50 ms. Odyssey wakes the window when a frame, connection change or command result arrives. This removes the previous independent 50 ms polling delay. The actual time from game state to pixels still depends on game sampling, OS scheduling, rendering and the display.

The compass scale interpolates over the shortest arc between bearings. With Follow heading enabled the hologram and shield labels follow the same rule. This trades up to one 50 ms sample interval of visual delay for smoother motion. The display snaps to the first sample, a change of at least 45°, a new sample after a gap over 200 ms, or a reduced-motion update. It stops rendering once the final sample is reached. The numeric heading, alerts and controls use the original reading.

Only one display wake can be pending for a connection. If the UI falls behind, the next wake delivers the newest state. The adapter sends the action list once per live session. It retains only the latest frame, current contract details, action list and last command result. Short-lived events can pass between display refreshes.

After two seconds without an advancing sequence number, a one-shot timer clears readings and revokes the current control session. Duplicates cannot revive a frozen view. The next fresh frame supplies a new session and action list. Normal connection failures use the SDK's retry delay. A rejected passphrase requires a new connection.

A fresh frame lights the connection icon. Odyssey applies your saved SDK action preference to each new session that advertises commands. Profiles without this preference default to on. You can change it from the connection panel. The API does not report the actual state of the game's Game Telemetry Actions setting. An active in-game frame is required for input. The game pause menu suspends commands. Leaving the game session invalidates outstanding requests. Reconnecting uses the current session’s action list. Menus in the app isolate their own controls from the underlying MFDs.

Direct controls use only names supplied by the current session's `ListTriggerableActions`. A deliberate input sends one request with no repeat or automatic retry. A charged command can specify a hold of 1–10,000 ms only when the game reports that action as holdable. The RPC runs on the SDK thread. A waiting tap expires after 250 ms or a session change. The game can refuse actions for context, rate limits, or disabled controls. The response wakes the display even if the frame sequence has not advanced. A control response never overrides an instrument reading.

## Verification

Run `cargo test --locked telemetry::` after building the web assets. The tests use CIG's loopback mock server and synthetic frames. They check authentication, optional fields, face ordering, burst coalescing, frozen and silent streams, recovery, tap and hold dispatch, rejection, and contract revisions. The mock cannot verify a particular installed game patch, cockpit or physical display. See the [beta validation and hardware checks](validation-0.7.1.md).

This is an independent companion for Star Citizen. RSI and Cloud Imperium Games do not support or endorse it. The SDK's developer terms and notice accompany Odyssey in `LICENSE-CIG` and `NOTICE`.
