# Cockpit reference notes

## Screen names and behavior

The [5.0.0 LIVE 13486822 community localization](https://github.com/LetalDark/StarCitizen_ES_Plus/blob/ec0643f2e10aac0bf6c913650298aba9be14584b/versions/5.0.0-LIVE_13486822/output/global.ini) includes these `ui_MFD_View_` identifiers. Their presence confirms names, without guaranteeing that every seat offers each view or that the telemetry API publishes its contents.

| Cockpit view | Reference details |
| --- | --- |
| Self Status | The combat view shows gimbal mode, fire group and ammunition around the ship. Navigation can show fuel. |
| Target Status | Target, orientation and condition when known. A centered message occupies the empty view. |
| Power Management | The internal name is ResourceNetwork. Three emission readouts sit above an output figure and vertical stacks of power segments with system icons below. |
| Shields | Translucent curved shield faces surround the ship. Their count depends on the ship. |
| Weapon Config | A weapon and ammunition count per row, with four group selectors. |
| Configuration | Vehicle, HUD and Gunnery tabs appear in the 5.0 strings. |
| IFCS | Flight controls include coupling, speed limiter, G-safe and compensation settings. |
| Diagnostics | Component condition, Show All and Repair All appear in the cockpit references. |
| Communications | Contact rows with a hail action. |
| Scanning | An idle message sits between two luminous vertical rules. |

Off is a display state. The [System Migration Procedure](https://starcitizen.tools/Update:Star_Citizen_Alpha_4.8.0) temporarily replaces all displays during transfer between supported ships. A display name alone cannot establish that a transfer is underway.

## Visual comparisons

The [Alpha 4.6 PTU cockpit comparison](https://www.reddit.com/r/starcitizen/comments/1qdd9pd/lamp_manufacturer_color_comparison/) captures all four manufacturers at Seraphim Station. The approximate colors below come from power segments and labels in that capture. Exposure, light amplification and compression affect the sampled values.

| Manufacturer | Cockpit | Visual cues |
| --- | --- | --- |
| Origin | 300i | Blue segments around `#4878E4`, inactive indigo around `#3C4890`, cool white text and restrained outlines. An [earlier 600i capture](https://www.reddit.com/r/starcitizen/comments/1fxjr2f/as_requested_600i_new_mfds/) also shows projected blue readouts. |
| Aegis | Gladius | Muted cyan around `#48909C`, dark teal bars and thin rectangular outlines. |
| Anvil | Arrow | Sea green around `#309C78`, brighter mint accents and cut corners on power segments. |
| RSI | Scorpius | Periwinkle around `#6C78B4`, white filled segments and warm numerals around `#FCD89C`. |

[Inside Star Citizen stills](https://pulsar.crimsonfreak.com/News/1061) show the early Aegis and Anvil treatments. [RSI's landing guide](https://support.robertsspaceindustries.com/hc/en-us/articles/360020925254-How-to-Land-Your-Ship) confirms the bottom navigation arrows. In the [power](https://www.thegalacticorder.info/public/images/hud_mfd/mfd_power_management_1.png), [shields](https://www.thegalacticorder.info/public/images/hud_mfd/mfd_shield.png), [self status](https://www.thegalacticorder.info/public/images/hud_mfd/mfd_self_status_gun_0.png) and [weapon configuration](https://www.thegalacticorder.info/public/images/hud_mfd/mfd_weapon_config1.png) captures, the centered page name spans roughly 72% of the footer, flanked by two equal arrow controls.

The page identifiers are from 5.0. The matched multi-manufacturer comparison predates 5.0. The [5.0 cockpit image](https://theverse.robertsspaceindustries.com/ex8fbam0zv5cf/source.png) also shows the early power columns. The seven-column order follows the requested cockpit layout. The side-by-side touch layout and central projection are adaptations for the Xeneon Edge. Exact visual parity with a 5.0 cockpit remains unverified.

## Palette coverage

Automatic selection checks the ship class prefix and then its manufacturer name. The following are Odyssey design choices. The [manufacturer comparison](https://www.reddit.com/r/starcitizen/comments/1qdd9pd/lamp_manufacturer_color_comparison/) and [Grey’s Market liveries](https://starcitizen.tools/Shiv_series/Paints) inform the colour families. They do not establish exact 5.0 display RGB values. Low-charge and damage indicators have separate warning colours in every theme.

| Manufacturer | Model prefix | Hologram tint |
| --- | --- | --- |
| Origin | ORIG | Blue |
| Aegis | AEGS | Cyan |
| Anvil | ANVL | Sea green |
| RSI | RSI | Periwinkle |
| Drake | DRAK | Orange |
| MISC | MISC | Turquoise |
| Crusader | CRUS | Sky blue |
| Argo | ARGO | Ochre |
| Banu | BANU | Gold |
| Consolidated Outland | CNOU | Steel blue |
| Greycat | GRIN | Amber |
| Esperia | ESPR | Lilac |
| Gatac | GAMA | Jade |
| Grey’s Market | GLSN | Rust orange |
| Kruger | KRIG | Mint |
| Mirai | MRAI | Aqua |
| Tumbril | TMBL | Yellow green |
| Vanduul | VNCL | Red |
| Aopoa | XIAN, XNAA | Violet |

## Pilot, shields and touch surfaces

The 0.4.0 projection uses an original procedural skeleton and translucent outer surface. It follows the visual direction of the supplied X-ray reference. The supplied holotable images informed the grid, illuminated hull, spectral highlights and layered reflections. No reference images are bundled. The static panel pass caches a refracted grid and edge highlights, while the WebGL scene renders projected geometry and glass. Power glyphs use common cockpit shapes visible in the [power guide](https://www.thegalacticorder.info/public/pages/2_roleplay/2_rp_1.html).

The shield is a curved, flared 3D mesh with edge highlights and separate charged sectors. A bounding grid built from the actual ship vertices constrains the projection against both glass rims. The `npm run clearance` check exercises 192 poses per model and compares every mesh vertex with both projected rims in eight of those poses.

The interface applies [Apple’s concentric corner guidance](https://developer.apple.com/videos/play/wwdc2025/356/?time=229) and [Liquid Glass principles](https://developer.apple.com/videos/play/wwdc2025/219/) using inset radii, restrained specular edges and dark surfaces behind text. The touch layout draws on [Microsoft’s touch target guidance](https://learn.microsoft.com/en-us/windows/apps/develop/input/guidelines-for-targeting). Reduced motion and higher contrast preferences simplify the presentation when available in the host browser.
