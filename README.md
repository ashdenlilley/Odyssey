# Odyssey 0.6.1

Odyssey is an independent, free cockpit companion for Star Citizen Alpha 5.0 and the 2560 × 720 Corsair Xeneon Edge. It runs on the gaming PC. It is neither endorsed nor supported by RSI or Cloud Imperium Games.

## What changed in 0.6.1

- **Master mode** cycles the ship’s mode from the lower left of the projection, the LAND and quantum strips, and the gunner toolbar. Use the advertised SDK action or assign the same **Cycle Master Mode (Short Press)** shortcut in the game and **Settings → Key bindings**.
- **All doors**, **Door locks** and **Item ports** each have one toggle. Door readings come from the ship. The SDK does not report item port position.
- **Settings → Enforce display** includes an optional **Hide arrow** fallback. Leave it off initially. Odyssey now leaves cursor selection to the game on the protected touch surface. See [pointer recovery and menu behaviour](docs/controls.md#pointer-recovery-and-game-menus).
- Boost exhaust eases between readings and fades on release. High-G alerts have been removed. Live and recorded acceleration remain available.
- The [0.6.1 verification report](docs/validation-0.6.1.md) separates automated coverage from physical Edge checks.

## Features introduced in 0.6.0

- **Settings → Cockpit** controls night brightness, automatic quantum view, operator layouts, pinning, swipe favourites and six QCK positions per ship and seat.
- **LAND → 3D** lets you spin the ship over a level reference with location colours. Tap the checklist to choose its items. The five-second radar trace, clearance trend and touchdown grading use measured values.
- **Quantum Travel → Expand quantum view** opens a full-width transit display. A new **Quantum** demo exercises the entry, countdown and return.
- **LOG → Debrief & replay** opens the local flight recorder. Inspect the last minute without affecting the live display or sending commands. Session summary history is opt-in.
- **Settings → Enforce display → Cursor recovery** can request a cursor refresh from the game when a Windows arrow appears after protected touch. The last check appears here. This is experimental.
- [Roadmap audit and test coverage](docs/validation-0.6.0.md) lists known limits, including tests that still require a Windows gaming PC.

## Try the landing assistant

Use **Settings → Landing** in Demo to fly a simulated Origin 600i approach. Try **Dual** to see the side and 45° views together. **Fast descent** demonstrates the warning sequence. **Exit** restores both of your MFD pages. No demo action sends a command to the game.

In flight, tap **LAND** above the ship, deploy the gear or descend steadily below 500 m. Adjust both automatic triggers and the four ship-size profiles in **Settings → Guidance**. The grid is a height reference. The estimate uses the ground directly below you and cannot identify landing pads, slopes or obstacles ahead. **Gear**, **VTOL**, **Lights** and **ATC** require a tap. The model geometry is static, so check the Gear tile for reported deployment.

Use [the controls guide](docs/controls.md) for survival alerts, voice tests, boost and weapon readiness. Tap the server icon next to the link for a minute of network and frame-rate history. Live graphs require **Game Telemetry Debug Info** in Star Citizen.

## First flight

1. Set the Edge to **Extend** in Windows Display settings, landscape, 2560 × 720. Use the Windows x64 package. Extract the entire folder before opening the app. Program Files is supported. Run Odyssey as your normal Windows user. Keep `WebView2Loader.dll` beside `odyssey.exe` if supplied. The PC needs the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) and WebGL 2 graphics support.
2. Keep your `SCmodels` folder beside `odyssey.exe`. The private Windows archive already includes the local GLBs. Do not upload or redistribute that archive. The smaller build and the source tree exclude models.
3. Launch `odyssey.exe`. Without a saved pin it selects the first 2560 × 720 screen and opens fullscreen there. If you need to move the window, use the gear menu or F11. Start with `odyssey.exe --windowed` to skip display detection.
4. Try the **Demo** first. It opens a simulated Origin 600i cockpit and sends no game inputs. Use the gear menu to switch between **Cockpit**, **Landing**, **Quantum**, **On foot**, **EVA** and **Gunner** examples. Tap the page name at either bottom edge to choose a display. The arrows cycle pages. Scroll long lists vertically. For a preview of the animated warnings, tap **Demo → Missile test** or tap **Decoy** and **Noise / Chaff** in QCK. Tap a system lamp for Diagnostics or a central ship alert for Alert history. Tap the power symbol to wake an off display.
5. In Star Citizen, go to **Options → Comms, FOIP, VR & Head Tracking**. Leave **Local Services Access** on **Local Only** and switch **Game Telemetry** to **Yes**. Copy the **Game Telemetry Passphrase**. In Odyssey, tap **Demo**, paste that passphrase and press **Connect**. The default local port is 2942. On Windows **Save on this PC** starts on. Turn it off before connecting if this is a one-time session. Close the dialog and enter a pilot seat. Use the telemetry passphrase only. Your RSI account password is never needed.
6. Tap either display title → **QCK**. Choose **Flight** for countermeasures, cruise, ATC, lights, gear, doors, port locks and the map. **Systems** contains flight ready and the three power switches. **Keys** opens the shortcut editor. A bright notch on a tile denotes a reported active state. Counts come from the countermeasure readout.
7. **Keyboard shortcuts** and **Keep game focused** start on for a new Windows profile. If you imported an older profile, check both in **Settings → Key bindings**. Use **Restore defaults** only if you intend to replace your QCK key assignments, then tap **Save changes**. The [5.0 keyboard reference](docs/bindings.md) covers the 16 QCK commands and Master mode. Doors, door locks and short-press master mode have no preset key. Assign matching keys in both apps, or use available SDK actions.
8. Open **Settings → Enforce display** and tap the Edge. Leave **Keep mouse off pinned display** on. Use Alt+Tab to focus Odyssey for typing, then return to Star Citizen. Wait for the small green shield beside the connection label before testing touch. While parked, change pages and orbit the hologram. Confirm the game remains active, then try the headlights. The shield means the Windows touch layer is running. Only a test with your touch driver can confirm uninterrupted steering. See [focus, pinning and recovery](docs/controls.md).
9. **Live** with a green icon means fresh telemetry is arriving. A green shield indicates active touch protection. The Telemetry panel shows command availability separately. To also use direct game actions, enable **Game Telemetry Actions** in Star Citizen, tap the connection indicator and choose **Enable SDK actions**. **Armed** confirms this session's opt-in. Configured keys have priority on QCK for taps. A tile marked **SDK** uses an action advertised by the game. The Controls page combines duplicate door and port controls into their preferred route. For read-only use turn off keyboard shortcuts and leave SDK actions disabled.

