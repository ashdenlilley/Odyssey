# Odyssey 0.6.4-beta.2 visual review

## What changed

- Each Power Management pip lights one bar. Three allocated pips give three bars and a single pointer at the top step. Each button exposes its state to assistive technology. This applies to both MFDs in Demo and to the instrument showcase. The current live feed provides system switches and a separate quantum drive state. Odyssey does not infer power levels from those switches.
- Each of the 18 supplied manufacturer palettes has six colour values in `web/themes.js`. Monochrome and Vanduul remain available. Housing cuts, typography, glass, grid, lighting and response time vary by preset. The colours are reference approximations. Warning icons, switch positions, ON/OFF legends and shield hatching provide additional cues.
- Glass textures and bezels are cached. The ship projection uses linear lighting with half-float buffers where supported and an 8-bit fallback. Output is SDR. The compass scale interpolates across north and disappears when heading is unavailable.
- **Settings → Instrument showcase** supplies demo controls, a vector schematic, shield test states and charge history. Changes remain local to the preview. Inspect the ship and its actual 3D lighting in the cockpit with your GLB library.

## Display controls

Under **Settings → Cockpit → Display**, use **Standard** for supersampled hulls and two bloom scales. **High** adds wider spill and glass reflection detail. **Eco** uses a lower resolution geometry buffer, omits bloom and simplifies the glass. **Reduce effects** removes the extra optical passes. **Reduce motion** reduces interpolation and transitions while keeping the readings current. Night brightness is independent.

The new preferences have defaults for existing profiles. If you plan to roll back, back up your settings file before first launch. Older builds may reject the new fields. The external SCmodels folder and Edge Direct setup are unchanged.

## Checks

- All 108 reference colour tokens were checked against the supplied palette table. The browser tests exercise theme selection, demonstration data isolation, lit and unlit pips, four shield states, all three quality selections, 2560 × 720 layout and smaller scaled views.
- Local Chrome tests use simulated commands and telemetry. They exercise 20 MFD pages, pilot and gunner routing, touch, configuration, warnings, north crossing, missing readings, model changes, LAND, quantum travel, replay and Edge Direct recovery.
- 55 Rust tests passed on the host. Rust formatting and Clippy with warnings denied passed for the host and Windows target. Both release binaries were built on an Apple silicon Mac. Windows x64 Setup is unsigned.
- At 2560 × 720 on an Apple M4 Pro with Chrome 159 and Metal, Standard averaged 60 frames per second under simulated 20 Hz telemetry. The 95th percentile frame interval was 18.4 ms in combat, 17.7 ms in transit and 17.5 ms on approach. The Arrow, 600i, Polaris, Idris-P, pilot and dual LAND runs had no estimated missed 60 Hz slots or extra idle WebGL draws in the repeated-packet check.
- Use `npm test` for behaviour, `npm run motion` for frame intervals with simulated telemetry and `npm run showcase` for the manufacturer gallery. `npm run showcase:export` creates an offline HTML preview without the game, credentials, private models or input bridge.

## Still to verify on the gaming PC

Run the [Windows and Edge checks](validation-0.6.4-beta.1.md#checks-still-required-on-windows) with the same display, GPU and Star Citizen settings you normally use. Compare Standard and Eco with the game in the foreground, including the largest ship and LAND. Check glare, black levels, text size, cursor visibility and touch accuracy on the physical Edge. Browser frame timing measures local frame callbacks and WebGL submissions. It cannot establish physical touch latency, actual Windows frame delivery or in-game performance.
