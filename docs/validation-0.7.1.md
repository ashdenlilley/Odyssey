# Odyssey 0.7.1 verification

This patch fixes three problems found after the 0.7.0 release. The [0.7.0 report](validation-0.7.0.md) still covers Industry, the weapon-name fix and synchronisation. Unless stated otherwise, tests ran on an Apple M4 Pro with Chrome 159 at 2560 × 720. The local Windows packages were cross-compiled on macOS and are unsigned. Those tests never opened the app on Windows and had no Xeneon Edge or running game. The owner then [confirmed two of the fixes on a Windows PC](#windows-pc-check).

## Changes

| Change | Evidence | Limits |
| --- | --- | --- |
| **Mouse wheel.** `web/wheel.js` ignores the wheel and its button until a left click in Odyssey. A touch, an Edge Direct contact or a switch to another window ends that. | `scripts/wheel.mjs` covers each case. It fails without the guard and when any one part of it is removed. On the 0.7.0 page, rolling the wheel scrolled an MFD list and zoomed the ship. Pressing it while moving sideways changed an MFD page. In Chrome with another window in front, the old page scrolled 240 px and the new one did not move. Left drags still change pages and the wheel sent no game commands. | [Confirmed on the owner's PC](#windows-pc-check). How Windows routes the wheel during play was not observed. Auto-scroll from a wheel press could not be reproduced on the Mac. The test confirms that the press is cancelled. **Operator layouts** set to **Auto** still swaps pages when the game reports a new operator mode. |
| **Browser shortcuts.** The Windows app turns off WebView2's own shortcuts, including F5 and Ctrl+R. | The setting compiles and lints for Windows x64. In a simulated reload on 0.7.0, a live ship was replaced by Demo values because the app does not reconnect when the page starts again. | [F5 confirmed on the owner's PC](#windows-pc-check). Ctrl+R has no separate result. |
| **Weapon names.** First built after the 0.7.0 tag. This release gives the fix its own version. | See the [0.7.0 report](validation-0.7.0.md#weapon-name-fix-after-the-070-tag). `scripts/systems.mjs` and `scripts/stations.mjs` passed again. | Live cockpit and turret confirmation remains open. |

## Automated checks

- All 19 browser scripts passed with the local ship models and again with an empty model folder. `npm run check` passed.
- All 67 default Rust tests passed. Formatting and Clippy with warnings denied passed for the host and Windows x64.
- The optional live UEX test was not repeated. Its code is unchanged since 0.7.0.
- The Windows installer and ZIP passed extraction and checksum checks. Their app files match the build, and neither contains ship models, credentials or saved data.

## Windows build check

The [Windows build workflow](https://github.com/ashdenlilley/Odyssey/actions/runs/52726226607) passed at `a8a1fc8` on 30 December 2026. It was the first run on GitHub and used Windows Server 2025.

- The app compiled with MSVC and all 68 default Rust tests passed. Two of them exist only on Windows. They cover the saved passphrase and the selection of Edge Direct input.
- `npm run check`, both Edge Direct PowerShell fixtures and the launch watcher checks passed. The bundled USB driver installer had a valid signature.
- Setup installed the app, installed it again over itself and removed it. A test model file was unchanged throughout. An upgrade from 0.7.0 was not part of this check.

The workflow builds its own copy of the installer and never opens the app. It does not cover the mouse wheel, F5 or touch.

## Windows PC check

The owner tried 0.7.1 on their own Windows PC and reported on 31 December 2026 that the mouse wheel and F5 fixes both work. The report did not go through individual steps. Those without a result are listed under [checks still needed](#checks-still-needed-on-windows).

## Published release

[Odyssey 0.7.1](https://github.com/ashdenlilley/Odyssey/releases/tag/0.7.1) was published on 31 December 2026. Tag `0.7.1` marks `a8a1fc8`, the commit that the packages were built from. The release contains the same Setup file that the owner received for testing. Its SHA-256 is `e255dc2146269cd5f22b778d88a762aeabab2f1f5053faae6b266908d619985a`.

## Responsiveness

The three motion scripts ran after the other checks had finished. All seven ship, pilot and LAND scenes averaged 60 browser frames per second with no missed 60 Hz frame. Combat, quantum transit and approach also averaged 60. Repeated packets caused no extra drawing.

The Industry comparison used the same synthetic feed as the 0.7.0 report. All measurements below are in milliseconds at the 95th percentile.

| View | Refresh | Dispatch delay | Handler time | Animation interval |
| --- | --- | ---: | ---: | ---: |
| Cockpit | Idle | 1.5 | 1.1 | 17.9 |
| Cockpit | Active | 2.0 | 1.2 | 17.4 |
| Industry | Idle | 1.5 | 1.1 | 17.5 |
| Industry | Active | 1.9 | 1.0 | 17.5 |

The longest dispatch delay was 2.2 ms. These results do not establish performance on the target Windows PC while playing.

## Checks still needed on Windows

The mouse wheel and F5 fixes are confirmed. The steps below have no recorded result.

1. **Mouse wheel.** Set **Operator layouts** to **Suggest** or **Off**. Click Odyssey with the left mouse button and check that the wheel scrolls a list and zooms the ship. Tap the Edge and check that it stops again. With Edge Direct on, tap an MFD, click back into the game and fly somewhere safe. Roll the wheel, then press it while moving the mouse. Both MFD pages, their lists and the ship zoom should stay as they were.
2. **Other browser shortcuts.** While parked with live telemetry, tap Odyssey and press Ctrl+R. The link should stay **LIVE** and any Industry cargo should remain. Check that Escape, F11 with the display unlocked, pasting the passphrase and recording F5 as a shortcut still work.
3. **Weapon names.** Follow the [first item in the handoff](handoff.md#next-work-in-priority-order).
4. **Upgrade.** Install 0.7.1 over 0.7.0. Settings should show 0.7.1. Confirm that the profile, shortcuts, display pin and ship models remain.
5. Complete the [0.7.0 checks](validation-0.7.0.md#checks-still-needed-on-windows). No results are recorded for them yet.