## Updating from 0.1 through 0.5

Close Odyssey. If you expect to roll back, first back up the Odyssey user folder. Older builds may reject new settings fields. To avoid downloading the same models again, extract the small Windows archive and place its contents beside your existing `SCmodels` folder. Replace the old executable and loader together. Use the private archive instead for a new installation with all models.

Upgrading from 0.4, 0.5 or 0.6.0 preserves your saved port, passphrase, MFD choices, theme, audio, shortcuts and display pin on the same Windows account. If the launch watcher still points to an older folder, uninstall it there and install it in the new folder. Versions before 0.4 kept the passphrase in memory. Enter it once in 0.6.1. Your Windows profile then reconnects on launch if **Save on this PC** is on. **Forget passphrase** removes the saved copy while keeping the active session. **Use demo** disconnects. Launch `odyssey.exe --demo` for one session without auto-connect.

When upgrading from a version before 0.4 the colour choice resets to **Automatic** to clear any old manufacturer lock. Select a swatch again to lock it. The update preserves the existing shortcut profile. In **Settings → Key bindings**, check **Keep game focused** and tap **Save changes** if you turn it on.

Since 0.2.0, Odyssey stores its [WebView2 user data](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/user-data-folder) in `%LOCALAPPDATA%\Odyssey\WebView2`. This addresses the startup error about creating a data directory under Program Files. Older WebView display preferences may need to be selected again. Existing `controls.json` beside the executable is imported once if the Windows account has no Odyssey profile. This preserves both enabled and disabled options.

## Optional launch with Star Citizen

