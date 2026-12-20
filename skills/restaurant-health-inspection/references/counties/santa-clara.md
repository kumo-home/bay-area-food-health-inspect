# Santa Clara County (`santa_clara`, ids `scc:PR…`)

## Sources

- Open data (Socrata, data.sccgov.org), updated daily, **rolling two-year window**:
  | table | id | key |
  |---|---|---|
  | BUSINESS | `vuw7-jmjk` | `business_id` (PR…) |
  | INSPECTIONS | `2u2d-8jej` | `business_id`, `inpsection_id` (sic) |
  | VIOLATIONS | `wkaa-4ccv` | `inspection_id` |
  | FEED_INFO | `itys-r3sp` | `feed_date` (YYYYMMDD) |
- Each inspection has an official PDF report: `report_url`
  (`https://stgencep.sccgov.org/sccdineout/INSPECTIONREPORT_<inspection id>.pdf`). Compared on
  2026-12-18 for PR0300096: placard, score, violation codes and inspector comments match the API.
  The PDF adds what the API lacks: **points per violation and Major/Minor label**, the legal code
  list, inspector name, time, correction deadline, and measured temperatures. Link it whenever
  the user wants details or the severity of a non-critical violation (minor −2 vs moderate −3).
  Violation titles are worded slightly differently (API "Proper storage and use" vs PDF
  "Improper storage and use").
- Portal for humans: SCCDineOut https://eservices.sccgov.org/FacilityInspection/Home/Search
  (the old mobile apps were retired in 2024).
- Rules: https://deh.santaclaracounty.gov/food-and-retail/compliance-retail-food-operations/food-facility-placarding-and-scoring-program

## Placard (since 2014-10-01) — decided by major violations, not score

- 🟢 **G / Pass**: at most 1 major violation, corrected on site.
- 🟡 **Y / Conditional Pass**: 2+ major violations, all corrected on site; reinspection usually
  within ~3 business days.
- 🔴 **R / Closure**: an imminent health hazard that can't be fixed on site; closed immediately
  until a reinspection clears it.

## Score

Starts at 100. Deductions: major −8, moderate −3, minor −2. The feed's `critical` flag is
treated as "major"; moderate vs minor isn't labeled, but can be inferred from the
score when needed (e.g. 96 with two non-critical violations = two minors).

## Pitfalls

- Names are registered names, often with suffixes: `MCDONALD'S RESTAURANT-898`. Chinese
  restaurants often use a romanized or company name. Address search is the reliable route.
- Addresses use county abbreviations (`AV`, `BL`), so the script matches only the street
  number and first street word. Units/suites are ignored.
- Malls and food courts: each stall is its own facility at the same street address; expect
  `ambiguous` and pick by name.
- The county list includes grocery stores, cafes, school kitchens, etc., not only restaurants.
- Feed can lag the portal by days. For a recent event (e.g. a closure in the news), check
  `coverage` and point to SCCDineOut.
