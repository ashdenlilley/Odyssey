# Odyssey 0.6.4-beta.1 verification

## Scope

This beta replaces Odyssey’s mouse guard, cursor visibility helper, focus restoration, touch overlay and TUIO listener with an optional [Edge Direct input path](edge-direct.md). Ordinary Windows input remains available. USB/IP is provided by a separate installation of [usbipd-win](https://github.com/dorssel/usbipd-win/releases/tag/v5.3.0). Odyssey’s Rust code reads only the supported digitiser interface over loopback. Importing the controller takes **all** of its USB interfaces away from other applications temporarily.

## Checked during development

- 55 host Rust tests passed, including simulated USB/IP, HID decoding, device selection, preview and cancellation, profile compatibility, model discovery, controls and telemetry. The USB/IP peer returned a complete descriptor, two contacts and lifts, then disconnected. Negative cases cover the wrong or ambiguous device, changed bus, substitution during import, transfer errors, truncation and stale input. A saved pin from an older release never enables Edge Direct automatically.
- The decoder also accepted 539 reports from a [public Windows 11 capture](https://github.com/Myseri/xeneon-edge-multitouch-macos/blob/main/docs/xeneon_win11_unlock.pcapng). Hybrid reports with more than ten simultaneous touches were exercised synthetically. No trace or third-party driver implementation is embedded in the application.
- The browser suite passed, including 2560 × 720 setup, preview-only touch, test confirmation, release, status and page switching. A UI sample and a USB simulator cannot reproduce Windows focus, the hardware or game behaviour.
- Rust formatting and Clippy with warnings denied passed for the host and Windows target. The optimised x64 Windows build was cross-compiled on macOS. The local PowerShell parser recognised the six helper modes. The MSI digest matched the pinned upstream digest. Windows checks Authenticode before installation.
- The NSIS installer is per-user. Driver download is an optional, unchecked component. The model import uses a copy operation that fails if the destination exists. Private setup extracts missing GLBs with overwrite disabled. The deletion manifest covers application files only. The Windows workflow includes a clean setup, upgrade and uninstall check with a sentinel GLB. That Windows job was not executed on this Mac.

## Checks still required on Windows

1. Install without the driver first, import a folder and verify that **Ship models** in the Start menu opens `%LOCALAPPDATA%\Odyssey\SCmodels`. Replace a test GLB, reinstall, then uninstall. Verify that the customised file and profile survive. Check an existing `--models` or `ODYSSEY_MODELS` override separately.
2. On a dedicated test machine with a physical mouse, install the optional driver, check the Windows publisher and follow the [setup guide](edge-direct.md). Verify the inbound firewall block and confirm the correct touch controller before binding. Never share the main display controls.
3. Pin the Edge, run a test and allow it to expire untouched. Verify Windows touch returns. Repeat with two fingers, check position and orientation, lift both and keep the connection with a mouse. Check launch recovery, display sleep, disconnect, replug, cancellation during a gesture and a changed USB port.
4. In a safe in-game location verify continuous aiming, steering and game focus during controls, multi-touch rotation and scrolling. Confirm the game cursor remains visible in mobiGlas, inventory and map. Verify a switch to another application cancels any gesture. No physical input latency, game frame rate or cursor behaviour is claimed by the automated checks.
5. Return to Windows input, exit Odyssey and undo sharing before removing the application or its optional USB service. Verify the share and Odyssey firewall rule have gone. The uninstaller deliberately preserves user data and the separately installed service.

