# King County, Washington (`king`, ids `king:<business_id>`)

Covers Seattle, Bellevue, Redmond, Kirkland, Renton, Kent, Federal Way, Auburn, Burien, SeaTac,
Tukwila, Shoreline, Issaquah, Sammamish, Bothell, Woodinville…

Select King by city, county or ID, or include it with `--region seattle`. A name alone defaults to the Bay Area.

## Source

- Socrata open data, data.kingcounty.gov dataset `r878-4sxa`, 2021 to present, new rows every few
  days. Dataset page: https://data.kingcounty.gov/d/r878-4sxa
- One row per violation; a visit without violations is one row with empty violation fields. The
  adapter groups rows by `inspection_serial_num`. A few rows have dates in the future; it drops them.
- No inspector notes and no report PDF. Only the title of each violation is published, so there
  is nothing to say about what the inspector actually saw.
- `source_links` has two links, both for people to read. `facility_map` opens the county's map at the
  shop: tell the user to click HISTORY beside its name. `records_table` opens straight on the shop's
  published rows. Use the table when the permit is not active (seasonal, expired, suspended…): the map
  leaves those shops out and shows the whole county.

## Rules that differ from the Bay Area

- **Points are penalties: 0 is best, more is worse.** They come back as `penalty_points`, split into
  `red_points` and `blue_points`; `score` stays null. Never write "23 分" without saying 扣分, and never
  compare it with a Santa Clara score.
- **RED violations** are the food-borne illness risks (temperature, hand washing, contamination);
  **BLUE** ones are maintenance and sanitation. `critical` is true for RED.
- **There is no yellow placard.** `result` is `pass` (Satisfactory), `unsatisfactory` or `closure`.
  `unsatisfactory` nearly always means at least one RED violation, even a 5-point one, and is about
  3 in 10 routine visits. Don't call it 黄牌 or "failed"; say what was marked and for how many points.
- **Closure:** the county closes a business at 90 or more RED points, or 120 or more in total, or
  for an imminent hazard. `closure` here is the visit that closed it; look for a later Return Inspection.
- **`rating`** (Excellent / Good / Okay / Needs To Improve, the smiley sign in the window) belongs to the
  business *today*, not to a visit. It averages RED points over recent routine inspections (up to four for
  most restaurants), so a shop can be "Excellent" with an `unsatisfactory` last visit. Needs To Improve:
  closed in the last 90 days, or several return inspections needed. Give the rating and the last visit.
- **Educational Inspection** is a teaching visit without points: `result` is `unknown`. Skip it when
  naming the latest result (`latest.placard` already does).
- **Violation numbers are Washington's**, not the items of California's form, so there is no `form_item`.

## Finding the shop

- Registered names are often the company's (诸葛烤鱼 → SZECHUAN FISH CORP), sometimes with a unit or store
  number. Search by street address when the name fails.
- `also_listed_as` is a second name the county keeps for the same permit, usually a stand inside a
  stadium, market or airport, or a department of a supermarket.
- Seattle addresses need their direction: 5th Ave S and 5th Ave NE are different streets.
- Bothell, Auburn, Pacific, Milton and Enumclaw cross county lines. Giving one of those cities also asks
  Snohomish or Pierce County; `--county king` asks only King.
- There are no coordinates.

## Recent problems (`recent --county king`)

With no yellow placard to go by, it lists visits that closed the business **or found 35 or more RED
points**. 35 is this tool's cut-off, not the county's: say so. `--all-results` lists every visit.
