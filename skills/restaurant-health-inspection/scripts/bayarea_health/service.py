"""One query API over every county adapter. Plain dicts in, plain dicts out.

Both front ends call only this module:
  - the skill's CLI (scripts/health_lookup.py) prints these dicts as JSON;
  - the MCP server (bay-area-food-health-inspect-mcp) returns them as tool results.

Every function returns a dict with at least `status`, `sources` and `warnings`
(see common.response). Bad user input becomes status="invalid_argument", never an exception.
"""

from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path

from .adapters import UNSUPPORTED, UNSUPPORTED_CITIES, load_all
from .common import Settings, response

ADAPTERS = load_all()

LIMIT_MAX = 50
HISTORY_MAX = 20
FACILITIES_MAX = 20
RECENT_COUNTIES = ["santa_clara", "san_francisco", "san_mateo", "marin", "alameda"]
RECENT_MAX_DAYS = 93
SEEN_KEEP_DAYS = 180


# ---------- routing ----------


def counties() -> dict:
    return response(
        "ok",
        supported={c: a.display_name for c, a in ADAPTERS.items()},
        planned_or_web_only=UNSUPPORTED,
    )


def route_city(city: str | None) -> dict:
    if not city:
        return response("invalid_argument", message="Give --city.")
    key = " ".join(city.upper().split())
    for county, adapter in ADAPTERS.items():
        if key in adapter.cities:
            return response("ok", city=city, county=county, supported=True)
    for county, cities in UNSUPPORTED_CITIES.items():
        if key in cities:
            return response(
                "unsupported_county",
                city=city,
                county=county,
                supported=False,
                where_to_look=UNSUPPORTED.get(county),
            )
    return response(
        "unknown_city",
        city=city,
        message="City not in the routing table; check references/counties.md or ask the user.",
    )


def make(county: str | None, instances: dict | None = None):
    """An adapter instance for `county`, or None if the county is not supported."""
    if not county or county not in ADAPTERS:
        return None
    return (instances or {}).get(county) or ADAPTERS[county]()


def adapter_for_id(restaurant_id: str, instances: dict | None = None):
    """(adapter, official_id) for a namespaced id such as scc:PR0300002, or (None, '')."""
    prefix, _, official_id = (restaurant_id or "").partition(":")
    for county, cls in ADAPTERS.items():
        if cls.id_prefix == prefix and official_id:
            return make(county, instances), official_id
    return None, ""


def _resolve_county(county: str | None, city: str | None) -> tuple[str | None, dict | None]:
    """County from an explicit value or from the city. Returns (county, error_response)."""
    if county:
        if county not in ADAPTERS:
            return None, response("unsupported_county", county=county, where_to_look=UNSUPPORTED.get(county))
        return county, None
    if not city:
        return None, response("invalid_argument", message="Give --county or --city.")
    routed = route_city(city)
    if routed["status"] != "ok":
        return None, routed
    return routed["county"], None


# ---------- links ----------


def source_links(detail: dict) -> list[dict]:
    """The most direct official link for each inspection, for citing in the answer.

    Santa Clara: one official PDF per inspection. San Mateo: the facility's page on the county
    portal (every visit, violation and reading). SF: a prefilled portal search (the portal's
    PDF ids are not in the open data). Alameda and others: the county portal page.
    """
    links = []
    for insp in detail.get("inspections") or []:
        if insp.get("report_url"):
            links.append({"date": insp.get("date"), "kind": "official_pdf", "url": insp["report_url"]})
    if not links:
        if detail.get("facility_url"):
            links.append({"date": None, "kind": "facility_page", "url": detail["facility_url"]})
        elif detail.get("portal_search_url"):
            links.append({"date": None, "kind": "portal_search", "url": detail["portal_search_url"]})
        elif detail.get("portal_url"):
            links.append({"date": None, "kind": "portal", "url": detail["portal_url"]})
    return links


# ---------- search / health ----------


def search(name: str | None, city: str | None = None, address: str | None = None,
           county: str | None = None, limit: int = 10, instances: dict | None = None) -> dict:
    """Candidate facilities in one county (explicit, or routed from the city); county="all"
    searches every county by name."""
    if county == "all":
        return search_all(name, address, limit, instances)
    county, err = _resolve_county(county, city)
    if err:
        return err
    if not 1 <= limit <= LIMIT_MAX:
        return response("invalid_argument", message=f"--limit must be 1-{LIMIT_MAX}.")
    try:
        return make(county, instances).search(name, city, address, limit)
    except ValueError as exc:
        return response("invalid_argument", message=str(exc))


