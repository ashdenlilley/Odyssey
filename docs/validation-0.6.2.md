# Odyssey 0.6.2 verification

This release addresses an arrow appearing after Xeneon Edge touches with both 0.6.1 switches enabled and **No hidden pointer before touch** in the status line. The old status could mean that Windows had already moved the pointer off the game or that Odyssey had no recent hidden reading. It did not identify the cause on the physical PC.

## What changed

- **Pointer protection** replaces both switches. A profile with both on maps to **Enhanced**. Recovery off maps to **Off**, including old profiles with Hide arrow still checked. **Standard** is the default for new profiles. Pinning, mouse exclusion and keyboard focus protection remain independent.
- Windows touch handling uses a snapshot from the native contact instead of waiting for the queued UI event. A brief move to the Edge no longer erases a recent hidden game pointer. The popup can clear its own cursor again. Only a verified hidden game pointer followed by a new, persistent Windows arrow in the game can start system-wide hiding in Enhanced. A visible game cursor, detected menu, focus change or stale sample blocks new protection.
- A hidden pointer outside the game or Windows touch suppression alone permits a local clear and one short game refresh check. Neither can authorise the system-wide helper. See [controls and limitations](controls.md#pointer-recovery-and-game-menus).
- During a check, cursor and menu reads use a 20 ms interval. Routine process and window checks use 125 ms, with immediate checks on changes. Diagnostics stay in memory and are sent to the interface only while display settings are open. There is no new background service. These are scheduling intervals, not measured latency or CPU usage.
- SDK actions default to enabled for a valid profile with no saved preference. Prior releases kept the choice only for the current session. The new choice persists. Star Citizen must allow the action. Connecting, receiving a reading or changing this setting never issues a command.

## Automated and visual checks

| Check | Result |
| --- | --- |
| Rust tests on macOS | 64 passed. Cases include repeated and delayed touch, custom and existing menu cursors, stale samples, weak readings, helper release, display preference changes and SDK loopback. |
| Rust formatting and Clippy | Passed with warnings denied on macOS and the Windows x64 cross-target. Windows-specific paths compile but did not run on Windows here. |
| Full frontend suite | Passed, including the three modes, diagnostics when opening and leaving settings, native contact cancellation, SDK on and off states, QCK, landing, ship rotation, replay, alerts and theme coverage. |
| 2560 × 720 | Reviewed the expanded diagnostics in Chromium with five-digit counts. All modes fit the dialog. |
| Release builds | Windows x64 and macOS compiled. |

## Physical check on the gaming PC

1. Quit Odyssey before replacing the old files. Keep **Settings → Key bindings → Keep game focused** on. Check **Settings → Enforce display → Pointer protection**. The previous two enabled switches should select **Enhanced**.
2. With the ship parked, close the game menus and verify the pointer is hidden. Look around while tapping an MFD ten times. Rotate the ship, scroll a list and try two fingers. Check steering, focus and arrow visibility.
3. Open mobiGlas, map and inventory separately. Move the cursor, touch the Edge and check that the menu cursor stays usable. Test window switching. Use **Show pointer** or switch applications if needed. **Standard** disables the desktop-wide fallback.
4. If the arrow reappears, Alt+Tab into Odyssey to avoid registering another protected touch. Open **Settings → Enforce display → Diagnostics**. Record **Last check** and the four counts. A local clear or refresh request records an attempt, not an observed on-screen result.
5. With **Game Telemetry Actions** enabled in Star Citizen, check that the connection panel offers **Disable SDK actions** when actions are available. Verify a deliberate SDK-only tap while parked. Disable SDK actions, reconnect and check that the preference remains off. Keyboard bindings are independent.

The Windows driver, actual menu overlays, in-game command acceptance and CPU overhead on the gaming PC remain unverified. The SDK pause flag does not identify every overlay. Very short key presses or custom menu bindings can evade detection.
