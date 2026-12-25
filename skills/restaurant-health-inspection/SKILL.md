---
name: restaurant-health-inspection
description: Look up official county health inspection records for San Francisco Bay Area restaurants (Santa Clara, Alameda, San Francisco, San Mateo, Marin and Contra Costa supported now, including San Jose, Fremont, Oakland, Daly City, Millbrae, Redwood City, San Rafael, Sausalito, Walnut Creek and San Ramon; others planned) — placard color, score, major violations, inspection history, with official source links. Use this whenever the user asks whether a restaurant is clean or safe, about a health inspection, health score, placard / green-yellow-red card, closure, violations, SCCDineOut, or 卫生检查 / 卫生评分 / 红黄绿牌 / 被关停, for a restaurant, cafe, bakery or food shop in the Bay Area, even if they don't say "inspection".
---

# Restaurant health inspection lookup

Answer questions about a Bay Area food facility's official health inspections using
public county data. Everything goes through one script that prints JSON:

```bash
python3 scripts/health_lookup.py <command> ...
```

Run it from this skill's folder (or give its full path). It needs Python 3.9+ and network
access to the county's data host; no API key, no personal data.

## Workflow

1. **Find the county.** Food inspections are run by counties, each with its own data and
   rules. Use `route --city "<city>"`, or read `references/counties.md`.
   - `unsupported_county`: say plainly that this county is not supported yet and give the
     `where_to_look` contact or link if present. Don't guess results.
   - `unknown_city`: ask the user which city or county the restaurant is in.
2. **Read the county's reference** — `references/counties/<county>.md` (only the one you
   need). It has the scoring rules and data pitfalls you must apply when explaining.
3. **Look up matching branches and recent history in one call.**
   `lookup --county santa_clara --name "<name>" [--city "<city>"] [--address "<street>"]`
   defaults to up to 5 facilities (branches, warehouses, commissaries…) and 10 inspections
   each in one county. Check `has_more_facilities` before claiming all branches are listed.
   `--max-facilities` and `--history` can each be raised to 20.
   - For a single business or chain with no city or county, run `lookup --name "<name>"`
     once (see “Chains with branches in several counties” below).
   - Facilities are listed under their **registered English name**, which often differs from
     the sign or a Chinese name (鲤鱼门 → KOI PALACE, 王家卫 → WANG JIA WEI, McDonald's →
     MCDONALD'S RESTAURANT-898). Translate Chinese names to the English brand before searching.
     If a name search fails, search by **address plus city or county**; the script uses the street number
     and street name, so Ave/AV spelling doesn't matter.
   - Extra or misspelled name words are tolerated, but a Chinese-only name can't be compared.
   - **Give everything the user gave** (name, city, full address): the script compares them itself
     and tolerates spelling, unit and city differences. Then read `match_level`:
     `confirmed` = same name at that address; `named` = same name, no address to check;
     `address` = facilities at the address, no name to check. `candidates` (status `ambiguous`,
     no `facilities`) = something disagrees, see each candidate's `match`. Don't present any of those as
     the restaurant: a different name there may be a renamed shop, a host store (Starbucks inside
     Target) or a neighbour; the same name elsewhere is another branch. Settle it by unit number or
     by asking the user, then run `health <restaurant_id>`.
   - "Latest result" comes from each facility's `latest`: newest visit, newest placard and newest score
     each have their own date. `same_day_results` means that day's order is unknown: report all of them.
     If `violations_complete` is false, say the list is incomplete.
   - Drop matches that are clearly a different business with a similar name; keep the brand's
     other branches and its related facilities (warehouse, commissary, catering) and say what they are.
   - `not_found` does not mean "never inspected"; say what you tried.
   - `search` and `health <restaurant_id>` still exist for step-by-step use.
4. **Read the county reference and write the answer** following `references/answer-style.md`
   (read it every time before answering). Apply `references/interpreting.md` and check each
   facility's `capabilities`: counties publish different things (only Santa Clara publishes a score;
   Alameda lists only inspections that found violations; SF misses many inspections since
   mid-2025), so say what the county doesn't publish instead of presenting it as missing or clean.

