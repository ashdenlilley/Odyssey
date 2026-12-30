# Industry mining and crafting reference

## From scan to cargo

1. Choose **Mining → Scan → Rock**. Find a material by name, code, alias or radar reading. A radar match suggests a possible deposit. Confirm its contents on the game scanner.
2. Enter rock mass, the material's composition percentage, resistance, instability and exact quality. **Hold** is total capacity in SCU. Odyssey subtracts unsold session cargo. Set **Min value** to your minimum aUEC per occupied SCU. Zero accepts any positive return.
3. In **Loadout**, confirm the ship, then tap each participating head and its module slots. Choose **Off** for inactive heads and modules. The Golem uses its fixed Pitman. Select a rock gadget if fitted. A reported ship is only a hint.
4. In **Refine**, enter the final quoted yield including any station bonus, the total refinery fees and other costs. The best reported station bonus for the ore in the selected system appears alongside the result. Check prices and demand in **Market**.
5. Tap **Use … raw SCU** or **Use … refined SCU** to move a projected quantity into **Extracted**. This selects the corresponding form and carries over quality. Check actual quantity and quality before pressing **Add to cargo**. You can also start with **Extracted** for a known quantity.
6. In **Craft**, review the material requirements and affected stats. The first results meet the entered quality when possible. An ingredient match alone cannot establish whether you have the blueprint, other required materials or access to a fabricator. For individual gems the recipe quantity counts items. Check those separately from SCU.

No scan data or installed hardware is inferred from game controls. These calculations are advisory.

## What the estimates mean

**Recovery.** The nominal SCU estimate is mass × composition fraction ÷ scan mass per SCU. Collection is capped at remaining hold space when known. The model assumes complete separation of the selected material. Inert matter, mixed fragments and inaccessible material can reduce recovery. **Mass / SCU** accepts a measured conversion. Clear it to restore the reference estimate.

The fallback for ship ores uses the Wiki density divided by 0.03 as a legacy approximation. For example, Quantainium's 20.45 gives about 682 scan mass per SCU, consistent with [older community measurements](https://www.reddit.com/r/starcitizen/comments/13hko27/) and [reported variation](https://www.reddit.com/r/starcitizen/comments/14r3jet/). This is an empirical game conversion. It has **not been calibrated against Alpha 5.0 extractions**. For hand and ROC materials enter an observed conversion or use the extracted quantity.

**Collection.** Raw value and refined value use their own terminal reports. Refining multiplies the recoverable quantity by the entered final yield and the refined sale price, then subtracts fees and other costs once. The [UEX refinery data](https://uexcorp.space/api/documentation/id/get_refineries_yields/) ranks stations by reported bonus alone. Voyage time, fuel and queue length can change which station is preferable.

The collection recommendation uses the better available NPC return per occupied SCU. Player bids and asks are separate. The following cutoffs are Odyssey planning rules.

| Result | Basis |
| --- | --- |
| PRIORITISE | At least twice a positive minimum |
| EXTRACT | At least 1.25 times the minimum, or a positive return with a zero minimum |
| LOW PRIORITY | Meets the minimum but falls below 1.25 times it |
| SKIP | Full hold, zero quantity, nonpositive return or below the minimum |
| UNKNOWN | Missing capacity, threshold or usable price and quantity |

**Fracture.** The [community calculation](https://www.citadelsc.com/en/mining/calculator) approximates required delivered power as rock mass divided by five. Odyssey applies the active power modifiers to each laser and adjusts the scanned resistance multiplicatively for that laser, its fitted modules and the rock gadget. The sum of the power remaining after resistance gives the estimated delivered power at optimal range. It assumes simultaneous active boosts and does not simulate their duration, movement, optimal charge window or mixed-head interactions. Instability is displayed separately, using the highest adjusted estimate among the selected heads.

Following [SC Miner's breakability reference](https://scminer.rocks/calculators/rock-crackability), the verdict is Likely at or above 115% of the estimated requirement and Borderline from 70% to below 115%. Lower values indicate additional power is required. Missing inputs or unsupported mining methods give Unknown. Use the in-game readout to verify the result.

## Data versions and attribution

- The [Star Citizen Wiki API](https://api.star-citizen.wiki/) supplies the bundled 5.0.0-LIVE.13486822 equipment, deposit locations, material densities and blueprint requirements. Its [developer guide](https://api.star-citizen.wiki/developers) permits bulk sync and local caching for noncommercial projects with credit. Star Citizen and game data belong to Cloud Imperium. Odyssey is an independent fan project.
- Of 1,721 blueprint index records, 1,713 had a verified detail record, output name and usable requirements in the bundled snapshot. Four details were unavailable, three lacked a usable output name and one had an inconsistent required count. The index only shows ingredients whose names can be matched to the commodity catalogue. Repeated mandatory inputs use the sum of their quantities and the strictest minimum quality. Alternative inputs are marked. Affected properties identify the attributes linked to the ingredient without claiming an exact stat change.
- Ship radar readings and gadget effects are community references from the [mineral directory](https://scminer.rocks/data/mineral-directory) and [gadget guide](https://scminer.rocks/data/gadgets). The [5.0 changelog](https://scminer.rocks/updates) identifies inherited 4.10.3 equipment data. Gem signatures use the Wiki where available. Signatures can be shared by multiple resources. Mixed clusters may give other readings. The app makes no requests to SC Miner or SC Crafter.
- Local data travels from the Rust host to the display. The bundled Wiki reference works offline and updates with validated releases, independently of live UEX reports.

## Optional local references

Place authorised UTF-8 JSON arrays in `%LOCALAPPDATA%\Odyssey\Industry\` on Windows. Launch Odyssey or tap **Refresh** to re-read them. Each file may contain up to 5,000 records and 1 MiB. A file with invalid fields or values is rejected in full. Remove the file and refresh to use the bundled data again.

**mining.json** uses the exact UEX commodity ID. Each record may override the indicated fields for that form. Aliases are added to existing ones. Modes are `ship`, `roc` or `hand`. Signatures are positive integers. Density is the positive scan mass per SCU, not the Wiki's physical density. For example, a local alias can be added to Gold as follows.

```json
[
  {"id_commodity":33,"aliases":["Yellow metal"],"signatures":[3585],"modes":["ship"]}
]
```

**crafting.json** replaces the bundled matches for the specified form. Supply `id_commodity`, blueprint `name` and integer minimum `quality` from 0 to 1000. Optional `quantity` is positive SCU and `effect` describes the affected property. This example uses a user-defined plan.

```json
[
  {"id_commodity":33,"name":"My workshop reserve","quality":900,"quantity":0.5}
]
```

## Refreshing the bundled reference

For maintainers, `node scripts/industry-reference.mjs <folder>` compiles local [Wiki API](https://docs.star-citizen.wiki/) responses to `web/industry-reference.js`. Supply the following files from the same LIVE build, retaining the API's top-level `data` field. For paged lists concatenate the data arrays before compiling.

| Local file | API route |
| --- | --- |
| version.json | `/api/game-versions/default` |
| commodities.json | `/api/commodities` |
| lasers.json | `/api/items?filter[type]=WeaponMining` |
| modules.json | `/api/items?filter[type]=MiningModifier` |
| blueprints/&lt;uuid&gt;.json | Each `/api/blueprints/{uuid}` detail from the `/api/blueprints` index |

Review coverage, names and modifiers against that build, then run `node scripts/mining.mjs` and rebuild the web bundle. The compiler does not run during ordinary builds or on a player's machine.