def search_all(name: str | None, address: str | None = None, limit: int = 10,
               instances: dict | None = None) -> dict:
    """The same search in every supported county (no city known). Candidates keep their
    `county`; status is ambiguous when more than one facility matches anywhere."""
    if not name:
        return response("invalid_argument", message="Searching every county needs a name.")
    if not 1 <= limit <= LIMIT_MAX:
        return response("invalid_argument", message=f"--limit must be 1-{LIMIT_MAX}.")
    per_county, candidates, sources, warnings, has_more = {}, [], [], [], False
    for county in ADAPTERS:
        try:
            out = make(county, instances).search(name, None, address, limit)
        except ValueError as exc:
            return response("invalid_argument", message=str(exc))
        sources += out.get("sources", [])
        warnings += [w for w in out.get("warnings", []) if w not in warnings]
        per_county[county] = {"status": out["status"], "count": len(out.get("candidates", []))}
        if out.get("message") and out["status"] not in ("ok", "ambiguous"):
            per_county[county]["message"] = out["message"]
        candidates += out.get("candidates", [])
        has_more = has_more or bool(out.get("has_more"))
    failed = [c for c, v in per_county.items() if v["status"] == "source_unavailable"]
    if failed:
        warnings.append(f"Could not reach: {', '.join(failed)}; matches there may be missing.")
    if not candidates:
        status = "source_unavailable" if len(failed) == len(per_county) else "not_found"
        message = ("No match in any county. Try the registered English name, fewer words, or give "
                   "the city so the right county is searched.")
    else:
        status = "ambiguous" if len(candidates) > 1 else "ok"
        message = ("Several matches: confirm the full address before fetching history."
                   if status == "ambiguous" else "Check the address, then fetch its history.")
    return response(status, county="all", counties=per_county, candidates=candidates[: limit],
                    has_more=has_more or len(candidates) > limit, message=message,
                    sources=sources, warnings=warnings)


def health(restaurant_id: str, history: int = 5, instances: dict | None = None) -> dict:
    """Inspection history for one namespaced restaurant_id, with citable source_links."""
    adapter, official_id = adapter_for_id(restaurant_id, instances)
    if adapter is None:
        return response("invalid_argument", message="Use a restaurant_id from `search`, e.g. scc:PR0300002.")
    if not 1 <= history <= HISTORY_MAX:
        return response("invalid_argument", message=f"--history must be 1-{HISTORY_MAX}.")
    out = adapter.health(official_id, history)
    if out.get("status") in ("ok", "partial"):
        out["source_links"] = source_links(out)
    return out


def lookup(adapter, name, city, address, max_facilities: int, history: int) -> dict:
    """Search one county, then fetch the history of every match (all branches, warehouses...)."""
    found = adapter.search(name, city, address, max_facilities)
    if found["status"] not in ("ok", "ambiguous"):
        return found
    facilities, sources, warnings = [], list(found["sources"]), list(found["warnings"])
    for cand in found["candidates"]:
        official_id = cand["restaurant_id"].split(":", 1)[1]
        detail = adapter.health(official_id, history)
        sources += detail.get("sources", [])
        warnings += [w for w in detail.get("warnings", []) if w not in warnings]
        detail = {k: v for k, v in detail.items() if k not in ("sources", "warnings")}
        detail.setdefault("county", adapter.county)
        detail.setdefault("restaurant", cand)
        if isinstance(detail.get("restaurant"), dict):
            # search results can carry fields health doesn't return (permit status, latest result)
            for k, v in cand.items():
                if detail["restaurant"].get(k) is None and v is not None:
                    detail["restaurant"][k] = v
        detail["source_links"] = source_links(detail)
        facilities.append(detail)
    statuses = {f["status"] for f in facilities}
    status = "partial" if statuses & {"partial", "source_unavailable"} else "ok"
    return response(
        status,
        county=adapter.county,
        facility_count=len(facilities),
        has_more_facilities=found.get("has_more", False),
        facilities=facilities,
        sources=sources,
        warnings=warnings,
    )


