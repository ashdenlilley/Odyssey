# Touch controls, guidance and alerts

Tap either MFD title and select **QCK**. Both displays share one set of bindings. On foot, in EVA or at a turret, tap **QCK** on the top bar for the available station shortcuts. The [5.0 binding table](bindings.md) lists the default keys and the corresponding telemetry actions.

On a fresh Windows install keyboard shortcuts and focus protection are **on**. Without a saved passphrase Odyssey starts in Demo, which sends no inputs. The macOS build can edit a profile and preview controls but cannot send Windows key presses. In Windows, connect to live telemetry and keep Star Citizen in the foreground. Close chat and menus before trying a shortcut.

## Change a shortcut

1. Open **Settings → Key bindings** and check the **Keyboard shortcuts** switch.
2. Choose a command and set the same key and modifiers you use in Star Citizen. The game distinguishes left and right modifiers.
3. Tap **Save changes**. Odyssey validates the profile and applies it immediately. Clearing a binding removes the keyboard shortcut. To return to the built-in QCK bindings, tap **Restore defaults**, then save.
4. After returning focus to the game, test a low-risk action such as the headlights while parked. A Windows delivery confirmation cannot tell you whether the game accepted the input.

Some commands, including the door toggle, have no default key. Assign the same unused chord in both Star Citizen and Odyssey, or use the advertised telemetry action when available. Configuring Odyssey leaves your game settings untouched.

Each keyboard tap sends one press and release. There are no keyboard macros, repeat loops, charged holds or telemetry-triggered inputs. For a charged radar ping, enable [direct telemetry actions](telemetry.md), touch and hold **Ping**, then release to send the duration. This requires a game session that advertises held ping. A short keyboard tap alone may not charge a ping.

To run read-only, turn off **Keyboard shortcuts** and leave telemetry actions disabled.

### Doors, locks and ports

Use **QCK → Flight**. Tap **All doors** to open or close them, **Door locks** to lock or unlock them and **Item ports** to change the port locks. Only the [two door states](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/api/sc-game-telemetry-v1/messages/vehicledoorstate/) have live readings. The buttons wait for telemetry to update their badges. Configuration shows an action without a switch position when the reading is unavailable. The Controls page combines the two command routes for each of these toggles, giving an assigned key priority.

Existing one-way bindings stay in the old profile for compatibility. They cannot trigger a toggle. Existing pinned shortcuts migrate to the matching toggles. If two pins collapse to one, the vacant position gets an unused default shortcut.

### Master mode

Tap **Master mode** in the lower left of the centre projection, beside the LAND or quantum footer, or in the gunner toolbar. The label follows the reported mode and shows **Switching** while spooling. **Cycle** means the mode reading is absent. The game determines which seats can change mode.

Use **Enable SDK actions** when Star Citizen advertises `v_master_mode_cycle`. For keyboard control, bind **Cycle Master Mode (Short Press)** in the game to an unused shortcut, then assign it in **Settings → Key bindings → Master mode**. The game's [long-press B action](https://github.com/bshehram/starcitizen-moza-hotas/blob/e29c5346b8500a8cc08421b62150f304f44092c8/reference/SC_KEYBINDS_DATABASE_v5.0.md#L290-L291) is separate. Odyssey sends one tap.

## Cockpit preferences

In **Settings → Cockpit**, tap **Night mode** to toggle dimming. The adjacent percentage cycles through 40%, 55%, 70% and 85%. The central alert and missile warnings retain full brightness.

**Operator layouts** defaults to **Suggest**. When the game changes operator mode, a brief header button offers a display pair. **Auto** temporarily applies the pair to unpinned displays. **Off** leaves the choice to you. Pin a side to protect it from automatic operator changes. LAND and the optional quantum view temporarily use the full width. Operator layouts never send game input.

**Pinned QCK** has six positions. Tap a position and then any of the 16 QCK commands. Selecting another pinned command swaps the two. **Swipe pages** lets you select up to twelve MFD pages in the order you tap them. Swipe across the display to step between favourites or remove every favourite to disable this gesture. The footer arrows still step through all pages.

