# Alameda County (`alameda`, ids `ala:FA…`)

Covers Fremont, Newark, Union City, Hayward, Oakland, San Leandro, Pleasanton, Dublin,
Livermore, Alameda, Emeryville, Albany, Castro Valley… **Not Berkeley** (the city runs its own program).

## Source

- ArcGIS FeatureServer layer `Restaurant_Inspections` (published via data.acgov.org):
  https://services5.arcgis.com/ROBnTHSNjoZ2Wm1P/arcgis/rest/services/Restaurant_Inspections/FeatureServer/0
- Fields: `Facility_ID` (FA…), `Facility_Name`, `Address`, `City`, `Zip`, `Activity_Date`,
  `Service` (numeric code, e.g. 111, 131), `Violation_Description`, `Grade` (G/Y/R), lat/lng.
- Portal for humans: **suspended**. As of Dec 2026 the county says retail food inspection results
  are not available online while Environmental Health moves to a new software system; for a
  facility's results, call **510-567-6700**.
  https://health.alamedacountyca.gov/program/food-safety-program-inspection-results/
  (The old portal https://aspawebq.acgov.org/aceh/food/restaurant_inspection.htm is the pre-migration site.)

## What's different from Santa Clara — say this when it matters

- **One row per violation.** The adapter groups rows by (facility, date, service code) into one
  inspection. An inspection with **no violations is not in the layer**, so:
  - a clean recent inspection is invisible here;
  - `not_found` can mean "no violations recorded in the window", not only "wrong name".
- **No score, no major/minor flag.** `score` and `critical` are always null. Don't infer
  severity from the wording; the placard is the only severity signal.
- **Violation text is cut at ~50 characters** and has no inspector comment.
- **`Service` is a raw code**, shown as "service code 111". Its meaning (routine vs. rescore)
  isn't published with the data — don't translate it.
- **Lag:** in Dec 2026 the layer was fully reloaded on 2026-12-14 but its newest inspection is
  2026-07-02, consistent with the county's software migration freezing the export. `coverage`
  warns when the gap is over 30 days. Always tell the user the newest date in the data, and for
  anything recent give the phone number above (the online portal is paused).

## Placard

Since 2012-07-01: 🟢 Pass (G), 🟡 Conditional Pass (Y), 🔴 Closed (R). The county's grading
policy document defines the thresholds; it isn't summarized in the data.

## Search tips

- Names are upper-case registered names; Chinese restaurants are often romanized
  (王家卫 → WANG JIA WEI).
- Address search uses the street number + first street word (unit numbers are appended
  without `#`, e.g. `46827 WARM SPRINGS BLVD 101`).
