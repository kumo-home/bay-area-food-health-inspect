# Snohomish County, Washington (`snohomish`, ids `sno:FA…`)

Covers Everett, Lynnwood, Edmonds, Marysville, Mukilteo, Mill Creek, Mountlake Terrace, Monroe,
Arlington, Lake Stevens, Stanwood and the north part of Bothell. Searched only when the city,
the county or the id says so.

## Source

- The county's public search page, https://snohomishonline.envisionconnect.com/#/pa1/search, read live
  through the JSON it loads itself. About three years of history.
- **The inspector's full text is included** (`violations[].comment`): what was seen, temperatures and
  the correction asked for. This is the most detailed of the Washington counties; use it.
- No report PDF and no page per visit. `source_links` opens the facility on the county's site.

## Rules that differ from the Bay Area

- **Points are penalties: 0 is best** (`penalty_points`). `score` stays null. Don't compare them with a
  Santa Clara score or a Kitsap score.
- **No outcome is published.** There is no pass, placard or closure, so `result` is always `unknown`. Say
  how many points and what was found. Never say "passed" or "wasn't closed": the county doesn't tell.
- `critical` is true for items 1–27, which the county's page prints in red (food-borne illness risks);
  28 and up are blue. Item numbers are Washington's, not California's.
- A `REINSPECTION (NO FEE)` or `REINSPECTION-FOOD (FEE CHARGED)` after a bad visit is the follow-up. If it
  still has many points, the problems weren't fixed yet.
- **Supermarkets have several departments** (deli, bakery, meat, grocery), each inspected on its own. `program`
  names it. The newest visit may be a clean bakery while the deli did badly, so read them all.

## Finding the shop

- Addresses on the county's site have lost their direction: 3411 169th Pl NE is "3411 169TH PL". The
  script ignores a missing direction, so check the city and the name.
- The county's search ignores house numbers and shows 50 rows at most; the script filters and splits.
  A warning says when a list is still cut off.
- Bothell is half in King County; giving the city asks both.
- No coordinates, and no way to list recent inspections (`recent` is `not_supported`).