Odyssey remembers the selected pages, configuration tabs, QCK banks, pins, favourites and camera angles by ship class and seat name, if available. Drag to turn the cockpit projection through any angle, twist with two fingers to roll and pinch to zoom. A double-tap resets the current camera. The ship follows the reported heading when enabled. Live pitch and bank remain unavailable.

The illuminated control state comes from telemetry. A dashed outline means the app is waiting for a change after sending a command. The outline clears on a changed reading, a rejected action or a timeout. ATC still has to approve a landing. Select **Settings → Alert history** for this seat’s warning timeline.

## Quantum travel and LOG

**Auto quantum** opens the transit display on alignment or travel. **Exit** dismisses it for this trip. On the Quantum Travel page, **Expand quantum view** opens it manually. The observed progress bar starts at the first valid distance received during this leg. Arrival time and distance disappear when unavailable. Cooldown keeps the display open until the drive returns to idle or off. Early exits are inferred from a previous ETA over eight seconds with over seven seconds still remaining. A gap over 2.5 seconds clears that comparison.

**Flight log** opens LOG from Settings or the pilot toolbar. Use the channel buttons and slider to review a read-only snapshot of the previous minute. **Latest** rejoins the live stream. New samples continue to arrive while paused. **Save locally** retains summaries for up to twelve sessions in local browser storage, with up to 50 flights and 100 recent events per session. Demo recordings and replay samples stay in memory. Low reserve warnings start at 15%. Hydrogen burn and endurance require at least 15 seconds of suitable observed usage. Burn is expressed as percentage points of the tank per minute.

## LAND and the landing demo

Tap **LAND** above the ship to open the approach display. **EXIT** returns to your two MFD pages. These buttons change Odyssey’s display only. To lower the gear or request landing clearance, use the separate controls on the right.

- **Approach** shows radar height, vertical speed and estimated time to ground when the readings are available. The estimate assumes a steady descent over level ground. Radar measures directly below the ship and cannot detect an obstacle ahead or locate a landing pad.
- **Side**, **3D**, **Top** and **Dual** select the model view. Dual shows Side and 3D together. Drag sideways for a full orbit. Vertical drag in 3D adjusts the elevation from 15° to 75° around the initial 45° view. Ground colour identifies a place, independently of approach warnings. Tap the checklist to choose gear, lights, VTOL and coupled checks. The height ruler gives more space to the final 100 m and tops out at 600 m. Read the numeric radar height for the actual distance.
- **Gear**, **VTOL**, **Lights** and **ATC** use the same bindings and telemetry actions as QCK. **ATC** requests landing clearance. If a button says **Assign key**, tap it to open that binding. Gear retraction or touchdown returns you to the cockpit.

To try it without sending commands, choose **Settings → Telemetry → Use demo**. This disconnects live telemetry. In **Settings**, tap **Landing** in the Demo row for a 67-second approach with spoken height calls. Tap **Fast descent** in LAND for a 40-second approach that triggers sink rate, terrain and pull-up warnings on the default Large profile. In the demo you can also tap **LAND → Fly approach**, then **Restart approach** to repeat it. **EXIT** stops playback. **Gear**, **VTOL** and **Lights** change the simulated ship only. Return to **Settings → Telemetry** to reconnect.

### Settings → Guidance

Changes save automatically. You can also open **Guidance** from the right side of LAND.

