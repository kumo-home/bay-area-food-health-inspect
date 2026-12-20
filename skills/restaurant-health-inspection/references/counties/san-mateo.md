# San Mateo County (`san_mateo`, ids `smc:<Salesforce record id>`)

Covers Daly City, South San Francisco, San Bruno, Millbrae, Burlingame, San Mateo, Foster City,
Belmont, San Carlos, Redwood City, Menlo Park, East Palo Alto, Half Moon Bay, Pacifica, Brisbane…

## Source

- No open-data feed (data.smcgov.org's old inspection dataset stopped in 2022).
- The county's public **Inspection Report Search** (MyEHS, a Salesforce community):
  https://smcehs.my.site.com/s/inspection-report-search
- The adapter makes the same guest calls the page makes (Apex class
  `smcehs_InspectionReportSearchHandler` through the Aura endpoint, `aura.token=null`), with the
  standard library. Methods: `getBlaRecordList` (facility search by name / street / city),
  `getFacilityDetailsFromBLA`, `getInspectionRecordList` (visits), `getViolationRecordList`
  and `getFieldReadingRecordList` (batched in one request per facility).
- Each facility has a public page listing every visit, violation and reading:
  `facility_url` = …/s/inspection-additional-details?applicationId=<id>. Link it in answers.
  The official report itself is emailed to the operator and is not public online.

## What the data looks like

- **Results**: `Pass` (green), `Conditional Pass` (yellow), `Failed/Closed` (red). A complaint
  visit may have **no result** (`result: unknown`) and say "refer to the complaint
  investigation report", which is not online.
- **No score, no major/minor flag.** Some violation comments start with "Major:" — quote that
  wording, don't count majors.
- **Inspection type is inferred** from the first line of the inspector's comment
  (`ROUTINE`, `REINSPECTION`, `COMPLAINT`, `CRITICAL RISK INSPECTION`) and is null when the
  comment doesn't say (e.g. "FACILITY INSPECTION STATUS: PASS").
- **Violation comments are full inspector text** with temperatures, counts and the corrective
  action; often they start with the state form item number (`#23` vermin, `#14` adulterated
  food…), kept in `code`. `description` is the code citation. `corrected_on` / `due` are the
  compliance dates.
- **`measurements`** = field readings per visit (food temperatures, sanitizer ppm, water °F).
  Use them for the "what was measured" detail; out-of-range readings are the interesting ones.
- Clean inspections are listed (with readings), unlike Alameda.
- Search is by name substring, so spelling matters ("Mumu Hotpot" vs the county's "MUMU HOT POT").
  When the full name finds nothing, the adapter retries each word of the name (longest first) and
  keeps only names that look like the user's; if nothing found in the given city, it searches the
  whole county, because the postal city can differ from the county's record (Kabul Afghan
  Cuisine: "Belmont" on Google, SAN CARLOS in the county data). Both retries add a warning — say
  so and confirm by address. Street number / street name are filtered client-side. Results include **closed permits**
  (`permit_status` "Closed - Terminated") — former businesses at that address; open ones come
  first.
- Hotel restaurants can be listed under the hotel (Cafe Florian = CROWNE PLAZA, 1221 Chess Dr).

## Verified (2026-12-18, live from the cloud)

- KAJIKEN USA, 112 S B St, San Mateo: 2025/5/5 Conditional Pass (ramen cooling 55.5–61.3°F),
  5/7 reinspection Pass, 2026/7/7 Pass.
- PORRIDGE & THINGS, 235 Broadway, Millbrae: 2026/5/29 routine Pass with 12 violations,
  2026/6/17 complaint visit (no result) with rodent droppings.
