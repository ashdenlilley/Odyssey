# Odyssey 0.6.3 verification

## Direct input on Windows

Odyssey now receives UPDD Commander’s [TUIO 1.1 server output](https://support.touch-base.com/commander/features/touch-function/tuio-interface/) over local UDP. The optional input source applies to the pinned display. The UPDD driver and Commander are installed and licensed separately. This historical version has been superseded by [Edge Direct](edge-direct.md).

Windows touch remains the default. The test panel only draws incoming TUIO contacts until the user selects **Use UPDD**. Live input uses the same contact dispatcher as the previous Windows touch layer. Windows mouse and keyboard commands remain separate from this input source.

## Results

| Check | Outcome |
| --- | --- |
| Native suite | 73 tests passed on macOS. The Windows x64 cross-build and Clippy passed. Windows-only paths were compiled but could not run on this host. |
| Local UDP and TUIO | Simulated Commander frames crossed a real loopback socket. Covered simultaneous fingers, coordinate bounds, sequence numbers, out-of-order messages, loss, malformed packets, second sender, quiet heartbeats and restart. |
| Gesture safety | Preview does not issue a tap. Switching modes cancels held presses. Focus loss, timeout and display removal cancel active contacts. A busy port leaves the physical mouse recovery path available. |
| Saved display | Existing files default to Windows input. Re-selecting the same physical pin preserves the choice. Unpinning or choosing a different display resets it. |
| Browser suite | Passed at 2560 × 720. Tests included setup and retry, mouse fallback, duplicate touch suppression, source selection, disabled controls, panel exits and existing cockpit functions. |
| Release builds | Windows x64 and macOS compiled. Direct touch is Windows-only. |

The listener uses an IPv4 loopback socket only for testing or active direct input. It tracks one sender at a time. An empty heartbeat never enables a new profile. A missing heartbeat for 2.5 seconds cancels contacts. Idle heartbeats do not wake the UI. The receiver drops stale gesture events and bounds its queue. A local TUIO sender is not authenticated, so use the feature only on a trusted PC.

## What still needs hardware testing

No physical Xeneon Edge, licensed UPDD installation or live Windows Star Citizen session was available. The preview confirms coordinates. It cannot verify that Commander stopped posting equivalent Windows events. Test the driver during its evaluation period.

With the ship parked, confirm that two dots move independently in preview with Star Citizen focused. Activate with a physical mouse and check one MFD change per tap, a two-finger model rotation, continued steering and a usable pointer in mobiGlas, inventory and map. Stop Commander during a drag and confirm no action fires on release. Check the Edge reconnects to the same display pin. If input is unavailable, Alt+Tab to Odyssey, select **Windows** with the mouse and restore normal handling in Commander.