Open PowerShell in the extracted Windows folder. First check the bundle, then install the current user's watcher.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Watch-Odyssey.ps1 -Check
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Watch-Odyssey.ps1 -Install
```

The script checks for a new `StarCitizen.exe` process in this Windows session every three seconds. It starts the adjacent `odyssey.exe --background` when needed, leaves existing instances alone, and respects closing Odyssey until a new game process starts. It installs one shortcut in your Startup folder and starts watching immediately. It leaves the game and Odyssey running on uninstall. Repeat `-Install` from a new folder after moving the application. Use `-Uninstall` to remove the shortcut and stop the installed watcher. With no switch it runs in the console until Ctrl+C.

The script is unsigned. If Windows blocks a downloaded file, check the source and your organization's policy first. The watcher does not require admin access or a permanent policy change.

## Stations and display recovery

When telemetry reports vehicle controls, Odyssey shows the cockpit and restores your two MFD pages. Walking aboard or riding as a passenger keeps the pilot view until controls become available. Operating a turret opens a separate gunner station with weapon readiness and available firing settings. On foot and in EVA, the left panel shows location and environment, the center shows a rotatable pilot with vitals, and the right panel shows the tracked objective, timer, balance, CrimeStat and local law. **Performance** and **QCK** open on demand. Unavailable readings disappear.

The Windows pin keeps Odyssey fullscreen above ordinary windows. System dialogs and other topmost apps can still appear. If Windows removes the Edge, Odyssey minimizes and waits for the saved display. To recover after a cable or dock change, close Odyssey using its taskbar icon, then launch `odyssey.exe --windowed` from its directory. Use **Enforce display → Unlock display** or choose the new monitor.

The built-in pilot is an original 3D anatomical projection. Its whole-body tint follows the reported health gauge. Downed and death events briefly display a warning. The 5.0 data does not locate injuries. To substitute your own model, put a trusted self-contained, upright, posed `pilot.glb` in `SCmodels` and restart. Face forward along +Z with +Y up. Bake the pose into static meshes. The hologram uses geometry and normals, so textures, skinning, and animation clips are unnecessary. A failed load falls back to the built-in pilot.

## Cockpit sounds

Open **Settings → Audio alerts**. Tap **Test** for each cue, adjust the master volume, and tap individual names to mute them. New profiles use 55% volume. The 38 British English callouts play offline. Choose groups in **Settings → Guidance → Callouts**. Muting spoken ship alerts restores the three alert tones and silences the spoken boost warning. Survival alerts are active only on foot and in EVA. The incoming missile alert and red warning follow the game's MISL light. The warning shows remaining decoys and noise when supplied. The feed has no missile range, bearing or impact countdown. In a live cockpit, a drop in charges of the same type triggers a brief hologram effect. This is an inference from inventory changes. A tap alone cannot confirm deployment. Shield break watches for a charged face or total dropping to zero and ignores deliberate power-downs and NAV mode. Low hull uses reported vehicle health, initially 30% or less. The low hull threshold is adjustable. Cues have cooldowns and re-arm once their conditions clear. Brief events between delivered frames can be missed.

## The center display

Tap the ship name to choose a GLB or restore automatic selection. A lock next to the name indicates a manual model override. The underlying live data always belongs to the actual vehicle. **Settings → Manufacturer theme** has 19 colour swatches. **Automatic** follows live class, manufacturer and display name independently of manual model selection. A ship change clears a manual model override. Demo follows its selected model. The default pilot, standby and unknown-ship palette is monochrome with coloured instrument accents. Use **Monochrome** to keep that palette on known ships. A manual colour choice applies to all stations. [Palette and visual references](docs/references.md) explain the 20 model prefixes.

Drag horizontally or vertically through 360° to orbit, twist two fingers or Shift+drag to roll, pinch or scroll to zoom, and double-tap to reset. **Demo → Orbit** runs one inspection turn. The center camera starts 45° above the ship. The glass panels turn with it, the labels stay upright, and the model scales to keep its silhouette inside the glass. The **Self Status** and **Shields** MFDs mirror the center projection. **Follow heading** smooths turns over one nominal telemetry interval (50 ms). Readouts, warnings and actions use the latest received state. The reduced-motion setting skips interpolation.

The game can supply a bubble, two shield faces or four faces. The **Hull** reading uses the game's overall vehicle health, including equipment. The ship changes from the manufacturer colour to amber below 85% and red at or below 50%. These are Odyssey's display thresholds. The API gives no individual hull damage locations, pitch or roll.

## Screens and telemetry

| Display | What the live app shows |
| --- | --- |
| Power Management | Weapons, Thrusters, Shield, Quantum, Radar, Life support, Coolers. Quantum displays the drive state. Power plant, gravity and emitters appear above. Tap an enabled switch or icon to send its mapped action. Only Demo has simulated pips. |
| Self Status, Shields | Ship, protection, health, available weapon settings and countermeasure counts |
| Configuration, IFCS | Vehicle, HUD, gunnery and available flight-assist settings. Dashed switches are read-only. |
| Weapon Config | Current preset, weapon readiness and membership in that preset |
| Diagnostics | Overall health and system annunciators |
| Target Status, Communications, Scanning | Availability message and any corresponding control buttons supported by the link or your bindings |
| Flight, Quantum Travel | Flight instruments, fuel, boost, drive state and available destination information |
| Pilot Vitals, Navigation, Contract | Pilot health, environment, local jurisdiction and tracked objectives |
| LOG | Session events, flight statistics and the last minute of replay |
| QCK | 16 configurable commands across Flight and Systems plus six Pinned slots, with available live state and countermeasure counts |
| Performance, Controls, Off | Optional debug data, available actions and a blankable display |

The API omits power allocation counts, emissions, per-weapon ammunition, target details, communications rosters and scan results. Sample values and simulated controls stay in Demo. Contextual in-game overlays such as a ship migration procedure have no corresponding telemetry signal. A screen with no applicable data says so. Read the [telemetry notes](docs/telemetry.md) and [visual reference notes](docs/references.md) for scope, evidence and limits. Exact 5.0 visual parity has not been established.

Tap the connection indicator → **Signals** to compare the incoming frame number, exact ship class and selected file, compass degrees, quantum fuel fraction and reported switch states. The [instrument guide](docs/telemetry.md) explains how to check a reading that looks stuck.

## Model lookup

The desktop app checks `--models PATH`, then the `ODYSSEY_MODELS` environment variable, then `SCmodels` beside the executable, `Developer/SCmodels` under your home directory and finally `SCmodels` in the working directory. Restart after changing files. The app indexes self-contained GLBs in that directory without traversing subfolders or symbolic links. Model names can contain ASCII letters, digits, hyphens and underscores.

A class such as `ORIG_600i` maps to `orig_600i.glb`. The Idris-P also matches the local `aegs_idris_p_fw_25.glb` when no exact base file exists. The Idris-M stays separate. Search accepts punctuation such as `Idris-P`. The app also tries a normalized display name, known aliases and a model family match. Variants may share a base hull. Use the ship selector to correct a mismatch. Only load trusted local files.

## Local data and controls

The Rust host reads the local game service through CIG's [5.0 SDK](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/). The desktop app sends no telemetry to an external service. Replay samples stay in memory. **Save locally** in LOG stores a limited session history on this device, including place and objective names. Use LOG to clear it. Windows can save the game telemetry passphrase separately for this account. Disconnect by selecting **Use demo** or exiting. Loss of fresh telemetry removes readings and disables live controls. No telemetry event presses a key. The app sends a single action only on user input and does not retry rejected actions.

Open **User → Open profile.cmd** from the extracted folder, or press Win+R and open `%LOCALAPPDATA%\Odyssey`. The version-independent [user profile](docs/controls.md) stores port, MFD pages, theme, heading, guidance and alert options in `settings.json`, shortcuts in `controls.json` and the display pin in `display.json`. `telemetry.dpapi` is the optional Windows-protected secret for this user and port. Keep the profile in place across upgrades. When moving to another PC, copy only preferences and re-enter the passphrase. Choose the new display if needed. Keep personal models and credentials out of source control. For this private build, send support or privacy questions to the project maintainer through the original Odyssey workspace conversation. Never include a passphrase or a live telemetry dump in a public report.

## Build and verify

See [0.6.1 validation and hardware checks](docs/validation-0.6.1.md). The executable contains the frontend, 38 spoken cues, three alert tones and fonts. Rust owns the window, indexed model file access, gRPC connection, stale-frame checks, actions and Windows input. The embedded WebView2 UI uses Three.js, the meshoptimizer decoder and a custom normal/depth shader. The renderer combines static geometry per ship, renders the 840 × 538 cockpit and 1120 × 538 landing views with supersampled hulls and avoids idle redraws. The host wakes on new telemetry and sends the newest view if the UI falls behind. No Node server is needed for desktop use.

Use current stable Rust with the MSVC build tools on Windows, Node 24 or newer, npm, Git and `protoc` on PATH. From the source folder run the following commands.

```sh
npm ci
npm run build
cargo test --locked
cargo build --release --locked
```

Run `target/release/odyssey.exe` on Windows or `target/release/odyssey` on macOS. The manual Windows workflow in `.github/workflows/windows.yml` produces an MSVC build with documentation and notices. The supplied portable build was cross-compiled for x86_64-pc-windows-gnullvm and includes the matching x64 WebView2 loader. It is unsigned. Neither live Windows input nor a physical Xeneon Edge was available for this build's checks.

The local development preview uses `npm run preview` and serves simulated data on the loopback interface. It uses `ODYSSEY_MODELS` or the home directory's `Developer/SCmodels`. The browser test harness needs local Google Chrome. Run `npm test` for touch, display and simulated IPC checks, `npm run models` to exercise the GLB catalog, `npm run clearance` for hull-to-glass fit, and `npm run render` for a native-resolution screenshot. Run `npm run motion` to measure animated WebGL submissions at 2560 × 720 in hardware-accelerated Chrome with the Arrow, 600i, Polaris, pilot and, when available, Idris-P. This uses a simulated 20 Hz stream and measures browser timing. Physical panel and in-game frame rates can differ. Rust tests use CIG's local mock game service. The reference captures used for comparison are linked in the documentation.

The taskbar icon and Settings mark share the original vector source in `assets/odyssey.svg`. Run `npm run icons` with Chrome to regenerate Windows icons. On macOS this also produces the app icon using `iconutil`.

The unmodified SDK license and notice are in `src/telemetry/` in source and beside the Windows executable in packaged builds. See [third-party notices](licenses/README.md). All original ship files remain outside the source tree.