- **Landing** lets you switch **Gear deployed** and **Sustained descent** on or off independently. By default, LAND opens when you deploy the gear in flight or descend at least 1 m/s for 1.5 seconds at or below 500 m. Use **Below** to adjust the entry height in 50 m steps from 50 to 3,000 m. After **EXIT**, cycle the gear or climb away before trying automatic entry again. Manual entry stays available.
- **Auto class** uses the ship reported by the game. Choose **Small**, **Medium**, **Large** or **XL** to override it. **Caution** and **Urgent** set how many seconds before estimated ground contact each warning starts. Higher values warn earlier. Terrain and pull-up warnings also work outside LAND with both automatic triggers off. See [ship classes and warning rules](ship-classes.md).
- **Pilot survival** controls alerts on foot and in EVA. Tap the alert banner to jump here. Adjust health, blood oxygen, core temperature, heart rate, hydration, nutrition and radiation thresholds, or disable individual conditions. Radiation uses the game’s raw reading. **Unsafe atmosphere** describes the air outside your suit. **Incapacitation** covers downed and death events.

### Callouts and muting

Open **Settings → Guidance → Callouts** to switch spoken alerts by group. **Test** plays one example at the current volume. A higher-priority warning can interrupt a height call.

| Group | Spoken alerts |
| --- | --- |
| **Height calls** | LAND crossings at 500, 100, 50, 20 and 10 m, plus touchdown |
| **Terrain** | Terrain, pull up, gear, sink rate, clearance falling, unstable approach and the game’s PROX warning |
| **Flight & fuel** | Stick shaker, atmospheric entry, hydrogen and quantum reserves |
| **Quantum** | Drive spooled, calibration, 30-second arrival, estimated interruption and cooldown |
| **Ship alerts** | Boost depleted, incoming missile, shield break and low hull |
| **Survival** | Enabled pilot survival warnings |

Switching off **Ship alerts** silences the boost call and restores the original tones for the other three warnings. In **Settings → Audio alerts**, tap an alert name to mute its voice and tone individually. Use **+** and **−** to change the low-hull threshold. Set **Alert volume** to **0%** to silence all voices, tones and tests. Visual warnings remain available.

## Boost, weapon readiness and server performance

- **Boost** shows the remaining reserve under the cockpit hologram and in LAND. Outside LAND, the exhaust eases into changes in output, with a bright core and a fading plume. Reduced motion uses a static cue. **Flight** shows active and critical status. Of the 177 local models, 128 have identifiable rear thruster groups. The remaining models use a single aft glow. A critical reading or empty reserve triggers **Boost depleted**. To preview the exhaust, use **Settings → Boost** in the cockpit demo with a ship model loaded.
- **Weapon Config** lists each gun as **Ready**, **Not ready** or **Off** when the game reports its state. The cockpit model groups weapons by name. A count of **2/3** means two of three reporting weapons are ready. Marker locations group the readings visually. The game does not report mount coordinates. The gunner station also shows readiness.
- Tap the **server icon** beside the connection indicator, choose the **Performance** MFD, or open **Performance** on foot or in a turret. Enable [Game Telemetry Debug Info](telemetry.md) in Star Citizen for up to 60 seconds of server FPS, latency, packet loss and client FPS history. Gaps mean no sample was available. The demo uses simulated history.

Odyssey grades the server icon by the worst available server or network reading. **Stable** means no reported metric has reached a warning threshold. Client FPS does not affect the grade. The icon stays ungraded when all three readings are missing.

| Reading | Strained · amber | Poor · red |
| --- | --- | --- |
| Server FPS | Below 20 | Below 10 |
| Latency | 100 ms or more | 180 ms or more |
| Packet loss | 1% or more | 3% or more |

## Local profile

Press **Win + R**, enter `%LOCALAPPDATA%\Odyssey`, and press Enter to open the Windows profile folder. Each Windows account gets its own copy. The macOS preview keeps keyboard settings in `~/Library/Application Support/Odyssey/controls.json`.

| Windows location | Purpose |
| --- | --- |
| `%LOCALAPPDATA%\Odyssey\settings.json` | Telemetry port, save choice, MFD pages, tracking, colour theme, LAND view, guidance and audio preferences |
| `%LOCALAPPDATA%\Odyssey\telemetry.dpapi` | Optional user-protected passphrase for the saved port. Never distribute this file. |
| `%LOCALAPPDATA%\Odyssey\controls.json` | Keyboard shortcuts and focus protection |
| `%LOCALAPPDATA%\Odyssey\display.json` | Saved display device path, mouse protection and cursor recovery choices |
| `%LOCALAPPDATA%\Odyssey\WebView2` | The embedded browser's [user data folder](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/user-data-folder), including local display preferences |

