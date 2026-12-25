# San Francisco (`san_francisco`, ids `sf:<permit_number>`)

City and county are the same. Inspections by SF Department of Public Health.

## Source

- DataSF Socrata dataset **Health Inspection Scores (2024-Present)**, `tvy3-wexg`:
  https://data.sf.gov/d/tvy3-wexg — one row per inspection.
- Useful fields: `inspection_date`, `permit_number`, `dba` (business name, mixed case),
  `permit_type` (e.g. "H26R - RESTAURANT OVER 2,000 SQFT"), `street_address_clean`,
  `facility_rating_status` (Pass / Conditional Pass / Closure), `violation_count`,
  `violation_codes` (free text), `latitude`/`longitude`, `data_loaded_at`.
- Older dataset with 0–100 scores (to ~2019): `pyih-qa8i` — not used by the adapter.
- Portal for humans: https://inspections.myhealthdepartment.com/san-francisco (JS app).
  `health` returns `portal_search_url`, a prefilled search by address. Each inspection there has
  "View Original Inspection PDF" — the official report. Checked 2026-12-18 (3199 Clement St,
  12/16/2026): the PDF agrees with the open data (Conditional Pass; the violations checked match) and adds what the
  API lacks: **MAJ/MIN per violation, "corrected on site", the inspector's specific observations**,
  time in/out, reinspection date. **There is no score on the PDF either** — SF dropped scores.
  The portal's internal inspection IDs are not in the open data, so the skill can't link a
  specific PDF directly; send the user to `portal_search_url` for details.

## What's different — say this when it matters

- **No score since 2024.** `score` is always null; the status is the only outcome.
- **Big coverage drop since July 2025.** Checked Dec 2026: ~800–1,500 inspections/month
  through June 2025, then only ~200–480/month. A missing recent inspection is likely a data
  gap, not "not inspected". Always mention this when the newest inspection is old or absent,
  and point to the portal.
- **Violations are one free-text field**: `codes - description` pairs separated by commas,
  with inconsistent punctuation and sometimes an empty code. The adapter splits them
  best-effort into `violations[]` and keeps the original in `violations_raw`; if the split
  looks wrong, read the raw text. Codes are CA Retail Food Code sections (e.g. 114130) or SF
  Health Code (`SFHC 29.31(j)`). No major/minor flag.
- **Clean inspections are included** (rows with no violations), unlike Alameda.
- **Permit carries across owners**: a permit can show several `dba` names over time (e.g. a
  restaurant sold and renamed). `health` returns everything under the permit and warns when
  names differ; say which name each inspection was under if it matters.
- **Addresses have extra spaces** (`2323   VAN NESS AVE`); the adapter matches street number +
  street word on `street_address_clean`, never a full-string LIKE.
- Data-entry errors exist (one inspection dated 2031); records dated in the future are left out of
  `inspections` and named in a warning. `coverage` ignores them too.
- **The city never publishes a zero**: a Pass with nothing listed is normal (`violations: []`); a
  Conditional Pass or Closure with nothing listed is missing its details (`null`). In about 2% of counted
  inspections the text can't be fully separated: `violations_complete` is false, read `violations_raw`.
- **Two inspections on one day** can have different results (permit 89133, 2026-12-09: Pass and
  Conditional Pass). There is no time of day; report both and link the portal search.
- Names are registered DBAs, often company names (`PAGAN RESTAURANT LLC`). Search by address
  when a name search fails.