def lookup_all(name: str, max_facilities: int, history: int, adapters: dict | None = None) -> dict:
    """Chains: the same name in every supported county (Contra Costa included: still one
    name search, i.e. one user question). Facilities are listed per county."""
    per_county, facilities, sources, warnings = {}, [], [], []
    for county, cls in ADAPTERS.items():
        adapter = (adapters or {}).get(county) or cls()
        try:
            out = lookup(adapter, name, None, None, max_facilities, history)
        except ValueError as exc:
            return response("invalid_argument", message=str(exc))
        sources += out.get("sources", [])
        warnings += [w for w in out.get("warnings", []) if w not in warnings]
        per_county[county] = {"status": out["status"], "facility_count": out.get("facility_count", 0),
                              "has_more_facilities": out.get("has_more_facilities", False)}
        if out.get("message") and out["status"] not in ("ok", "partial"):
            per_county[county]["message"] = out["message"]
        for f in out.get("facilities", []):
            facilities.append({"county": county, **f})
    failed = [c for c, v in per_county.items() if v["status"] == "source_unavailable"]
    status = "not_found" if not facilities and not failed else ("partial" if failed else "ok")
    if failed:
        warnings.append(f"Could not reach: {', '.join(failed)}; branches there may be missing.")
    return response(status, name=name, counties=per_county, facility_count=len(facilities),
                    facilities=facilities, sources=sources, warnings=warnings)


def lookup_place(name: str | None, city: str | None = None, address: str | None = None,
                 county: str | None = None, max_facilities: int | None = None,
                 history: int | None = None, instances: dict | None = None) -> dict:
    """The default one-call path: route by city (or county), search, and return every match
    with its history. With no city and no county (or county="all"), search every county."""
    if county == "all" or (not county and not city):
        max_f, hist = max_facilities or 15, history or 5
        if not name:
            return response("invalid_argument", message="Searching every county needs --name.")
        if not 1 <= max_f <= FACILITIES_MAX or not 1 <= hist <= HISTORY_MAX:
            return response("invalid_argument", message="--max-facilities 1-20, --history 1-20.")
        return lookup_all(name, max_f, hist, instances)
    max_f, hist = max_facilities or 5, history or 10
    county, err = _resolve_county(county, city)
    if err:
        return err
    if not 1 <= max_f <= FACILITIES_MAX or not 1 <= hist <= HISTORY_MAX:
        return response("invalid_argument", message="--max-facilities 1-20, --history 1-20.")
    try:
        return lookup(make(county, instances), name, city, address, max_f, hist)
    except ValueError as exc:
        return response("invalid_argument", message=str(exc))


# ---------- report / coverage ----------


def report(restaurant_id: str, day: str | None = None, instances: dict | None = None) -> dict:
    """Download the official inspection PDF where the county has one (Santa Clara)."""
    adapter, official_id = adapter_for_id(restaurant_id, instances)
    if adapter is None:
        return response("invalid_argument", message="Use a restaurant_id from `lookup`/`search`.")
    if hasattr(adapter, "report"):
        return adapter.report(official_id, day)
    extra = {}
    prefix = restaurant_id.partition(":")[0]
    if prefix == "sf":
        extra["portal_search_url"] = adapter.health(official_id, 1).get("portal_search_url")
    elif prefix == "smc":
        extra["facility_url"] = adapter.health(official_id, 1).get("facility_url")
    return response(
        "not_supported",
        county=adapter.county,
        message="This county's official reports can't be fetched by the script. "
        "San Francisco: open portal_search_url in a browser (View Original Inspection PDF). "
        "Alameda: online reports are paused; phone 510-567-6700. "
        "San Mateo: `health` already returns the full inspector text and readings; "
        "link facility_url.",
        **extra,
    )


def coverage(county: str | None = "santa_clara", instances: dict | None = None) -> dict:
    """Feed date and date range of one county, or of every county with county="all"."""
    if county == "all":
        per, sources, warnings = {}, [], []
        for c in ADAPTERS:
            out = make(c, instances).coverage()
            sources += out.pop("sources", [])
            warnings += [w for w in out.pop("warnings", []) if w not in warnings]
            per[c] = out
        ok = [v for v in per.values() if v.get("status") == "ok"]
        status = "ok" if len(ok) == len(per) else ("partial" if any(
            v.get("status") in ("ok", "partial") for v in per.values()) else "source_unavailable")
        return response(status, counties=per, planned_or_web_only=UNSUPPORTED,
                        sources=sources, warnings=warnings)
    adapter = make(county, instances)
    return adapter.coverage() if adapter else response("unsupported_county", county=county)


