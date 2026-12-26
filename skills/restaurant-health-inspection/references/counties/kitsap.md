# Kitsap County, Washington (`kitsap`, ids `kitsap:<EstID>`)

Covers Bremerton, Silverdale, Bainbridge Island, Poulsbo, Port Orchard and Kingston. Searched only when
the city, the county or the id says so.

## Source

- Search: the ArcGIS layer behind the county's food map (about 1,300 establishments, with coordinates).
- History: https://secure.kitsappublichealth.org/FoodProgram/FoodScoreRecords.aspx?EstID=…, one page per
  establishment, read live. It starts in 2024. The page is in `source_links`.
- The reports themselves open only from a button on that page; there is no link to one visit's report.

## Rules that differ from the Bay Area

- **`score` runs to 100 (best), on Kitsap's own scale.** A visit that closed the place can still have
  about 80, so 85 is a poor result here. Don't compare it with Santa Clara's score.
- `result` is `closure` when the county writes "ESTABLISHMENT CLOSURE" for that visit, otherwise
  `unknown`: no pass or fail is published. Complaint and pre-opening visits often have no score.
- Violations are short standard titles without the inspector's notes or a severity mark. **Some are worded
  as the rule, not the fault**: "PIC certified, code compliant" or "Food properly labeled" in the list means
  that item was marked down. Say "the item on … was marked".
- **`rating`** is the sign in the window: BEST, GREAT, OKAY, NEEDS IMPROVEMENT or NEW. It averages about two
  years. BEST means no violations in that time; NEEDS IMPROVEMENT means the place is on probation; NEW
  means no full inspection yet, or a new owner. Give it together with the last visit.

## Finding the shop

- Registered names usually match the sign. Address search works with number and street.
- No way to list recent inspections (`recent` is `not_supported`).
