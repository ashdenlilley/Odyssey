# Odyssey maintainer handoff

Snapshot taken 31 December 2026. Odyssey is a Windows x64 companion for Star Citizen Alpha 5.0 on a 2560 × 720 Corsair Xeneon Edge. The [README](../README.md) covers installation and daily use. This file records the development state and outstanding checks.

## Which build to start from

**Use `main`.** It contains the published 0.7.1 code. Two earlier commits are titled `0.7.0`, so that version alone cannot identify the weapon fix. 0.7.1 includes it.

| Revision | Contents | Distribution at handoff |
| --- | --- | --- |
| `1fb9699`, tag `0.7.0` | Industry, including Mining, Market, Cargo, Routes and crafting | [GitHub release](https://github.com/ashdenlilley/Odyssey/releases/tag/0.7.0) with the original Windows installer |
| `d0bc81f` | Adds local weapon names, sizes and corrected readiness grouping | Local Windows installer and ZIP with `Weapon-Names` in the filename. Both still report 0.7.0 |
| `a8a1fc8`, tag `0.7.1` | Adds the [mouse wheel guard](controls.md#mouse-wheel), turns off browser shortcuts such as F5 on Windows and has its own version | [GitHub release](https://github.com/ashdenlilley/Odyssey/releases/tag/0.7.1) with the Windows installer. The matching ZIP is local only |

The original 0.7.0 installer SHA-256 starts with `7a24e49abfd2`. The local weapon fix installer starts with `6c1a4dd68a61` and the published 0.7.1 installer with `e255dc214626`. These identify the existing files only. Build outputs in `dist/` are ignored. Check `git log -5 --oneline --decorate` and `git diff --stat 0.7.1..HEAD` in a Git checkout for subsequent changes.

## Next work in priority order

1. **Confirm the weapon names in game.** The owner has [confirmed the mouse wheel and F5 fixes](validation-0.7.1.md#windows-pc-check), with [a few steps](validation-0.7.1.md#checks-still-needed-on-windows) still to check. For the weapon names, open Weapon Config. There, four ready `HRST_LaserScatterGun_S2_<id>` instances should show four separate Dominance-2 Scattergun rows, size S2. With a ship model loaded, expect one `DOM-2 4/4` hologram marker. If one gun loses power, its row should show Off and the count should fall to `3/4`. Check a mixed loadout and the names of the turret's own guns at a gunner station.
2. **Run the rest of the [Windows checklist](validation-0.7.0.md#checks-still-needed-on-windows).** Cover setup and upgrade, retained profiles and models, Edge Direct with the game focused, warning visibility, Industry offline recovery and frame pacing. Ordinary Windows touch is the default. [Edge Direct](edge-direct.md) remains opt-in and requires a physical mouse for recovery.
3. **Calibrate mining in game.** Compare scan mass, actual SCU, fracture results, gear modifiers, work orders and sale proceeds against the [recorded assumptions](industry-data.md). Some community data dates from 4.10.3. The current recovery and fracture recommendations are estimates.

## First run from source

From the repository root, use Node 24+, npm, Git, stable Rust, `protoc` on PATH and MSVC build tools with the Windows SDK on Windows. Native Windows use needs WebView2. The Chrome suite uses a locally installed Google Chrome through `playwright-core`.

```sh
npm ci
npm run build
npm run check
cargo test --locked
npm test
cargo build --release --locked
```

Rust embeds `web/bundle.js`. It is generated and ignored. Rebuild the web assets after changing JS or bundled data and before running Cargo or individual browser scripts. `npm test` rebuilds automatically. `npm run preview` starts a simulated browser cockpit on loopback. The desktop app also supports `--demo --windowed` and can refresh UEX in Demo.

| Change | Focused checks after building |
| --- | --- |
| Weapon names, grouping or seats | `node scripts/systems.mjs` and `node scripts/stations.mjs` |
| Industry | `node scripts/trade.mjs`, `node scripts/mining.mjs` and `node scripts/industry.mjs` |
| Telemetry and synchronisation | `cargo test --locked telemetry::`, `cargo test --locked industry::` and `node scripts/industry-motion.mjs` |
| Optional public UEX check | `cargo test --locked industry::tests::live_uex -- --ignored --nocapture` uses a mock SDK and real HTTPS |
| Edge Direct | `node scripts/edge.mjs` and the two `scripts/test-edge-*.ps1` fixtures |
| Mouse wheel | `node scripts/wheel.mjs` |

The [validation log](validation-0.7.1.md) separates simulated results from physical checks. The browser suite passes with an empty model directory. Full `npm run motion` needs hardware WebGL 2 and local `anvl_arrow.glb`, `orig_600i.glb` and `rsi_polaris.glb`. Point `ODYSSEY_MODELS` at the local collection. Keep models, profiles, passphrases, live telemetry captures, market caches and local build folders out of handoff archives.

The local Windows packages were cross-compiled on a Mac with `x86_64-pc-windows-gnullvm`. That Mac keeps its compiler in the ignored `target/llvm` folder, so `cargo clean` would delete it. Use the rustup toolchain there. The Homebrew one has no Windows target. Set `LC_ALL=en_US.UTF-8` before building the installer, because `makensis` crashes on a Mac without a UTF-8 locale.

The manual `.github/workflows/windows.yml` workflow creates an MSVC artifact and tests its own installer. It [passed for 0.7.1](validation-0.7.1.md#windows-build-check). Publication is a separate manual step. Merge to `main`, tag the commit that the packages were built from and attach the tested Setup file to a GitHub release.

## Where changes belong

- **Host and telemetry.** `src/main.rs` serves embedded assets and exchanges events with `window.odyssey` in `web/main.js`. `src/telemetry/frame.rs` selects SDK fields. `src/telemetry/mod.rs` coalesces updates and guards against stale sessions. `src/controls.rs` handles Windows input. Live actions require deliberate user input. See [telemetry](telemetry.md) and [controls](controls.md).
- **Display and touch.** `web/layouts.js`, `web/panels.js` and `web/stations.js` handle page and station state. `web/hologram.js` owns ship pose. `web/touch.js` handles contacts. `web/wheel.js` ignores the mouse wheel until a left click. Opening Industry keeps the cockpit mounted, isolates its controls and preserves critical warnings. Industry keys edit local values only.
- **Weapons.** `web/systems.js` resolves the display name and groups markers by class. Preserve the original SDK records and per-gun order. The [weapon reference](telemetry.md#weapon-names) includes 178 gun and 19 mining laser classes. Unknown classes use a readable fallback.
- **Industry.** `src/industry/` performs the public UEX requests and retains the last valid snapshot per feed. Game telemetry stays local. `web/industry.js` coordinates the UI. `web/market.js`, `web/manifest.js`, `web/routes.js` and `web/mining.js` implement the calculations. Preserve separate raw and refined prices, exact qualities and limited-evidence handling. Cargo lasts one session. See the [Industry guide](industry.md).
- **Reference updates.** The checkout includes the catalogue and compiled data. Ordinary builds need no private exports. To refresh bundled data, follow the [mining compiler notes](industry-data.md#refreshing-the-bundled-reference) and [weapon import instructions](telemetry.md#weapon-names). Retain the source credits and [third-party notices](../licenses/README.md).
