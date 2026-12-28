# Marin County (`marin`, ids `marin:<business_id>`)

Covers San Rafael, Novato, Mill Valley, Sausalito, Tiburon, Corte Madera, Larkspur, San Anselmo,
Fairfax, Point Reyes Station, Stinson Beach…

## Source

- Socrata open data, data.marincounty.gov dataset `73zb-z5me` ("Food Inspections"),
  2014 to present, updated daily (newest row 2026-12-17 when checked on 2026-12-18).
  Dataset page: https://data.marincounty.gov/d/73zb-z5me
- `source_links` is a `records_table`: the business's rows as a table a person can read.
- No public per-inspection report online. The county's comments say the full report is
  available from Environmental Health Services, (415) 473-6907, or at the facility.

## What the data looks like

- **One row per violation**; an inspection without violations is one row with empty violation
  fields. The adapter groups rows by `inspection_id` and time: the county reuses a few numbers for visits
  on different days (72854: 2026-03-19 and 2026-04-01); those ids look like `72854@2026-04-01T11:15`.
- **Placard** GREEN / YELLOW / RED (`NA` or blank for non-placarded facilities → `unknown`).
- **Result per inspection**: `NOVIOL`, `VIOLMINOR` (only minor), `VIOLFOUND` (at least one
  major), `CASE` (case opened). Returned as `result_code` and `major_violation_found`.
- **`is_major_violation`** = "yes" marks major violations (about 5,000 rows); when absent,
  `critical` is null — don't call those minor.
- **`inspection_type`**: Routine / Follow-up. `inspector` (name) is published; don't repeat it.
- **Violation text is often missing**: since 2019 most rows have only `violation_code`
  (e.g. "CHSC 113996"). In 2026 only ~30% had `violation_description`. The adapter maps the code to
  the standard inspection-form item (`form_item`, `scripts/bayarea_health/calcode.py`) and uses its title as
  `description`; say "the record only lists
  the code (…topic…)" rather than inventing detail.
- **`inspector_comments`** is mostly boilerplate ("Minor violations were also found…").
- Newer rows wrap some strings in literal quotes (`"NOVATO"`); the adapter strips them and
  matches city by substring.
- Search returns long-closed businesses too; they're sorted by `last_inspection_date`, newest first.