If an older build reports that Edge cannot create `odyssey.exe.WebView2` under Program Files, open the updated executable. It directs WebView2 to the current user's local folder, so the installation directory can remain read-only. Old WebView2 data stays in place. You may need to choose your display preferences again.

When the per-user keyboard profile is missing, Odyssey imports an existing `controls.json` beside the Windows executable without changing that original. Custom bindings, blank keys and both enable flags carry over. Unspecified keys in an existing profile remain unbound. A packaged example file is ignored. Once a per-user profile exists, it always takes precedence. To transfer an older profile afterward, exit Odyssey, back up the current file and copy your older `controls.json` into `%LOCALAPPDATA%\Odyssey`.

Settings saves use a temporary file in the same directory. A rejected profile or failed save leaves the active bindings unchanged. If another app changed the file, restart Odyssey before editing again. For manual changes, close Odyssey first. To reset the QCK shortcuts, use **Restore defaults** and **Save changes**.

A minimal profile with just one keyboard shortcut looks like this. It assumes you have also assigned Ctrl + Shift + L to the headlights in Star Citizen.

```json
{
  "enabled": true,
  "restore_focus": true,
  "bindings": {
    "lights": "Ctrl+Shift+L"
  }
}
```

Each binding accepts one main key with optional modifiers separated by `+`. Keys are case-insensitive. Binding identifiers in JSON are case-sensitive.

| Group | Accepted names |
| --- | --- |
| Modifiers | `Ctrl`, `Shift`, `Alt`. Use `L` or `R` prefixes such as `RAlt`. The default side is left. |
| Main keys | A–Z, 0–9, F1–F12, `Space`, `Tab`, `Enter`, `Backspace` |
| Navigation | `Left`, `Right`, `Up`, `Down`, `Home`, `End`, `PageUp`, `PageDown`, `Insert`, `Delete` |
| Number pad | `Num0`–`Num9`, `NumAdd`, `NumSubtract`, `NumMultiply`, `NumDivide`, `NumDecimal` |
| Punctuation | `Semicolon`, `Equal`, `Comma`, `Minus`, `Period`, `Slash`, `Backquote`, `BracketLeft`, `Backslash`, `BracketRight`, `Quote` |