Other commands: `counties` (what's supported), `coverage --county santa_clara`
(feed date and date range — use it when the user asks how fresh the data is, or when results look stale).

## Answer — the default is a full written account

The user wants a readable story of what inspectors found, not a data dump. In short
(details and an example in `references/answer-style.md`):

- **Open with a one-or-two-sentence verdict** in bold: how the records look overall, the worst
  finding, and whether problems keep coming back.
- **One bullet per location**: name + address, then the latest inspection (date, placard,
  score if the county has one), then **concrete findings in plain language taken from the
  inspector's comments** — what was seen, temperatures, pests, hand-washing, broken equipment —
  and the follow-up story (reinspection dates, whether it was fixed). Mention earlier bad
  inspections and repeated problems. Bold the key numbers.
- **Close** with what the record means for the user's choice, without declaring it "safe" or
  "dirty", and offer one useful next step (e.g. compare similar restaurants nearby).
- **Cite the best available official source** for each inspection, inline, from the facility's
  `source_links` (Santa Clara: per-inspection PDF; San Mateo: the facility's portal page; SF: portal
  search; Contra Costa: per-inspection PDF; Alameda and Marin: portal / dataset page).
- End with one short line of sources: the county data source and query date, and any
  data-coverage caveat.
- If the user asks for "just the result", give one line per location instead.
- **If the user wants the full details of an inspection** (详细 / 完整报告 / 每条扣几分),
  download and read the official PDF: follow `references/detailed-report.md`
  (`report scc:<id>` or `report cc:<id>` `[--date ...]`, then read `pdf_path`). Santa Clara and
  Contra Costa. San Mateo's
  `health` output already has the full inspector text and readings, so no PDF step is needed.

**Contra Costa: one restaurant per user question.** Its website asks robots not to crawl it;
the user agreed to on-demand lookups only. Never loop `search`/`lookup`/`health` for
`contra_costa` over a list of places (e.g. a visit history); ask the user to pick one.

## Status values

| status | meaning |
|---|---|
| `ok` / `ambiguous` | results returned |
| `partial` | inspections returned, violation details missing or truncated — say so |
| `not_found` / `no_inspections` | nothing in the public window; not a clean bill of health |
| `unsupported_county` | county not implemented; give `where_to_look` |
| `source_unavailable` | the official host failed or is blocked; report it, don't invent data |
| `invalid_argument` | fix the call |

If every call fails with a network/proxy error, the environment probably can't reach the
county host (common in sandboxed web environments). Tell the user and suggest running from
Claude Code on their own computer, or checking the portal link directly.

## Many restaurants at once

When the user gives a list or CSV (for example their own visited-restaurants file), only read
the file path they name, skip rows missing a city and rows routed to Contra Costa,
and look up the rest with `route` → `lookup` (address-first). Never run cross-county
name searches over a list. Note skipped rows and ask for missing cities,
and write results next to their file. Never copy personal files or location history into this
skill's folder.

## Chains with branches in several counties

When the user names a chain without a city (Ume Tea, 85°C, Din Tai Fung…), run
`lookup --name "UME TEA"` with no `--city` (same as `--county all`): it searches every county
(up to 15 branches each, last 5 inspections) and tags each facility with `county`.
Answer per county, one bullet per branch (latest placard/score, worst recent finding), then an
overall verdict for the chain: how many branches were yellow/red/closed recently, recurring
problems across branches, and which branches look cleanest. Name counties that failed
(`counties[...].status`). Closed permits are past branches; mention them briefly at most.

## Company cafeterias

For "XX 公司食堂怎么样" (Nvidia, Google, Meta…), follow `references/company-cafeterias.md`:
find the campus address, list every food permit at that address with `lookup --address …`
(no name), read the operator from the names if shown, answer per building.

## Recent problem inspections (monitoring)

When the user asks what recently got a yellow/red placard or was closed (最近有哪些店被黄牌/
红牌/关停, 监听新增检查), use `recent` — it covers whole counties, not one restaurant:

```bash
python3 scripts/health_lookup.py recent [--county santa_clara,marin | --city "San Jose"] \
    [--days 7 | --since 2026-12-01 --until 2026-12-18] [--all-results] [--new-only]
```

- Default: every county that supports it, last 7 days, yellow/red/closure only.
  `--all-results` adds green ones (Santa Clara / SF / Marin / Alameda only).
- `--new-only` is for scheduled runs: it drops items that an earlier `--new-only` run already
  returned (remembered in `~/.cache/restaurant-health-inspection/recent_seen.json`).
- Per county (`counties` in the output): Santa Clara, SF, Marin list inspections by date
  (1–2 days behind). Alameda's layer stops at 2026-07-02. San Mateo can't list by date: it lists
  facilities whose latest result is yellow/red and keeps those whose latest visit is in the window.
  Contra Costa is `not_supported` (on-demand lookups only).
- Answer with one line per item, newest first, grouped by county: name, city, date, placard
  (score for Santa Clara), and its official link if present. Offer `lookup` for any the user
  wants explained. Don't call `lookup` for every item yourself.

## Adding a county (for maintainers)

The query code is the `scripts/bayarea_health/` package, shared with the bay-area-food-health-inspect-mcp
server; `scripts/health_lookup.py` is only its command line. Add
`scripts/bayarea_health/adapters/<county>.py` (class `Adapter` with `county`, `id_prefix`, `display_name`,
`cities`, `capabilities`, `search`, `health`, `coverage`, returning the shapes in `references/interpreting.md`),
register it in `scripts/bayarea_health/adapters/__init__.py`, write `references/counties/<county>.md`, and
update `references/counties.md`. Run `python3 -m unittest discover -s tests` (and the MCP tests).
