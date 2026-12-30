# Cockpit keyboard reference

The table uses the keyboard column of the [Star Citizen 5.0.0 default profile export](https://github.com/bshehram/starcitizen-moza-hotas/blob/e29c5346b8500a8cc08421b62150f304f44092c8/reference/SC_KEYBINDS_DATABASE_v5.0.md). This community reference identifies game build 5.0.205.51942, change 13486822. Your saved game profile can override any of these keys. Compare the two profiles in [Star Citizen’s advanced keybindings](https://support.robertsspaceindustries.com/hc/en-us/articles/360000134267-Set-up-keybindings-for-your-peripherals) and Odyssey’s settings.

**Left and right Alt matter.** For example, Left Alt + N requests landing clearance. Right Alt + N requests cargo loading. A short press of N toggles the landing gear.

| Command | Default keyboard input | Telemetry action when available |
| --- | --- | --- |
| Decoy burst | Tap H | Keyboard only |
| Noise / chaff | Tap J | Keyboard only |
| Request landing | Tap Left Alt + N | `v_atc_request` |
| Toggle cruise | Left Alt + C | `v_ifcs_throttle_swap_mode` |
| Open or close all doors | Unbound | `v_toggle_all_doors` |
| Lock or unlock all doors | Unbound | `v_toggle_all_doorlocks` |
| Toggle item port locks | Tap Right Alt + K | `v_toggle_all_portlocks` |
| Star map | F2 | `v_starmap` |
| Landing gear | Tap N | `v_toggle_landing_system` |
| VTOL | Tap K | `v_vtol_toggle` |
| Headlights | L | `v_lights` |
| Radar ping | Hold Tab, then release | `v_invoke_ping` |
| Flight ready | Right Alt + R | `v_flightready` |
| Thruster power | I | `v_power_toggle_thrusters` |
| Weapon power | P | `v_power_toggle_weapons` |
| Shield power | O | `v_power_toggle_shields` |
| Cycle Master Mode (Short Press) | Unbound | `v_master_mode_cycle` |

## Power allocation

The [5.0 Flight – Power table](https://github.com/bshehram/starcitizen-moza-hotas/blob/e29c5346b8500a8cc08421b62150f304f44092c8/reference/SC_KEYBINDS_DATABASE_v5.0.md#L625-L637) distinguishes a short step from a held limit command. All four commands per system and **Reset assignments** are editable in **Settings → Key bindings → Power pips**.

| System | Increase (tap) | Decrease (tap) | Maximum (hold) | Minimum (hold) |
| --- | --- | --- | --- | --- |
| Weapons | F5 | Left Alt + F5 | F5 | Left Alt + F5 |
| Thrusters (Engines) | F6 | Left Alt + F6 | F6 | Left Alt + F6 |
| Shields | F7 | Left Alt + F7 | F7 | Left Alt + F7 |

**Reset assignments** defaults to F8. All allocation commands use the Windows keyboard route. See [calibration and reset](controls.md#hybrid-power-management).

## Other controls

**Unbound** means Star Citizen supplies no default keyboard shortcut. To use a key for one of those commands, assign the same unused chord to that command in the game and in Odyssey. Select the game's toggle bindings for **All doors**, **Door locks** and **Item ports**. Odyssey disregards old one-way shortcuts. The port toggle operates item port locks. The [vehicle telemetry definition](https://github.com/cig-oss/starcitizen-sdk/blob/sc-5.0.5/crates/sc-telemetry-proto/proto/sc/game/telemetry/v1/types.proto#L264-L292) exposes door status only.

**Master mode** has a dedicated control on the ship displays. The default B binding is a long press. A keyboard tap in Odyssey requires a separate short-press binding. Leave this blank to use the SDK action where advertised.

**Countermeasures.** The game has two countermeasure types. [Noise is also known as chaff](https://starcitizen.tools/Countermeasures). A tap of H launches the currently selected decoy burst. Holding H in the game changes the burst size before launch. These are separate actions from J.

**Direct actions.** The identifiers above were checked against a [5.0 LIVE action list](https://github.com/Sokren/sc-telemetry-deck/blob/f708cf718ad0048d321e0afceacd89ab907815ef/schema/actions.json) from [change 13468618](https://github.com/Sokren/sc-telemetry-deck/blob/f708cf718ad0048d321e0afceacd89ab907815ef/schema/schema-info.json). The connected game’s `ListTriggerableActions` response determines which actions are available. The [RSI telemetry guide](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/) describes the Game Telemetry Actions switch, held actions such as charged radar ping, and reasons a request may be declined.
