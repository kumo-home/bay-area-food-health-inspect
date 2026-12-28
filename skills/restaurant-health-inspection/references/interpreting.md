# Interpreting results (all counties)

## Unified output shapes

Every adapter returns the same JSON shapes, so explanations don't depend on the county.

`search` → `candidates[]`:
`restaurant_id` (`<prefix>:<official id>`), `county`, `official_id`, `name`, `address`,
`city`, `state`, `postal_code`, `latitude`, `longitude`; plus `has_more`.

Candidates come best first, each with `match` = `{name, name_score, address, unit, city}` (`same` /
`similar` / `different` / `not_given`; `unit` and `city` are null when either side lacks them). The response's
`match_level` sums it up: `confirmed`, `named`, `address`, `candidates` (nothing agrees fully), `none`.

`health` → `restaurant` (as above) and `inspections[]`, newest first:

| field | meaning |
|---|---|
| `date` | day of inspection (no time of day) |
| `type` | e.g. ROUTINE INSPECTION, REINSPECTION, COMPLAINT |
| `placard_code` / `result` | county code and its unified meaning: `pass` 🟢, `conditional_pass` 🟡, `closure` 🔴, `unknown` (keep the raw code). `unsatisfactory`, not a yellow placard: at least one RED violation (King), or a reinspection was required (Pierce). Snohomish is always `unknown`; Kitsap only marks closures |
| `score` | 0–100 or `null` (some counties have no score). Santa Clara and Kitsap have one, on different scales: never compare them |
| `penalty_points`, `red_points`, `blue_points` | King, Snohomish (total only), Pierce (red points of the newest visit only): points taken off, 0 is best. Never present them as a score |
| `program` | Snohomish: the department inspected (Deli, Bakery…) |
| `result_text` | Pierce, Kitsap: the county's own words for the visit |
| `comment` | inspector's overall note |
| `violations` | list of `{code, description, critical, comment}`; `null` = unavailable, `[]` = none in the feed |
| `violations_complete` | `false` = the list is missing some (SF: `violation_count` is the city's number, `violations_parsed` how many could be separated) |
| `critical_violation_count` | `null` when unknown |
| `latest` | facility level: `inspection` / `placard` / `score`, the newest of each with its own date. `result: null` with `same_day_results` = different results that day, order unknown |
| `rating` | King, Pierce, Kitsap, on `restaurant`: the county's current rating of the business, not of one visit |
| `also_listed_as` | King only, on `restaurant`: a second name for the same permit (stand, department) |
| `report_url` | official inspection report (PDF), when the county publishes one; link it in the answer |
| `violations[].form_item` | SF, San Mateo, Marin, Contra Costa (matched from the category title): `{item, title, category}` — the item on California's standard inspection form that the cited CalCode section belongs to (`scripts/bayarea_health/calcode.py`). Items 1–23 are `risk_factor` (food-borne illness risks: temperatures, hand washing, contamination, pests); 24–49 `good_retail_practice` (cleanliness, equipment, storage). A lookup aid, not the inspector's words |
| `source_links` | facility level, added by `lookup`/`health`: `[{date, kind, url}]`, kind = `official_pdf` (one per inspection), `facility_page` (San Mateo, Snohomish, Kitsap), `facility_map` (King, the county's map at the shop), `records_table` (King, Marin: the shop's rows as a table), `portal_search` or `portal`; cite these in the answer |

`health` and `coverage` also return `capabilities`, the county's data limits:

| capability | if false / set, tell the user |
|---|---|
| `has_score` | "this county doesn't publish a score" (not "score missing") |
| `has_penalty_points` / `has_rating` | (Washington) explain the scale: penalties, 0 is best; the rating is today's |
| `has_visit_result` | (Snohomish, Kitsap) no pass or fail per visit is published; don't say it passed. `latest` has no `placard` |
| `has_critical_flag` | major/minor isn't marked; don't count major violations |
| `lists_clean_inspections` | inspections with no violations don't appear; the list is not the full history |
| `has_inspection_type` / `has_inspector_comments` | don't claim routine vs. follow-up; no comments to quote |
| `violation_text_truncated` | descriptions are cut short; don't over-interpret |
| `has_inspection_major_flag` | (Marin) inspection-level `major_violation_found`; per-violation `critical` only when marked |
| `has_official_report_pdf` | (Contra Costa, Pierce) inspections have `report_url`; `report <id>` downloads it |
| `has_measurements` | (San Mateo) each inspection has `measurements` — readings taken that visit |
| `history_window`, `update_frequency` | how far back and how fresh the data is |

Every response also has `sources[]` (`url`, `retrieved_at`, `cache_status` live/cached/stale)
and `warnings[]`.

## Rules for explaining

- **Placard ≠ score.** Placard color depends on major violations; the score is a separate
  deduction total. A green placard with 80 is very different from green with 100.
- **Each placard is for that inspection only.** A past closure does not mean it is closed now;
  a past green doesn't guarantee today. Say what happened and when.
- **Follow-ups:** after a yellow or red, look for a later inspection (often REINSPECTION within
  days). If the newest is a closure and nothing follows, say the public feed shows no
  reinspection yet and point to the portal.
- **Dates:** `date` = when inspected; `feed_date` = when the county last published;
  `retrieved_at` = when we fetched. Don't mix them up.
- **Same-day inspections** have unknown order — don't claim which came first.
- **Missing data:** `null` means unknown, not zero. `partial` means violation details are
  incomplete; don't count majors from it.
- Quote the inspector's comment for major violations briefly and neutrally (it's the most
  useful detail), translated if the user writes in another language.
- Avoid verdicts like "safe" / "dirty". Summaries such as "最近两年 4 次检查都是绿牌，最近一次 96 分，
  无严重违规" are fine.
