# Odyssey 0.7.1

Odyssey is a free cockpit companion for Star Citizen Alpha 5.0 on a Windows gaming PC with a 2560 × 720 Corsair Xeneon Edge. It is an independent fan project. RSI and Cloud Imperium Games do not support or endorse it.

**Continuing development?** Start with the [maintainer handoff](docs/handoff.md). It identifies what each build contains, how to run the tests and what still needs checking on Windows.

## New in 0.7.1

- **Weapon names.** Weapon Config and gunner stations show each gun's model name and size. Matching guns keep separate rows and share one marker above the ship, such as `DOM-2 4/4`.
- **Mouse wheel.** Odyssey ignores the wheel and its button until you click the app with the left mouse button. Wheel input meant for Star Citizen could scroll lists, change MFD pages or zoom the ship. See [how the wheel works](docs/controls.md#mouse-wheel).
- **Accidental reloads.** The Windows app turns off browser shortcuts such as F5 and Ctrl+R. A reload dropped the live link and showed Demo values.

## Added in 0.7.0 · INDUSTRY

Tap **IND** beside **LAND** or on the pilot toolbar. **Exit** returns to the live displays. Try typing **QUA** on the touch keyboard, select Quantainium, then enter the quality and SCU. Carry that selection between **Market** and **Mining**, add separate lots to **Cargo**, or plan a haul from **Routes**. [Read the Industry guide](docs/industry.md) for the workflow and evidence rules.

Price reports come from [UEX](https://uexcorp.space/api/documentation/). The desktop app starts a background update at launch and keeps validated snapshots locally. The [Star Citizen Wiki API](https://api.star-citizen.wiki/) supplies the bundled 5.0 mining equipment, locations and blueprint requirements. [Mining estimates](docs/industry-data.md) require manual scan values and in-game confirmation. No Industry button operates the ship or executes a trade.

## Install on Windows

Set the Edge to **Extend**, landscape, 2560 × 720 in Windows Display settings. Use the x64 build with the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) and WebGL 2 graphics support. Run Odyssey as your normal Windows user.

- **Windows Setup** installs Odyssey for the current user under `%LOCALAPPDATA%\Programs\Odyssey`. Launch the app from the **Odyssey** folder in the Start menu. The **Download and install Edge Direct (Beta)** component is unchecked by default. Select it if you want Setup to download the optional usbipd-win service. Sharing a device requires a separate confirmation.
- **Portable ZIP** users should extract the entire folder and launch `odyssey.exe`. Keep the supplied loader and support files beside the executable. The ZIP includes the offline USB service installer. Ordinary Windows touch and telemetry work without the service.

### Add ship models

Choose the folder containing your GLBs during Setup to import an existing collection, or open **Start → Odyssey → Ship models** and copy the files there. The Windows library lives at `%LOCALAPPDATA%\Odyssey\SCmodels` and survives app upgrades and removal. Import copies missing files and leaves the originals in place. The private installer then adds only missing model files. Keep private packages and models out of public downloads. Restart Odyssey after changing files. See [model lookup](#model-lookup) for portable collections and overrides.

### Choose touch input

**Windows** is the default. A normal touch can bring Odyssey to the foreground. Keyboard shortcuts require Star Citizen in front. To send touches directly to Odyssey from the Edge during flight, try **Edge Direct (Beta)**. It takes exclusive control of the Edge’s USB touchscreen during testing and use. Keep a physical mouse and keyboard available.

1. Read the [Edge Direct setup and recovery guide](docs/edge-direct.md) before sharing a device. With Odyssey closed, install usbipd-win if needed. If you skipped the Setup component, use `.\Edge-Direct.ps1 -DownloadInstall` in Administrator PowerShell in the Odyssey folder. For offline installation from the portable ZIP, use `.\Edge-Direct.ps1 -Install`.
2. Open **Start → Odyssey → Set up Edge Direct (Beta)** or run `.\Edge-Direct.ps1 -Configure` in the portable folder. Choose **S**, verify the Edge’s USB bus ID and confirm the device in the administrator window. Keep the original bus ID for removal.
3. Launch Odyssey, select the Edge under **Settings → Enforce display**, then open **Touch input → Test Edge Direct**. In the 30-second preview, drag two fingers and check the dots. Lift both fingers and click **Keep Edge Direct** with the mouse. Closing the panel or letting the timer expire cancels the trial.
4. Tap the grid again to confirm the live connection. **Settings → Touch input** shows **Edge Direct active** and the Settings gear gains a green dot after a direct contact. Reconnecting resets this check.
5. With the ship parked, bring Star Citizen to the foreground. Check page taps, scrolling, ship rotation, steering and the game menus. Edge Direct still needs [physical Edge and in-game verification](docs/validation-0.7.1.md).

To return to ordinary touch, use the mouse to choose **Touch input → Windows**. Closing Odyssey also releases the touchscreen, leaving the saved preference intact. USB sharing persists until you undo it. See [removing Odyssey](#removing-odyssey).

## Hybrid power management

Open **Settings → Key bindings → Power pips**. Existing profiles keep their shortcuts, including empty assignments. To use the 13 supplied bindings, select **Power defaults**, check that **Keyboard shortcuts** is on, then choose **Save changes**. This leaves General bindings alone. New installations start with the [5.0 defaults](docs/bindings.md#power-allocation).

From a live cockpit, open **Power Management → Sync** on either MFD. Match each system’s current count and limits to the ship and tap **Save estimates**. Use **+**, **−**, **Max** or **Min** to adjust weapons, thrusters and shields. One press sends one command. See the [power guide](docs/controls.md#hybrid-power-management) for reset and resynchronisation.

Odyssey saves estimates per reported ship variant. Recalling one never sends inputs. Star Citizen 5.0 reports on/off states but no allocation counts. Sync again after changes outside Odyssey or whenever the two displays differ.

## Cockpit features

- **Settings → Instrument showcase** previews all 20 themes with isolated Power, Configuration and Diagnostics controls. Each power pip has one continuous bar. The live 5.0 telemetry feed reports system switches and drive status without per-system pip counts.
- **Settings → Cockpit preferences → Display** offers Eco, Standard and High rendering, plus separate **Reduce motion** and **Reduce effects** controls. Standard is the default. Try Eco first if the game and WebView compete for GPU time.

- **Master mode** cycles the ship’s mode from the lower left of the projection, the LAND and quantum strips, and the gunner toolbar. Use the advertised SDK action or assign the same **Cycle Master Mode (Short Press)** shortcut in the game and **Settings → Key bindings**.
- **All doors**, **Door locks** and **Item ports** each have one toggle. Door readings come from the ship. The SDK does not report item port position.
- Boost exhaust eases between readings and fades on release. High-G alerts have been removed. Live and recorded acceleration remain available.
- **Settings → Cockpit preferences** controls night brightness, automatic quantum view, operator layouts, pinning, swipe favourites and six QCK positions per ship and seat.
- **LAND → 3D** lets you spin the ship over a level reference with location colours. Tap the checklist to choose its items. The five-second radar trace, clearance trend and touchdown grading use measured values.
- **Quantum Travel → Expand quantum view** opens a full-width transit display. The **Quantum** demo exercises the entry, countdown and return.
- **LOG → Debrief & replay** opens the local flight recorder. Inspect the last minute without affecting the live display or sending commands. Session summary history is opt-in.

## Try the landing assistant

Use **Settings → Landing** in Demo to fly a simulated Origin 600i approach. Try **Dual** to see the side and 45° views together. **Fast descent** demonstrates the warning sequence. **Exit** restores both of your MFD pages. No demo action sends a command to the game.

In flight, tap **LAND** above the ship, deploy the gear or descend steadily below 500 m. Adjust both automatic triggers and the four ship-size profiles in **Settings → Guidance**. The grid is a height reference. The estimate uses the ground directly below you and cannot identify landing pads, slopes or obstacles ahead. **Gear**, **VTOL**, **Lights** and **ATC** require a tap. The model geometry is static, so check the Gear tile for reported deployment.

Use [the controls guide](docs/controls.md) for survival alerts, voice tests, boost and weapon readiness. Tap the server icon next to the link for a minute of network and frame-rate history. Live graphs require **Game Telemetry Debug Info** in Star Citizen.

## First flight

1. Open Odyssey. Before you save a display pin, the app chooses the first 2560 × 720 screen. Use **Settings → Enforce display** to pin the Edge. Start with `odyssey.exe --windowed` to bypass display selection and Edge Direct for one launch.
2. Try **Demo**. It opens a simulated Origin 600i cockpit and sends no game inputs. Use the gear menu to choose **Cockpit**, **Landing**, **Quantum**, **On foot**, **EVA** or **Gunner**. Tap a page name to choose a display. The arrows cycle pages. Try **Missile test**, **Decoy** or **Noise / Chaff** to preview warnings and animations.
3. In Star Citizen, go to **Options → Comms, FOIP, VR & Head Tracking**. Leave **Local Services Access** on **Local Only** and switch **Game Telemetry** to **Yes**. In Odyssey, tap **Demo**, paste the **Game Telemetry Passphrase** and press **Connect**. The default local port is 2942. **Save on this PC** starts on in Windows. Switch it off first for a one-time connection. Use only the telemetry passphrase. Your RSI account password is never needed.
4. Enter a pilot seat. **Live** indicates fresh telemetry. **Armed** means Odyssey has enabled SDK actions advertised by the game. Enable **Game Telemetry Actions** in Star Citizen too. Odyssey defaults to SDK actions on and remembers your choice in the connection panel. See [telemetry and command availability](docs/telemetry.md).
5. Tap either MFD title → **QCK**. Choose **Flight** for countermeasures, cruise, ATC, lights, gear, doors, port locks and the map. **Systems** contains flight ready and the power switches. A bright notch on a tile indicates a reported active state. Counts come from the countermeasure readout.
6. Check **Settings → Key bindings** against the [5.0 keyboard reference](docs/bindings.md). **Keyboard shortcuts** start on for new Windows profiles. Configured keys take priority for QCK taps. The door toggles and short-press master mode have no preset key. Assign matching keys in both apps or use an advertised SDK action. For read-only use, disable both keyboard shortcuts and SDK actions.

## Updating Odyssey

Close Odyssey first. Back up `%LOCALAPPDATA%\Odyssey` before testing a beta if you plan to roll back. Earlier versions may reject new settings fields. Run Setup under the same Windows account to reuse the saved profile and model library. When moving from a portable build, use Setup’s folder import for any models beside the old executable. If your launch watcher points to an older folder, uninstall it there and reinstall it from the new folder.

Older display pins and shortcut assignments carry over. Edge Direct requires its own test and opt-in. Builds before 0.4 kept the telemetry passphrase in memory, so enter it once for this release. **Forget passphrase** removes the saved copy while keeping the current connection. **Use demo** disconnects. Launch `odyssey.exe --demo` for one session without auto-connect.

Odyssey stores [WebView2 user data](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/user-data-folder) in `%LOCALAPPDATA%\Odyssey\WebView2`. This avoids the older startup error about creating a browser data folder under Program Files. Existing `controls.json` beside the executable is imported if the Windows account has no saved Odyssey keyboard profile.

## Removing Odyssey

1. If you enabled Edge Direct, select **Touch input → Windows** with a physical mouse, then close Odyssey. If you installed the [launch watcher](#optional-launch-with-star-citizen), run its `-Uninstall` command.
2. **Undo USB sharing before uninstalling Odyssey.** Open **Start → Odyssey → Set up Edge Direct (Beta)**, choose **U** and confirm the original USB bus ID. Portable users can run `.\Edge-Direct.ps1 -Configure` and choose **U**. Follow the [recovery guide](docs/edge-direct.md) if the device has moved.
3. Remove **Odyssey (Beta)** through Windows **Installed apps** or delete the extracted portable folder after preserving any local models. The uninstaller leaves the user profile, model library and usbipd-win in place. If the USB service was dedicated to Odyssey, you can uninstall it separately after undoing sharing.

## Optional launch with Star Citizen

Open PowerShell in `%LOCALAPPDATA%\Programs\Odyssey` or the extracted portable folder. First check the bundle, then install the current user's watcher.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Watch-Odyssey.ps1 -Check
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\Watch-Odyssey.ps1 -Install
```

The script checks for a new `StarCitizen.exe` process in this Windows session every three seconds. It starts the adjacent `odyssey.exe --background` when needed, leaves existing instances alone, and respects closing Odyssey until a new game process starts. It installs one shortcut in your Startup folder and starts watching immediately. It leaves the game and Odyssey running on uninstall. Repeat `-Install` from a new folder after moving the application. Use `-Uninstall` to remove the shortcut and stop the installed watcher. With no switch it runs in the console until Ctrl+C.

The script is unsigned. If Windows blocks a downloaded file, check the source and your organization's policy first. The watcher does not require admin access or a permanent policy change.

## Stations and display recovery

When telemetry reports vehicle controls, Odyssey shows the cockpit and restores your two MFD pages. Walking aboard or riding as a passenger keeps the pilot view until controls become available. Operating a turret opens a separate gunner station with weapon readiness and available firing settings. On foot and in EVA, the left panel shows location and environment, the center shows a rotatable pilot with vitals, and the right panel shows the tracked objective, timer, balance, CrimeStat and local law. **Performance** and **QCK** open on demand. Unavailable readings disappear.

The Windows pin keeps Odyssey fullscreen above ordinary windows. System dialogs and other topmost apps can still appear. If Windows removes the Edge, Odyssey minimises and waits for the saved display. To recover after a cable or dock change, close Odyssey using its taskbar icon, then open **Start → Odyssey → Odyssey (windowed recovery)**. Portable users can run `odyssey.exe --windowed` from its directory. Use **Enforce display → Unlock display** or choose the new monitor.

The built-in pilot is an original 3D anatomical projection. Its whole-body tint follows the reported health gauge. Downed and death events briefly display a warning. The 5.0 data does not locate injuries. To substitute your own model, put a trusted self-contained, upright, posed `pilot.glb` in `SCmodels` and restart. Face forward along +Z with +Y up. Bake the pose into static meshes. The hologram uses geometry and normals, so textures, skinning, and animation clips are unnecessary. A failed load falls back to the built-in pilot.

## Cockpit sounds

Open **Settings → Audio alerts**. Tap **Test** for each cue, adjust the master volume, and tap individual names to mute them. New profiles use 55% volume. The 38 British English callouts play offline. Choose groups in **Settings → Guidance → Callouts**. Muting spoken ship alerts restores the three alert tones and silences the spoken boost warning. Survival alerts are active only on foot and in EVA. The incoming missile alert and red warning follow the game's MISL light. The warning shows remaining decoys and noise when supplied. The feed has no missile range, bearing or impact countdown. In a live cockpit, a drop in charges of the same type triggers a brief hologram effect. This is an inference from inventory changes. A tap alone cannot confirm deployment. Shield break watches for a charged face or total dropping to zero and ignores deliberate power-downs and NAV mode. Low hull uses reported vehicle health, initially 30% or less. The low hull threshold is adjustable. Cues have cooldowns and re-arm once their conditions clear. Brief events between delivered frames can be missed.

## The center display

Open **Settings → Ship model** or tap the ship name to choose a GLB or restore automatic selection. A lock next to the name indicates a manual model override. The underlying live data always belongs to the actual vehicle. **Settings → Manufacturer theme** has 19 colour swatches. **Automatic** follows live class, manufacturer and display name independently of manual model selection. A ship change clears a manual model override. Demo follows its selected model. The default pilot, standby and unknown-ship palette is monochrome with coloured instrument accents. Use **Monochrome** to keep that palette on known ships. A manual colour choice applies to all stations. [Palette and visual references](docs/references.md) explain the 20 model prefixes.

Drag horizontally or vertically through 360° to orbit, twist two fingers or Shift+drag to roll, pinch to zoom, and double-tap to reset. The [mouse wheel](docs/controls.md#mouse-wheel) also zooms after a left click. **Demo → Orbit** runs one inspection turn. The center camera starts 45° above the ship. The glass panels turn with it, the labels stay upright, and the model scales to keep its silhouette inside the glass. The **Self Status** and **Shields** MFDs mirror the center projection. **Follow heading** smooths turns over one nominal telemetry interval (50 ms). Readouts, warnings and actions use the latest received state. The reduced-motion setting skips interpolation.

The game can supply a bubble, two shield faces or four faces. The **Hull** reading uses the game's overall vehicle health, including equipment. The ship changes from the manufacturer colour to amber below 85% and red at or below 50%. These are Odyssey's display thresholds. The API gives no individual hull damage locations, pitch or roll.

## Screens and telemetry

| Display | What the live app shows |
| --- | --- |
| Power Management | Weapons, Thrusters, Shield, Quantum, Radar, Life support, Coolers. Quantum displays the drive state. Power plant, gravity and emitters appear above. Tap an enabled switch or icon to send its mapped action. Windows also shows estimated pip counts for the first three systems after Sync. |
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

The desktop app uses one model folder at a time. An explicit `--models PATH` takes priority over `ODYSSEY_MODELS`. Either override selects that exact folder, even when empty. Without an override, Windows looks for the first folder with an indexable GLB in this order.

1. `%LOCALAPPDATA%\Odyssey\SCmodels` (**Start → Odyssey → Ship models**)
2. `SCmodels` beside `odyssey.exe`
3. `%USERPROFILE%\Developer\SCmodels`
4. `SCmodels` in the current working directory

Keep the full collection together. Even a single eligible file in the Windows library selects it ahead of the legacy folders. Restart after changes. The app indexes self-contained GLBs directly in the selected directory and skips subfolders and symbolic links. Filenames can contain ASCII letters, digits, hyphens and underscores before the `.glb` extension.

A class such as `ORIG_600i` maps to `orig_600i.glb`. The Idris-P also matches the local `aegs_idris_p_fw_25.glb` when no exact base file exists. The Idris-M stays separate. Search accepts punctuation such as `Idris-P`. The app also tries a normalized display name, known aliases and a model family match. Variants may share a base hull. Use the ship selector to correct a mismatch. Only load trusted local files.

## Local data and controls

The Rust host requests public market data over HTTPS from `api.uexcorp.uk`, including in desktop Demo. Inspecting a material or viewing unsold cargo requests advertisements by UEX item ID. The game feed, search text, quality, quantities, bids entered by hand and location stay on this device. Bulk snapshots live in `%LOCALAPPDATA%\Odyssey\Industry`. Favourites and recent selections use WebView storage. Cargo and individual ads stay in memory.

The Rust host reads the local game service through CIG's [5.0 SDK](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/). The desktop app sends no telemetry to an external service. Replay samples stay in memory. **Save locally** in LOG stores a limited session history on this device, including place and objective names. Use LOG to clear it. Windows can save the game telemetry passphrase separately for this account. Disconnect by selecting **Use demo** or exiting. Loss of fresh telemetry removes readings and disables live controls. No telemetry event presses a key. The app sends a single action only on user input and does not retry rejected actions.

Press Win+R and open `%LOCALAPPDATA%\Odyssey`, or use **User → Open profile.cmd** in the portable folder. The version-independent [user profile](docs/controls.md) stores port, SDK preference, MFD pages, per-variant pip estimates, theme, heading, guidance and alert options in `settings.json`, shortcuts in `controls.json` and the display pin and touch source in `display.json`. `telemetry.dpapi` is the optional Windows-protected secret for this user and port. Keep the profile in place across upgrades. When moving to another PC, copy only preferences and re-enter the passphrase. Choose the new display if needed. Keep personal models and credentials out of source control. Never include a passphrase or a live telemetry dump in a public report.

## Build and verify

See [0.7.1 validation and hardware checks](docs/validation-0.7.1.md). The executable contains the frontend, 38 spoken cues, three alert tones and fonts. Rust owns the window, indexed model file access, gRPC connection, stale-frame checks, actions and Windows input. The embedded WebView2 UI uses Three.js, the meshoptimizer decoder and a custom normal/depth shader. The renderer combines static geometry per ship, renders the 840 × 538 cockpit and 1120 × 538 landing views with supersampled hulls and avoids idle redraws. The host wakes on new telemetry and sends the newest view if the UI falls behind. No Node server is needed for desktop use.

Use current stable Rust with the MSVC build tools on Windows, Node 24 or newer, npm, Git and `protoc` on PATH. From the source folder run the following commands.

```sh
npm ci
npm run build
cargo test --locked
cargo build --release --locked
```

Run `target/release/odyssey.exe` on Windows or `target/release/odyssey` on macOS. The manual Windows workflow in `.github/workflows/windows.yml` produces an MSVC build with documentation and notices. The per-user installer uses NSIS and `scripts/odyssey.nsi`. The supplied portable build was cross-compiled for x86_64-pc-windows-gnullvm and includes the matching x64 WebView2 loader. It is unsigned. The owner confirmed the mouse wheel and F5 fixes on a Windows PC. [Other Windows and Xeneon Edge checks](docs/validation-0.7.1.md#checks-still-needed-on-windows) are still open.

Run `npm run showcase` to capture every style in Chrome or `npm run showcase:export` to generate a standalone, offline instrument preview under `dist/`. The local development preview uses `npm run preview` and serves simulated data on the loopback interface. It uses `ODYSSEY_MODELS` or the home directory's `Developer/SCmodels`. The browser test harness needs local Google Chrome. Run `npm test` for touch, display and simulated IPC checks, `npm run models` to exercise the GLB catalog, `npm run clearance` for hull-to-glass fit, and `npm run render` for a native-resolution screenshot. Run `npm run motion` to measure animated WebGL submissions at 2560 × 720 in hardware-accelerated Chrome with the Arrow, 600i, Polaris, pilot and, when available, Idris-P. This uses a simulated 20 Hz stream and measures browser timing. Physical panel and in-game frame rates can differ. Rust tests use CIG's local mock game service. The reference captures used for comparison are linked in the documentation.

The taskbar icon and Settings mark share the original vector source in `assets/odyssey.svg`. Run `npm run icons` with Chrome to regenerate Windows icons. On macOS this also produces the app icon using `iconutil`.

The unmodified SDK license and notice are in `src/telemetry/` in source and beside the Windows executable in packaged builds. See [third-party notices](licenses/README.md). All original ship files remain outside the source tree.
