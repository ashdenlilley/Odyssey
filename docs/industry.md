# Industry · Odyssey 0.7.1

Tap **IND** beside **LAND** in the cockpit, or on the toolbar when on foot. Tap **Exit** once to return. The cockpit continues receiving telemetry and showing critical warnings while Industry is open. All Industry buttons work locally, including the touch keyboard and decimal pad. They cannot send keys or SDK commands to the game.

## Price a load

1. Open **Market**. Type **QUA** to find Quantainium, or use **123** to enter a radar signature. Search also recognises codes and aliases. Clear the search to see favourites and recent selections. Tap a star to pin a material. Use **Ship**, **ROC**, **Hand** or **Trade** to narrow the results.
2. Select a material and check its form. Raw and refined materials have separate prices. Tap **Quality** and enter the exact integer from 0 through 1000. A blank quality means unknown. Tap **Quantity** to enter SCU. Tapping a field selects the whole value for replacement.
3. Set the system filter in the header. Choose all systems, a named system or the current one when reported. If that last selection loses telemetry, reconnect or choose a system manually. The filter applies to terminal reports and refinery bonuses. Player comparisons cover the UEX marketplace.
4. Open **Terminals** for [prices, stock, forecast demand](https://uexcorp.space/api/documentation/id/get_commodities_prices/), container sizes, locations and report ages. Odyssey uses the price you would pay to buy and the price you would receive to sell. Destination inventory and forecast demand are separate figures. Verify unknown stock or demand before travelling.
5. Open **Listings** for active ads and historical averages. To negotiate, tap **Compare offer** and enter the **total aUEC for the selected quantity**. A positive percentage means the offer is above that comparison. A dash means that side lacks a supported estimate.

### Judging a player offer

Odyssey compares active [UEX listings](https://uexcorp.space/api/documentation/id/get_marketplace_listings/) for the same item and form, priced in UEC per SCU. Expired, sold-out, duplicate and incompatible ads are excluded. Buyers and sellers are assessed independently. Exact quality takes priority on each side. If there are no exact matches on that side, the search expands to its [UEX band](https://uexcorp.space/api/documentation/id/get_marketplace_prices_averages_all?set_lang=en_US).

| Band | Q0 | Q1 | Q2 | Q3 | Q4 | Q5 | Q6 | Q7 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Quality | 0 | 1–499 | 500–599 | 600–699 | 700–799 | 800–899 | 900–949 | 950–1000 |

**Quick sale** fills the entered quantity against the highest supported bids first. **Patient sale** multiplies the median supported asking price by the quantity. An ask is a seller's target. A buyer might never pay it. The active averages and 7-day and 30-day history are for context only.

The displayed ad counts include comparables that lack confirmed volume. Suggestions require positive volume and ads no more than 30 days old, counting each identified advertiser once per side. Three or four qualifying ads give moderate evidence and five or more give strong evidence. Reports older than seven days or a price range over half the median lower the rating. A range above the median or insufficient combined volume leaves limited evidence. Limited or unavailable evidence suppresses that suggestion. Each check covers up to 1,000 ads per side.

## Assess a rock or check a recipe

Open **Mining** to use the same material and quality. Enter the scan by hand, confirm your loadout and set a minimum value per occupied SCU. Check hazards and the limiting factor before committing. Enter the final work order yield, fees and costs in **Refine**. Tap a projected output to transfer the quantity and form, then confirm the actual extracted SCU before adding cargo.

Use **Craft** to check blueprint ingredients, minimum quality and affected attributes. See the [mining and crafting guide](industry-data.md) for manual calibration, equipment versions, sources and optional local reference files. Recovery and crackability are estimates that still need validation in Alpha 5.0.

## Manage the hold

**Add to cargo** creates a separate lot each time. Tap **View cargo**, enter total capacity, and select a row to edit its quality or SCU. Tap **Save lot** before opening **View market** or **Check crafting** for that lot. **Mark sold** frees capacity and excludes the row from totals. **Restore** returns it to the load. Removing a lot and clearing all lots each require a second tap.

The sale plan assigns the highest reported terminal prices first, sharing demand across qualities of the same material. It also looks for one location that can take the entire load, including separate counters there. The split-load gain excludes extra travel costs. NPC and player totals each cover priced lots only. The player total uses supported asks and the premium compares only lots priced on both sides. Check the two unpriced counts before relying on either total.

Cargo survives display changes and telemetry reconnects. Closing Odyssey clears it. Favourites and recent selections stay in local WebView storage.

## Plan a trade

**Routes** also works with an empty manifest. Choose **Here** when a location is available, search for a supply terminal, or select **Anywhere**. Confirm the permitted systems, legality filter, total hold size, maximum box size, budget and costs. Tap **Enter** to return from the number pad to the location keyboard.

Odyssey deducts unsold cargo from capacity and operating costs from available capital. It limits each load by purchase price, available stock, destination demand and whole boxes accepted at both ends. Zero reported supply or demand excludes a trade. Missing reports leave a visible warning. Net profit deducts the purchase and operating costs. ROI divides net profit by the purchase investment. Only profitable single-leg trades appear.

Rank by profit, ROI, distance or freshness. Freshness uses the older report of the pair. [Orbital distances](https://uexcorp.space/api/documentation/id/get_orbits_distances/) are shown in Gm when available, with relative proximity otherwise. Check the actual flight path and local restrictions in game. **Open market** transfers the proposed SCU and reported purchase quality, leaving unknown quality blank.

## Synchronisation and privacy

The desktop app includes a searchable catalogue and mining reference. The first market download needs an internet connection. Later launches load validated local snapshots first. Tap the **UEX** indicator for download times and errors. Check each terminal's own report age as well. A new download can contain old observations.

| Data | Refresh |
| --- | --- |
| Commodity catalogue | Launch, daily and detected market patch changes |
| Terminal directory | Every 12 hours |
| Terminal prices, raw prices, marketplace summaries | Hourly |
| Refinery bonuses and orbital distances | Daily |
| Individual ads | On inspection and while viewing the material or unsold cargo, with a five-minute lifetime |
| Mining and crafting | Bundled with releases or supplied locally |

**Current** means the price feeds are within their refresh interval. **Updating** means a check is in progress. **Cached** indicates a saved copy, **Stale** an overdue or incomplete set of price feeds, **Offline** a connection failure and **Unavailable** no usable prices. Tap the circular arrow to retry. Manual bulk refresh is limited to once per minute. A failed download preserves the last valid snapshot. Expired or failed ad checks remove their suggestions.

The Rust host contacts the [UEX public API](https://uexcorp.space/api/documentation/) over HTTPS, including in desktop Demo. It requests public datasets and sends the public item IDs needed for individual ad checks. Search strings, telemetry, location, quantities, exact qualities and manually entered offers stay on the device. Bulk snapshots are versioned JSON files under `%LOCALAPPDATA%\Odyssey\Industry\` on Windows. Individual advertisements and the manifest are held in memory.
