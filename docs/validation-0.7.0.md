# Odyssey 0.7.0 verification

This local build adds [Industry](industry.md) to the cockpit and on-foot toolbar. Tests ran on an Apple M4 Pro with Chrome 159 at 2560 × 720. Windows x64 was cross-compiled on macOS. The Windows installer and executable are unsigned.

## Automated checks

- `npm test` passed, including the existing cockpit, landing, quantum, pilot, telemetry gaps, alerts, layouts, settings, power, display and Edge Direct cases. The Industry test uses simulated native contacts. It exercises search, decimal input, raw and refined Gold, independent qualities, transfers, reconnects, cockpit restoration, simultaneous missile and proximity alerts and low oxygen. No game commands were emitted. An extra run after adding an explicit rotated-pose assertion also passed.
- In the full run, cached search including layout took **5.3 ms at the 95th percentile** over 24 key changes against the bundled catalogue. The target was under 100 ms. This measures the browser response from dispatch through a layout read. Physical touch latency is outside that measurement.
- The synthetic offer example uses 2 SCU of Q916 Gold with supported totals of 36M in bids and 48M in asks. A 40M offer produced +11.1% and −16.7%. Other cases cover low volume, stale ads, unsupported premiums, unknown quality, constrained boxes, shared terminal demand and a budget that includes costs. The example values are test data.
- `cargo test --locked` passed all 67 default tests. Coverage includes offline restart, failed refresh, corrupt snapshots, provider validation, patch changes and IPC restrictions. The optional live test was run separately. Rust formatting, Clippy with warnings denied on both host and Windows x64, release builds and workflow lint passed.
- `scripts/test-edge-rule.ps1` and `scripts/test-edge-setup.ps1` passed using simulated rules and service state. No USB device, firewall or driver configuration was changed by these tests.

## Weapon-name fix after the 0.7.0 tag

The [maintainer handoff](handoff.md) identifies the builds. At source revision `d0bc81f`, `npm ci` and `npm test` passed in a fresh Git archive with `ODYSSEY_MODELS` set to an empty directory. On the development host, all 67 default Rust tests passed again. The optional live UEX check and motion figures below are from the original 0.7.0 validation.

The browser test in `scripts/systems.mjs` reproduced four distinct numeric instance IDs for the same size 2 scattergun. All four rows fit without scrolling. The single hologram marker changed from 4/4 to 3/4 when one gun lost power. The gunner station showed the same model names. A separate lookup check covered all 197 bundled classes. The Windows installer and ZIP passed extraction and checksum checks. Live cockpit and turret confirmation on Windows remains open.

## Synchronisation and responsiveness

The optional `cargo test --locked industry::tests::live_uex -- --ignored --nocapture` run fetched all seven public datasets, checked Gold ads and reloaded each snapshot. The host processed a mock 20 Hz SDK feed with no skipped sequence numbers and zero game commands. Wake intervals averaged 50.02 ms before sync and 50.00 ms during sync. The respective 95th percentiles were 50.76 and 50.83 ms across 60 and 142 intervals. This check includes network handling, validation, persistence and script serialisation.

`npm run motion` exercised the browser separately. For the Industry comparison, each refresh delivered approximately 2.07 million characters of synthetic JSON. Every one of 320 scheduled packets updated the speed readout. Each row represents 80 packets. All measurements below are in milliseconds at the 95th percentile.

| View | Refresh | Dispatch delay | Handler time | Animation interval |
| --- | --- | ---: | ---: | ---: |
| Cockpit | Idle | 1.5 | 1.5 | 17.9 |
| Cockpit | Active | 2.0 | 1.7 | 18.0 |
| Industry | Idle | 1.9 | 1.1 | 16.9 |
| Industry | Active | 2.9 | 1.0 | 17.1 |

The maximum measured dispatch delay during a refresh was 3.1 ms. No packet missed its 50 ms deadline. Combat, quantum transit and approach each averaged 60 browser frames per second. These local results cover a short sample and do not establish performance on the target Windows PC while playing.

## Data limits

The [bundled mining reference](industry-data.md) includes 1,713 usable blueprints from 1,721 index records in 5.0.0-LIVE.13486822. Eight incomplete or inconsistent records were excluded. Radar signatures can overlap. Some community modifiers date from 4.10.3. The scan mass conversion and fracture thresholds need calibration in game. Enter actual recovered quantity and final refinery yield where available. No live game scans, inventory, mining equipment or trades were read or executed.

## Checks still needed on Windows

1. Check a clean Setup install and an upgrade from 0.6.5. Confirm the existing profile, ship model directory, display pin, shortcuts and MFD preferences survive. Check the portable build in a separate folder. Follow the [Edge Direct guide](edge-direct.md) for the optional USB service.
2. While parked and with Star Citizen in front, rotate the ship, change MFDs, tap **IND**, search **QUA**, enter an exact quality and a decimal quantity, then tap **Exit**. Verify focus, cursor, steering, ship pose and both MFDs. Repeat on foot and check the game receives no text or controls.
3. After a successful refresh, relaunch without internet access. Verify the download times, terminal reports and historical summaries remain visible. Check that active player suggestions clear. Restore connectivity and retry. Compare telemetry and frame pacing with Industry open and closed on the physical Edge.
4. Compare actual rock mass, composition, equipment, fracture outcome, extracted SCU, refinery yield and fees against the [assumptions](industry-data.md). Check several live trades against terminal stock, demand and accepted boxes before relying on route projections.
