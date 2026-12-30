# Edge Direct BETA · Windows x64 · 0.7.1

**Windows** is the default touch source. Edge Direct gives Odyssey exclusive access to the Edge’s USB touch controller while it is testing or connected. Windows and every other app lose touch from that controller until Odyssey releases it. The display still shows video. Keep a physical mouse and keyboard available.

This is experimental. No Edge Direct result with a physical Edge and Star Citizen is recorded for this build. Only the expected `27C0:0859` controller and digitiser layout are supported. A matching USB ID alone does not identify your monitor.

## 1. Install the USB service once

Use a trusted PC with Windows Firewall on and a dedicated [usbipd-win](https://github.com/dorssel/usbipd-win) installation. No WSL or paid touch driver is needed. If UPDD previously controlled the Edge, quit Commander and check UPDD Status. If it still owns the controller, use the [vendor’s uninstall instructions](https://support.touch-base.com/drivers/driver-installations/windows-desktop/quick-installation-guide/) and confirm ordinary Windows touch works before continuing. Leave other devices’ drivers alone.

Close Odyssey. Choose one installation route. Run any manual commands in **64-bit Windows PowerShell** in the folder containing `Edge-Direct.ps1`.

- **Windows setup** can download the official MSI. If you already installed it there, go to step 2. To run this step separately, use `.\Edge-Direct.ps1 -DownloadInstall`.
- **Offline ZIP** users can extract the entire package and run `.\Edge-Direct.ps1 -Install` to use the adjacent `Edge-Direct\usbipd-win_5.3.0_x64.msi`.

Both paths check the [WinGet SHA-256](https://github.com/microsoft/winget-pkgs/blob/master/manifests/d/dorssel/usbipd-win/5.3.0/dorssel.usbipd-win.installer.yaml) and Windows signature before opening the [official installer](https://github.com/dorssel/usbipd-win/releases/tag/v5.3.0). Accept the default installation location. Restart if requested. The helper skips an existing standard 5.x installation. Neither path shares a device.

## 2. Identify and share only the Edge

1. Open **Start → Set up Edge Direct (Beta)** or run `.\Edge-Direct.ps1 -Configure`. The first window lists matching controllers without making changes. If unsure, compare the list with the Edge’s USB cable disconnected and reconnected. Open the guide again to refresh it. Record the **BusId** that disappears and returns. Stop if you cannot identify it unambiguously.
2. Choose **S** to set up or recheck the Edge and enter the bus ID. With one available controller, Enter selects the displayed ID. Approve the Windows administrator prompt. Check the identifier in the elevated window and type the exact bus ID again to confirm. Keep all USB connections unchanged until setup finishes.
3. For manual setup, `.\Edge-Direct.ps1` lists devices without changing them. In administrator PowerShell run the following command, replacing `2-4` with the Edge’s actual bus ID.

   ```powershell
   .\Edge-Direct.ps1 -Setup -BusId 2-4
   ```

The installer adds a service and a [firewall exception for local subnets](https://github.com/dorssel/usbipd-win#how-to-install). Odyssey connects only to `127.0.0.1:3240`. Setup stops if there are other USB shares or policies. It adds an inbound block on TCP 3240 for usbipd, excludes loopback, checks the [effective firewall policy](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules) and tests the local connection before sharing the selected device. Existing rules stay unchanged.

The **share persists across reboots** and other local software can connect to it. Leave the firewall and block enabled. Do not open TCP 3240 to the network, force a driver change or use this setup alongside other USB/IP clients. Use Windows input if these checks fail.

### If setup retained a block

Leave the firewall and the Odyssey rule enabled. Close Odyssey and choose **S** again with the original Edge and bus ID. The helper rechecks a pending rule before sharing. For an existing share it verifies the recorded controller, port, share ID and effective block without binding again. If any of those identities conflict, setup stops.

A firewall failure names the stage and failed check. Record that message before closing the window. A policy that disables local rules, an inactive rule or a different network scope prevents verification. Do not open the port or share the device manually. If the message reports a share already exists and verification failed, use **U** for the original bus ID to stop sharing. See interrupted setup below for an unrecorded share.

## 3. Test with a physical mouse ready

1. Run Odyssey as your normal Windows user. Set Windows to **Extend**, landscape, 2560 × 720. In **Settings → Enforce display**, pin the active Edge.
2. Open **Settings → Touch input**. With **Windows** selected, click **Test Edge Direct**. The exclusive preview lasts 30 seconds. Drag a finger across the Edge, check that the dots follow it and test two fingers. Closing the panel or letting the timer expire ends the test.
3. After a successful contact, click **Keep Edge Direct** with the physical mouse before time runs out. Odyssey remembers this display and USB bus.
4. Tap the preview grid **again** after saving. Check for **Edge Direct active** in green and a rising contact count. A small green dot appears on the Settings gear. Test touches never count towards this confirmation.
5. With the ship parked, switch to Star Citizen and test page changes, swipes and ship rotation. Verify steering continues, the Windows arrow stays away during flight and the game cursor works in mobiGlas, the map and inventory.

### Read the status in Settings → Touch input

| Status | Meaning |
| --- | --- |
| Windows touch | Windows handles the Edge. Installing the driver and verifying USB setup alone leave this setting unchanged. |
| Edge Direct test | A temporary, preview-only trial is running. |
| Connecting to USB | Odyssey is opening the saved controller. |
| USB connected · Tap Edge | The controller is open. Tap the grid to confirm that direct touch reaches Odyssey. |
| Edge Direct active | Odyssey received a valid direct contact in this connection. Touch the grid again to verify current input. The counter starts over on reconnect. |
| Edge Direct offline or paused | Check the message, cable and pinned display. Use the mouse to retry or choose Windows. |

## Release, recover or remove

- **Return to ordinary touch.** Alt+Tab to Odyssey. Use the physical mouse to choose **Touch input → Windows**, or exit Odyssey. Allow Windows a few seconds to rediscover the controller. Exiting leaves the saved preference intact.
- **Recover a missing display.** Close Odyssey and run `.\odyssey.exe --windowed` to bypass the pin and Edge Direct once. Unpinning or choosing a different monitor clears the saved direct input choice. If the USB bus changed, undo the original setup before testing the new port.
- **Remove sharing.** Close Odyssey. Open **Set up Edge Direct (Beta)** and choose **U**. Provide the **original** bus ID and confirm. The manual equivalent in administrator PowerShell is `.\Edge-Direct.ps1 -Undo -BusId 2-4`, substituting that ID. Undo checks the stored share identity and removes the Odyssey firewall block only when there are no shares or policies left. To remove a dedicated installation completely, uninstall **usbipd-win** from Windows **Installed apps** afterwards.
- **Interrupted setup.** Leave the block enabled. Recheck `.\Edge-Direct.ps1`. If the verified Edge is still attached after Odyssey closes, run `usbipd detach --busid 2-4` with its current ID, then retry undo. If setup stopped before recording the share, inspect `usbipd state`. Only for the exact Edge share you just created, use `usbipd unbind --guid <PersistedGuid>` with its actual GUID, then retry undo. Never remove another device’s share. See [USB/IP state inspection](https://github.com/dorssel/usbipd-win/wiki/Automation).
- **PowerShell blocked.** Windows execution policy can prevent a script from starting, including from the Start menu. The shortcuts and elevated helper request RemoteSigned only for the PowerShell process. They do not edit the machine or user policy. Group Policy still applies. Run the read-only command from the app folder to see the message. Keep Windows input selected if scripts are restricted.