# ---------- recent problem inspections ----------


def seen_path() -> Path:
    return Settings().cache_path.parent / "recent_seen.json"


def recent(counties: list[str], since: str, until: str, city: str | None, problems_only: bool,
           new_only: bool, state: Path | None = None, instances: dict | None = None) -> dict:
    """Problem inspections in a date window, across counties, newest first. With new_only, items
    already returned by an earlier new_only run (remembered in a small local file) are dropped."""
    items, sources, warnings, per_county = [], [], [], {}
    for county in counties:
        cls = ADAPTERS.get(county)
        if cls is None or not hasattr(cls, "recent"):
            per_county[county] = {"status": "not_supported",
                                  "message": "This county can't be listed by date (Contra Costa: on-demand single "
                                  "lookups only)." if county == "contra_costa" else "Unknown county."}
            continue
        adapter = (instances or {}).get(county) or cls()
        out = adapter.recent(since, until, city, problems_only)
        sources += out.get("sources", [])
        warnings += [w for w in out.get("warnings", []) if w not in warnings]
        per_county[county] = {"status": out["status"], "count": len(out.get("items", [])),
                              "truncated": out.get("truncated", False)}
        if out["status"] != "ok":
            per_county[county]["message"] = out.get("message")
        for it in out.get("items", []):
            items.append({"county": county, **it})
    today = date.today().isoformat()
    future = [i for i in items if (i.get("date") or "") > today]
    if future:
        warnings.append(f"Dropped {len(future)} inspection(s) dated in the future (data-entry errors).")
        items = [i for i in items if i not in future]
    items.sort(key=lambda i: (i.get("date") or "", i["county"]), reverse=True)
    already = 0
    if new_only:
        state = state or seen_path()
        try:
            seen = json.loads(state.read_text()) if state.exists() else {}
        except (OSError, ValueError):
            seen = {}
            warnings.append("Could not read the list of already-reported inspections; starting fresh.")
        cutoff = (date.today() - timedelta(days=SEEN_KEEP_DAYS)).isoformat()
        seen = {k: v for k, v in seen.items() if v >= cutoff}
        fresh = [i for i in items if i["key"] not in seen]
        already = len(items) - len(fresh)
        for i in fresh:
            seen[i["key"]] = today
        items = fresh
        try:
            state.parent.mkdir(parents=True, exist_ok=True)
            state.write_text(json.dumps(seen, indent=0, sort_keys=True))
        except OSError:
            warnings.append("Could not save the list of reported inspections; the next run may repeat them.")
    ok = [c for c in per_county.values() if c["status"] == "ok"]
    status = "ok" if len(ok) == len(per_county) else ("partial" if ok else "source_unavailable")
    return response(status, since=since, until=until, city=city, problems_only=problems_only,
                    counties=per_county, item_count=len(items), already_reported=already if new_only else None,
                    items=items, sources=sources, warnings=warnings)


def recent_window(county: str | None = None, city: str | None = None, days: int = 7,
                  since: str | None = None, until: str | None = None, all_results: bool = False,
                  new_only: bool = False, instances: dict | None = None) -> dict:
    """`recent` with argument checking: a 1-93 day window, counties from a comma list,
    'all', or the city's county."""
    try:
        end = date.fromisoformat(until) if until else date.today()
        start = date.fromisoformat(since) if since else end - timedelta(days=days - 1)
    except ValueError:
        return response("invalid_argument", message="Dates must be YYYY-MM-DD.")
    if not 0 <= (end - start).days <= RECENT_MAX_DAYS - 1:
        return response("invalid_argument", message=f"The window must be 1-{RECENT_MAX_DAYS} days.")
    if county and county != "all":
        chosen = [c.strip() for c in county.split(",") if c.strip()]
    elif city and not county:
        routed = route_city(city)
        if routed["status"] != "ok":
            return routed
        chosen = [routed["county"]]
    else:
        chosen = list(RECENT_COUNTIES)
    return recent(chosen, start.isoformat(), end.isoformat(), city, not all_results, new_only,
                  instances=instances)
