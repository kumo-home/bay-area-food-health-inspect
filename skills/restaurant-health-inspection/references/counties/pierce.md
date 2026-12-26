# Pierce County, Washington (`pierce`, ids `pierce:PR…` or `pierce:FEP…`)

Covers Tacoma, Lakewood, Puyallup, Gig Harbor, Fife, University Place, Bonney Lake, Sumner and Spanaway.
Searched only when the city, the county or the id says so.

## Source

- Tacoma-Pierce County Health Department's Accela site, read live. **It is slow**: a facility page
  takes from 2 to 30 seconds. Give a name and an address so that only one has to be opened.
- The page lists the ten newest visits with their outcome, but **no violations**: `violations` is null,
  which is not "clean". Every scored visit has an official PDF (`report_url`) with the violations, the
  inspector's notes, temperatures and points.
- To say what was found, run `report pierce:<id> [--date …]` and read the PDF, at least for the
  newest visit and the last bad one. Some `NOT APPLICABLE` visits have no PDF.

## Rules that differ from the Bay Area

- Points are penalties, 0 is best. The page has a single number: the **red** (high-risk) points of the newest
  visit, in `red_points`. 0 there can hide low-risk violations (seen: 0 red, 8 in total). The total is in the PDF.
- `result`: `pass` = "Meets TPCHD Minimum Health Standards"; `unsatisfactory` = "A Reinspection is
  Required"; `closure` = closed until approved to reopen; `unknown` = "Not applicable" (paperwork,
  training, a visit that isn't judged). `result_text` has the county's words. There is no yellow placard.
- A pass is not a clean visit: it can have violations.
- **`rating`** is the county's current grade (such as Great), not one visit's.
- A visit the county still lists as "Scheduled" has no outcome; it is left out and named in `warnings`.

## Finding the shop

- One shop can have an old `PR…` permit and a new `FEP…` one. Check both when the history looks short.
- Auburn, Pacific, Milton and Enumclaw are partly in King County; giving the city asks both.
- No coordinates, and no way to list recent inspections (`recent` is `not_supported`).