Use one modifier from each family. Alt with Tab, Enter, Space, Delete or F4 is blocked. Punctuation follows [Windows virtual-key codes](https://learn.microsoft.com/en-us/windows/win32/inputdev/virtual-key-codes) and can vary by keyboard layout. Use `Shift+Equal` for a plus on a US keyboard.

## Enforce display

With Windows set to Extend, choose **Settings → Enforce display** and tap the Edge at 2560 × 720. The saved monitor identity is independent of desktop position. Odyssey covers the monitor above ordinary windows. [Windows controls window order](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwindowpos), so system prompts and other topmost windows can still appear. To move the window or use F11, choose **Unlock display**.

**Keep mouse off pinned display** returns the physical mouse cursor to the game window when it enters the Edge during live flight or turret operation with Star Citizen in front. The game window must be on a separate screen. This avoids clipping the desktop and leaves touch available. To use the mouse in Odyssey, Alt+Tab to it or disable the mouse option.

When Windows removes a pinned monitor, the app minimizes until it finds that device again. Sleep is detectable only if Windows removes the output. A different dock or port may change its identity. Close Odyssey from the taskbar, open its folder in File Explorer, type `cmd` in the address bar and press Enter. Run `odyssey.exe --windowed` and select the new monitor or unlock the old one. The override alone applies for one launch.

## Focus and troubleshooting

Odyssey uses a separate [non-activating window](https://learn.microsoft.com/en-us/windows/win32/winmsg/extended-window-styles) over the Odyssey client when Star Citizen is the foreground app. It consumes [Windows pointer messages](https://learn.microsoft.com/en-us/windows/win32/inputmsg/wm-pointerupdate) and sends contact coordinates to the UI without asking WebView2 to take focus. The connection icon changes to a green shield when that layer is active. The layer cancels unfinished contacts if focus changes. Keyboard shortcuts and focus protection have separate switches.

Test with the ship parked. Switch to Star Citizen and wait for the shield. Tap an MFD page, scroll a list and turn the hologram, then check that steering still works. If the shield never appears, check **Settings → Key bindings → Keep game focused** and save. Older profiles keep their saved value. Ensure the game is in front and the Edge is mapped to the correct touch display in Windows. A physical Edge test is required to confirm driver behaviour.

With **Keep game focused** (`restore_focus`) enabled, touching the Edge asks Windows to leave the game active. To type a passphrase or edit a key in Odyssey, first switch to Odyssey with Alt + Tab. If Windows reports that a click transferred focus directly from the game to Odyssey, Odyssey can request focus back once for that specific window within one second. A switch to another application cancels the fallback. See Microsoft’s [pointer activation](https://learn.microsoft.com/en-us/windows/win32/inputmsg/wm-pointeractivate), [window activation](https://learn.microsoft.com/en-us/windows/win32/inputdev/wm-activate) and [foreground focus](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setforegroundwindow) references.

Odyssey verifies the foreground window and executable name `StarCitizen.exe` immediately before submitting the chord to [Windows SendInput](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput). Windows routes input by focus, which can change between the check and delivery. Avoid switching applications during a tap. Release the bound key and held modifiers first. Keep the game and Odyssey at the same regular user privilege level.

### Pointer recovery and game menus

Keep **Settings → Key bindings → Keep game focused** on. The protected touch window leaves the game’s cursor alone. **Keep mouse off pinned display** only handles physical movement onto the Edge during flight. It is separate from cursor recovery.

**Settings → Enforce display → Cursor recovery** is on by default. In live gameplay, a protected tap after a hidden pointer starts an eight-second check. If a new standard Windows arrow appears over the game, Odyssey requests one [cursor refresh](https://learn.microsoft.com/en-us/windows/win32/menurc/wm-setcursor). A [public Xeneon Edge issue](https://jira.external-share.com/issue/8c03f3e8-a6ae-41cb-9622-39f98e413075/BGMR-20026) describes this behaviour. **Last check** records the outcome. No mouse movements or game keys are sent by recovery.

**Hide arrow** is an optional fallback and starts off for new and upgraded profiles. Enable it only if the Windows arrow persists while steering. After 250 ms of continued visibility following a refresh, a helper uses [MagShowSystemCursor](https://learn.microsoft.com/en-us/windows/win32/api/magnification/nf-magnification-magshowsystemcursor). This temporarily affects the whole Windows desktop. It leaves pointer shapes and speed unchanged. Keep it off if you use magnification or another cursor management utility. It cannot hide graphics drawn by the game.

The [5.0.5 SDK pause flag](https://github.com/cig-oss/starcitizen-sdk/blob/sc-5.0.5/crates/sc-telemetry-proto/proto/sc/game/telemetry/v1/types.proto#L692-L695) does not identify every overlay. Odyssey cancels a pending check and releases the guard on detected Esc, F1, F2, F11, I, F, Tab and Windows key presses, and before sending a map, mobiGlas or inventory command. Recovery waits at least two seconds after these detected menu inputs and requires another hidden pointer reading and a new touch. Very short presses, custom bindings and controllers can escape detection.

**If you lose the pointer in a menu**, tap **Show pointer** when Hide arrow is enabled, or switch away from the game. Turn off **Cursor recovery** if the problem repeats. Focus protection can remain on. When safe, close and reopen the affected menu. The helper also watches for focus loss, crossing onto another app, a custom cursor, loss of live gameplay, an expired 600 ms heartbeat or Odyssey closing. If both processes are forcibly terminated together, Windows may need a sign-out to recover.
