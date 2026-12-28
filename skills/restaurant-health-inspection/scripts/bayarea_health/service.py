"""One query API over every county adapter. Plain dicts in, plain dicts out.

Both front ends call only this module:
  - the skill's CLI (scripts/health_lookup.py) prints these dicts as JSON;
  - the MCP servers (one per region, over mcp-common) return them as tool results.

Every function returns a dict with at least `status`, `sources` and `warnings`
(see common.response). Bad user input becomes status="invalid_argument", never an exception.
"""

from __future__ import annotations

import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

from . import match
from .adapters import UNSUPPORTED
from .common import Settings, clean_text, response, today_local
from .routing import (
    ADAPTERS, EVERY, RECENT_COUNTIES, RECENT_IN, REGIONS, city_key, counties,
    location, route_city, split_address, state_of,
)

LIMIT_MAX = 50
HISTORY_MAX = 20
FACILITIES_MAX = 20
RECENT_MAX_DAYS = 93
SEEN_KEEP_DAYS = 180
POOL = 1000  # rows asked per county before the local comparison; a mall address alone has 150+
ELSEWHERE_MAX = 3  # same-name branches offered next to the facilities at the given address


def make(county: str | None, instances: dict | None = None):
    """An adapter instance for `county`, or None if the county is not supported."""
    if not county or county not in EVERY:
        return None
    return (instances or {}).get(county) or EVERY[county]()


def adapter_for_id(restaurant_id: str, instances: dict | None = None):
    """(adapter, official_id) for a namespaced id such as scc:PR0300002, or (None, '')."""
    prefix, _, official_id = (restaurant_id or "").partition(":")
    for county, cls in EVERY.items():
        if cls.id_prefix == prefix and official_id:
            return make(county, instances), official_id
    return None, ""


# ---------- links ----------


def source_links(detail: dict) -> list[dict]:
    """The most direct official link for each inspection, for citing in the answer.

    Santa Clara: one official PDF per inspection. San Mateo: the facility's page on the county
    portal (every visit, violation and reading). SF: a prefilled portal search (the portal's
    PDF ids are not in the open data). King: the county's map at the shop, plus a table of its rows.
    Marin: that table only. Alameda and others: the county portal page.
    """
    links = []
    for insp in detail.get("inspections") or []:
        if insp.get("report_url"):
            links.append({"date": insp.get("date"), "kind": "official_pdf", "url": insp["report_url"]})
    if not links:
        if detail.get("facility_url"):
            links.append({"date": None, "kind": "facility_page", "url": detail["facility_url"]})
        if detail.get("map_url"):
            links.append({"date": None, "kind": "facility_map", "url": detail["map_url"]})
        if detail.get("records_url"):
            links.append({"date": None, "kind": "records_table", "url": detail["records_url"]})
        if links:
            return links
        if detail.get("portal_search_url"):
            links.append({"date": None, "kind": "portal_search", "url": detail["portal_search_url"]})
        elif detail.get("portal_url"):
            links.append({"date": None, "kind": "portal", "url": detail["portal_url"]})
    return links


# ---------- search / health ----------


def search(name: str | None, city: str | None = None, address: str | None = None,
           county: str | None = None, limit: int = 10, instances: dict | None = None,
           region: str | None = None) -> dict:
    """One literal query: every name word must occur in the registered name. The building block
    for callers with their own matching (webapp). The skill and the MCP use `find`."""
    if county == "all":
        if region and region != "bay_area":
            return response("invalid_argument", message="Use find for regional searches.")
        return search_all(name, address, limit, instances)
    route, err = location(city, address, county)
    if err:
        return err
    if route:
        county = county or route["county"]
        city = city_key(route["city"]).title()
    if not county:
        return response("invalid_argument", message="Give --county or --city.")
    if county not in EVERY or (region and county not in REGIONS[region]):
        return response("unsupported_county", county=county, where_to_look=UNSUPPORTED.get(county))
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


def health(restaurant_id: str, history: int = 5, instances: dict | None = None,
           region: str | None = None) -> dict:
    """Inspection history for one namespaced restaurant_id, with citable source_links."""
    if region and (restaurant_id or "").partition(":")[0] not in {EVERY[c].id_prefix for c in REGIONS[region]}:
        return response("invalid_argument", message="Use a restaurant_id from this region.")
    adapter, official_id = adapter_for_id(restaurant_id, instances)
    if adapter is None:
        return response("invalid_argument", message="Use a restaurant_id from `search`, e.g. scc:PR0300002.")
    if not 1 <= history <= HISTORY_MAX:
        return response("invalid_argument", message=f"--history must be 1-{HISTORY_MAX}.")
    out = adapter.health(official_id, history)
    if out.get("status") in ("ok", "partial"):
        out["source_links"] = source_links(out)
        out["latest"] = newest(out.get("inspections") or [], _visit_result(out))
    return out


# ---------- find: which registered facility is meant ----------


class _Down(Exception):
    def __init__(self, out: dict) -> None:
        super().__init__(out.get("message"))
        self.out = out


class _Finder:
    """One county, one question. `at_address` / `by_name` ask the county broadly and compare
    locally; `level` says how far the result can be trusted:

      confirmed   same name at the given address
      named       same name; no street address was given to check
      address     facilities at the address; no usable name was given to check
      candidates  something disagrees (other name there, other address, other city): ask, don't assume
    """

    def __init__(self, adapter, county: str, name: str | None, city: str | None, address: str | None) -> None:
        self.adapter, self.county = adapter, county
        self.name, self.city, self.address = name, city, address
        self.quadrants = getattr(adapter, "quadrants", False)
        self.typed = match.street(address, self.quadrants) if address else None
        self.readable = bool(match.words(name or ""))  # a Chinese-only name can't be compared
        self.sources: list = []
        self.warnings: list = []
        self.truncated = False
        self.hits: list = []
        self.level = "none"
        self.maybe: dict = {}  # restaurant_id -> candidate that doesn't fully agree

    def ask(self, name: str | None, city: str | None, address: str | None) -> list[dict]:
        out = self.adapter.search(name, city, address, POOL)
        self.sources += out.get("sources", [])
        # Advice about the raw rows ("some are closed") is redone in `advice` for the ones we keep.
        self.warnings += [w for w in out.get("warnings", []) if (out.get("has_more") or "cache" in w.lower()) and w not in self.warnings]
        if out["status"] == "source_unavailable":
            raise _Down(out)
        if out["status"] == "invalid_argument":
            raise ValueError(out.get("message"))
        self.truncated = self.truncated or bool(out.get("has_more"))
        return [self.label(c) for c in out.get("candidates") or []]

    def label(self, cand: dict) -> dict:
        """Copy with `match`: what agrees with the question and what doesn't."""
        score = None
        if self.readable:
            score = max(match.name_score(self.name, n, self.city or "")
                        for n in [cand.get("name") or "", *(cand.get("other_names") or []),
                                 cand.get("also_listed_as") or ""])
        place = "not_given"
        if self.typed:
            there = match.street(cand.get("address") or "", self.quadrants)
            place = ("same" if there and match.same_street(self.typed, there) else
                     "similar" if there and match.short_number(self.typed, there) else "different")
        mine, theirs = (match.unit(a or "", self.quadrants) for a in (self.address, cand.get("address")))
        town = city_key(cand.get("city") or "")
        return {**cand, "match": {
            "name": "not_given" if score is None else "same" if score >= match.SAME
            else "similar" if score >= match.SIMILAR else "different",
            "name_score": None if score is None else round(score, 2),
            "address": place,
            "unit": None if not (self.typed and mine and theirs) else "same" if mine == theirs else "different",
            "city": None if not self.city or not town else "same" if town == city_key(self.city) else "different",
        }}

    @staticmethod
    def rank(cand: dict) -> tuple:
        """Best first: open food permits, right unit, closest name, most recently inspected."""
        m, name = cand["match"], cand.get("name") or ""
        day = (cand.get("last_inspection_date") or "0000-00-00").replace("-", "")
        return ("CLOSED" in (cand.get("permit_status") or "").upper(),
                bool(match.SIDE_ROOM.search(name) or match.NOT_FOOD.search(cand.get("permit_type") or "")),
                m["city"] == "different", m["unit"] != "same", m["unit"] == "different",
                -(m["name_score"] or 0), -int(day), len(name), name, cand.get("address") or "")

    def settle(self, level: str, hits: list[dict]) -> bool:
        if not hits:
            return False
        self.level, self.hits = level, sorted(hits, key=self.rank)
        return True

    def keep(self, cands: list[dict]) -> None:
        for c in cands:
            self.maybe.setdefault(c["restaurant_id"], c)

    def judge(self, cands: list[dict]) -> bool:
        """Settle on the facilities at the given address, if their names allow it."""
        here = [c for c in cands if c["match"]["address"] == "same"]
        if not self.readable:
            if self.name:
                self.keep(here)
                return False
            return self.settle("address", [c for c in here if c["match"]["city"] != "different"])
        named = [c for c in here if c["match"]["name_score"] >= match.SIMILAR]
        if not named:  # 855 for 2855: only with the same name and unit
            named = [c for c in cands if c["match"]["address"] == "similar" and c["match"]["name"] == "same"
                     and c["match"]["unit"] == "same"]
            if named:
                self.warnings.append("The house number is registered differently; the name, street and unit agree.")
        named = [c for c in named if c["match"]["name"] == "same"] or named
        named = [c for c in named if c["match"]["unit"] == "same"] or named
        if any(c["match"]["city"] != "different" for c in named):
            named = [c for c in named if c["match"]["city"] != "different"]
        elif named:
            self.warnings.append(f"The county lists this address under {named[0].get('city')}, not {self.city}.")
        self.keep(here)
        return self.settle("confirmed", named)

    def at_address(self, wide: bool = True) -> bool:
        """By street number and street, whatever the registered name. `wide` adds retries for a
        different city or a street spelled another way."""
        if self.county == "contra_costa":
            # Fewest requests: the county's website is for single lookups (see the adapter).
            return self.judge(self.ask(self.name, self.city, self.address)) or bool(
                wide and self.name and self.city and self.judge(self.ask(None, self.city, self.address)))
        # The street alone: the adapters read the first comma part only.
        street = match.street_part(self.address)
        if self.judge(self.ask(None, self.city, street)):
            return True
        if not wide:
            return False
        if self.city and self.county != "san_francisco" and self.judge(self.ask(None, None, street)):
            return True
        return bool(self.city) and self.judge(self.ask(None, self.city, self.typed.number))

    def by_name(self, wide: bool = True) -> bool:
        """By name. With an address in the question the result is only ever a candidate."""
        queries = match.name_queries(self.name or "", self.city or "")
        if self.county == "contra_costa":
            queries = [self.name] if queries else []
        for query in queries if wide else queries[:1]:
            found = [c for c in self.ask(query, self.city, None) if c["match"]["name_score"] >= match.SIMILAR]
            same = [c for c in found if c["match"]["name"] == "same" and c["match"]["city"] != "different"]
            self.keep(sorted(found, key=self.rank))
            if same:
                return not self.typed and self.settle("named", same)
        if wide and queries and self.city and self.county not in ("san_francisco", "contra_costa"):
            for query in queries[:2]:
                found = [c for c in self.ask(query, None, None) if c["match"]["name_score"] >= match.CLOSE]
                self.keep(found)
                if found:
                    break
        return False

    def run(self) -> None:
        if self.typed and self.at_address():
            return
        if self.readable:
            self.by_name()
        self.finish()

    def finish(self) -> None:
        """No agreement: offer what came close."""
        if self.level != "none" or not self.maybe:
            return
        here, elsewhere = [], []
        for c in sorted(self.maybe.values(), key=self.rank):
            (here if c["match"]["address"] == "same" else elsewhere).append(c)
        close = [c for c in elsewhere if (c["match"]["name_score"] or 0) >= match.CLOSE]
        if here:
            # One same-name place elsewhere may be this one, moved or mistyped. Several are just a chain.
            close = close[:ELSEWHERE_MAX]
            hits = close + here if len(close) == 1 else here + close
        else:
            hits = close or ([] if self.typed else elsewhere)
        if hits:
            self.level, self.hits = "candidates", hits


def advice(cands: list[dict]) -> list[str]:
    """Warnings about the facilities actually returned."""
    out = []
    if any("CLOSED" in (c.get("permit_status") or "").upper() for c in cands):
        out.append("Some matches have a closed permit (permit_status); they are past businesses.")
    old = (today_local() - timedelta(days=3 * 365)).isoformat()
    if any(c.get("last_inspection_date") and c["last_inspection_date"] < old for c in cands):
        out.append("Some matches were last inspected over three years ago (last_inspection_date) and may be closed.")
    renamed = [c for c in cands if c.get("other_names")]
    if renamed:
        out.append("Some permits were registered under other names too (`other_names`): a rename or a new owner, so "
                   "older inspections may belong to the previous business.")
    return out


MESSAGES = {
    "one": "One match. Check the address, then use restaurant_id for its history.",
    "many": "Several matches, best first: confirm the full address before fetching history.",
    "candidates": "Nothing agrees with everything given. `match` shows what differs for each candidate (another "
    "name at that address can be a renamed shop, a host store or a neighbour; the same name elsewhere is another "
    "branch). Confirm with the user or by address and unit before reporting any of them as this restaurant.",
    "chinese": "The county registers English names only, so this name can't be compared. Search again with the "
    "restaurant's English name, or with its street address and city.",
    "none": "No match in the county's records under this name or address. Try the registered English name or the "
    "street address with its city. Not finding it does not mean it was never inspected.",
}


def _none(name: str | None) -> str:
    return MESSAGES["chinese" if name and not match.words(name) else "none"]


def _question(name, city, address, county, region: str | None = None) -> tuple[dict | None, dict]:
    """Clean the arguments and work out the county. Returns (error_response, question)."""
    name, city, address = clean_text(name, "name"), clean_text(city, "city"), clean_text(address, "address")
    notes = []
    home = REGIONS[region or "bay_area"]
    allowed = home if region else EVERY
    route, error = location(city, address, county)
    if error:
        return error, {}
    if route:
        city = route["city"]
    if not name and not address:
        return response("invalid_argument", message="Give a name, an address, or both."), {}
    if county and county != "all":
        if county not in allowed:
            return response("unsupported_county", county=county, where_to_look=UNSUPPORTED.get(county)), {}
        targets = [county]
    elif route:
        targets = [c for c in route["counties"] if c in allowed]
        if not targets:
            return response("unsupported_county", city=city, county=route["county"]), {}
        if county == "all":
            notes.append(f"Searched only the counties covering {city}. Leave the city out to search every county.")
        county = targets[0]
    else:
        targets = list(home)
        county = "all"
        if not region:
            notes.append("Searched the Bay Area counties only. For the Seattle area give the city, "
                         "or a county: king, snohomish, pierce, kitsap.")
        if not name:
            return response("invalid_argument", message="An address-only search needs a city or county."), {}
    if city:
        city = city_key(city).title()
    return None, {"name": name, "city": city, "address": address, "county": county, "counties": targets, "notes": notes}


def _each(finders: list[_Finder], step) -> dict:
    """Run `step` on every county at once. {county: message} of the ones that failed."""
    def one(f: _Finder) -> str | None:
        try:
            step(f)
        except _Down as exc:
            return str(exc) or "source unavailable"
        return None

    with ThreadPoolExecutor(max(1, len(finders))) as pool:
        return {f.county: err for f, err in zip(finders, pool.map(one, finders)) if err}


def _resolve(q: dict, instances: dict | None) -> tuple[list[_Finder], dict]:
    """Finders with their results, and {county: message} for the counties that failed."""
    finders = [_Finder(make(c, instances), c, q["name"], q["city"], q["address"]) for c in q["counties"]]
    if q["address"] and not finders[0].typed:
        finders[0].warnings.append("The address has no house number, so only the name was searched."
                                   if q["name"] else "An address search needs a house number.")
    if q["county"] != "all":  # two for a town that crosses a county line
        return finders, _each(finders, _Finder.run)
    # Every county: one precise question each; the broader ones only if nobody has it.
    failed = _each(finders, lambda f: f.at_address(False) if f.typed else f.by_name(False))
    if not any(f.level in ("confirmed", "named") for f in finders):
        rest = [f for f in finders if f.county not in failed]
        # No broad name search on Contra Costa's website; its one question has been asked.
        failed.update(_each([f for f in rest if f.county != "contra_costa"], _Finder.by_name))
        for f in finders:
            f.finish()
    return finders, failed


def _merged(finders: list[_Finder]) -> tuple[str, list[_Finder]]:
    """Counties that have the place win over counties with mere candidates."""
    for level in ("confirmed", "named", "address", "candidates"):
        chosen = [f for f in finders if f.level == level]
        if chosen:
            return level, chosen
    return "none", []


def _result_county(requested: str, chosen: list[_Finder]) -> str:
    if requested != "all" and len(chosen) == 1:
        return chosen[0].county
    return requested


def find(name: str | None, city: str | None = None, address: str | None = None, county: str | None = None,
         limit: int = 10, instances: dict | None = None, region: str | None = None) -> dict:
    """Candidates for the restaurant the user means, best first, each with `match`.

    status: ok = one facility agrees with everything given; ambiguous = several do, or none does
    fully (match_level "candidates"); not_found."""
    if not 1 <= limit <= LIMIT_MAX:
        return response("invalid_argument", message=f"limit must be 1-{LIMIT_MAX}.")
    try:
        err, q = _question(name, city, address, county, region)
        if err:
            return err
        finders, failed = _resolve(q, instances)
    except ValueError as exc:
        return response("invalid_argument", message=str(exc))
    level, chosen = _merged(finders)
    # Counties in turn, so one county's branches don't push the others off the list.
    found = [c for f in chosen for c in f.hits]
    if len(chosen) > 1:
        found.sort(key=_Finder.rank)
    out = {
        "county": _result_county(q["county"], chosen), "match_level": level, "candidates": found[:limit],
        "has_more": len(found) > limit or any(f.truncated for f in finders if f.level != "confirmed"),
        "sources": [s for f in finders for s in f.sources],
        "warnings": q["notes"] + list(dict.fromkeys(w for f in finders for w in f.warnings)),
    }
    if len(finders) > 1:
        out["counties"] = {}
        for f in finders:
            if f.county in failed:
                item = {"status": "source_unavailable", "message": failed[f.county], "count": 0}
            elif f in chosen:
                item = {"status": "ok", "count": len(f.hits)}
            else:
                item = {"status": "partial" if f.truncated else "not_found", "count": 0}
            out["counties"][f.county] = item
    if failed:
        out["warnings"].append(f"Could not reach: {', '.join(failed)}; matches there may be missing.")
        if len(failed) == len(finders) or (not found and len(finders) == 1):
            return response("source_unavailable", **{**out, "message": next(iter(failed.values()))})
    if not found:
        if failed or out["has_more"]:
            return response("partial", message="Search incomplete. Narrow the address or name and retry.", **out)
        return response("not_found", **{**out, "message": _none(q["name"])})
    out["warnings"] += advice(out["candidates"])
    kind = "candidates" if level == "candidates" else "one" if len(found) == 1 else "many"
    return response("ok" if kind == "one" else "ambiguous", **{**out, "message": MESSAGES[kind]})


# ---------- lookup: find, then history ----------


def newest(inspections: list[dict], has_visit_result: bool = True) -> dict:
    """The latest visit, the latest with a placard and the latest with a score can be three
    different days (a follow-up has no score), so each carries its own date. A county that reports
    closures but no pass has no "latest placard": an old closure would look current."""
    def first(test):
        i = next((i for i in inspections if test(i)), None)
        return i and {"date": i.get("date"), "result": i.get("result"), "score": i.get("score"), "type": i.get("type"),
                      **{k: i[k] for k in ("penalty_points", "red_points", "program") if i.get(k) is not None}}

    out = {"inspection": first(lambda i: True), "placard": first(lambda i: i.get("result") not in (None, "unknown"))}
    if not has_visit_result:
        del out["placard"]
    for entry in out.values():
        same_day = {i.get("result") for i in inspections if entry and i.get("date") == entry["date"]} - {None, "unknown"}
        if len(same_day) > 1:  # no time of day: any single "latest result" would be a guess
            entry.update(result=None, same_day_results=sorted(same_day))
    if any(i.get("score") is not None for i in inspections):
        out["score"] = first(lambda i: i.get("score") is not None)
    return out


def _visit_result(detail: dict) -> bool:
    return (detail.get("capabilities") or {}).get("has_visit_result", True)


def _histories(finder: _Finder, max_facilities: int, history: int) -> tuple[list[dict], list, list]:
    facilities, sources, warnings = [], [], []
    hits = finder.hits[:max_facilities]
    # One at a time, unless the county's pages are so slow that a chain would time out.
    with ThreadPoolExecutor(getattr(finder.adapter, "health_workers", 1)) as pool:
        details = list(pool.map(lambda c: finder.adapter.health(c["restaurant_id"].split(":", 1)[1], history), hits))
    for cand, detail in zip(hits, details):
        sources += detail.get("sources", [])
        warnings += [w for w in detail.get("warnings", []) if w not in warnings]
        detail = {k: v for k, v in detail.items() if k not in ("sources", "warnings")}
        detail.setdefault("county", finder.county)
        rest = detail.get("restaurant")
        # search results carry fields health doesn't return (permit status, latest result, match)
        detail["restaurant"] = {**cand, **{k: v for k, v in rest.items() if v is not None}} if isinstance(rest, dict) else cand
        detail["source_links"] = source_links(detail)
        if detail.get("inspections"):
            detail["latest"] = newest(detail["inspections"], _visit_result(detail))
        facilities.append(detail)
    return facilities, sources, warnings


def _lookup(finders: list[_Finder], failed: dict, max_facilities: int, history: int, county: str, notes=()) -> dict:
    level, chosen = _merged(finders)
    sources = [s for f in finders for s in f.sources]
    warnings = list(notes) + list(dict.fromkeys(w for f in finders for w in f.warnings))
    facilities, per_county = [], {}
    for f in finders:
        info = {"status": "not_found", "facility_count": 0, "has_more_facilities": False}
        if f.county in failed:
            info.update(status="source_unavailable", message=failed[f.county])
        elif f in chosen and level != "candidates":
            got, more_sources, more_warnings = _histories(f, max_facilities, history)
            facilities += got
            sources += more_sources
            warnings += [w for w in more_warnings if w not in warnings]
            bad = any(g["status"] in ("partial", "source_unavailable") for g in got)
            info.update(status="partial" if bad else "ok", facility_count=len(got),
                        has_more_facilities=len(f.hits) > max_facilities or (f.truncated and level != "confirmed"))
        elif f in chosen:
            info.update(status="ambiguous", candidate_count=len(f.hits))
        if f.truncated and f.level != "confirmed":
            info["has_more_facilities"] = True
            if info["status"] == "not_found":
                info["status"] = "partial"
        per_county[f.county] = info
    out = {"county": _result_county(county, chosen), "match_level": level, "facility_count": len(facilities), "facilities": facilities,
           "has_more_facilities": any(i["has_more_facilities"] for i in per_county.values()),
           "sources": sources, "warnings": warnings}
    if len(finders) > 1:
        out["counties"] = per_county
    if failed:
        warnings.append(f"Could not reach: {', '.join(failed)}; branches there may be missing.")
    if facilities:
        warnings += advice([f["restaurant"] for f in facilities])
        partial = failed or any(i["status"] == "partial" for i in per_county.values())
        return response("partial" if partial else "ok", **out)
    if level == "candidates":
        found = sorted((c for f in chosen for c in f.hits), key=_Finder.rank) if len(chosen) > 1 else chosen[0].hits
        warnings += advice(found[:10])
        return response("ambiguous", candidates=found[:10], message="No history was fetched. " + MESSAGES["candidates"], **out)
    if failed and (len(finders) == 1 or len(failed) == len(finders)):
        return response("source_unavailable", message=next(iter(failed.values())), **out)
    if failed or out["has_more_facilities"]:
        return response("partial", message="Search incomplete. Narrow the address or name and retry.", **out)
    return response("not_found", message=_none(finders[0].name), **out)


def lookup(adapter, name, city, address, max_facilities: int, history: int) -> dict:
    """One county: find the restaurant, then fetch the history of every facility that agrees
    (all branches when no address was given)."""
    finder = _Finder(adapter, adapter.county, name, city, address)
    failed = _each([finder], _Finder.run)
    return _lookup([finder], failed, max_facilities, history, adapter.county)


def lookup_all(name: str, max_facilities: int, history: int, adapters: dict | None = None) -> dict:
    """Chains: the same name in every supported county (Contra Costa included: still one
    name search, i.e. one user question). Facilities are listed per county."""
    return lookup_place(name, county="all", max_facilities=max_facilities, history=history, instances=adapters)


def lookup_place(name: str | None, city: str | None = None, address: str | None = None,
                 county: str | None = None, max_facilities: int | None = None,
                 history: int | None = None, instances: dict | None = None, region: str | None = None) -> dict:
    """The default one-call path: work out the county (from the city, or the city inside a full
    address), find the restaurant and return its history. With neither, every county is searched.
    When nothing agrees with everything given, `candidates` is returned without histories."""
    try:
        err, q = _question(name, city, address, county, region)
        if err:
            return err
        everywhere = q["county"] == "all"
        max_f, hist = max_facilities or (15 if everywhere else 5), history or (5 if everywhere else 10)
        if not 1 <= max_f <= FACILITIES_MAX or not 1 <= hist <= HISTORY_MAX:
            return response("invalid_argument", message="--max-facilities 1-20, --history 1-20.")
        finders, failed = _resolve(q, instances)
        return _lookup(finders, failed, max_f, hist, q["county"], q["notes"])
    except ValueError as exc:
        return response("invalid_argument", message=str(exc))


# ---------- report / coverage ----------


def report(restaurant_id: str, day: str | None = None, instances: dict | None = None) -> dict:
    """Download the official inspection PDF where the county has one (Santa Clara, Contra Costa, Pierce)."""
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
        "King, Snohomish and Kitsap: `health` already returns everything the county publishes as text. "
        "San Mateo: `health` already returns the full inspector text and readings; "
        "link facility_url.",
        **extra,
    )


def coverage(county: str | None = "santa_clara", instances: dict | None = None, region: str | None = None) -> dict:
    """Feed date and date range of one county, or of every county with county="all"."""
    if county == "all":
        per, sources, warnings = {}, [], []
        for c in REGIONS[region] if region else EVERY:
            out = make(c, instances).coverage()
            sources += out.pop("sources", [])
            warnings += [w for w in out.pop("warnings", []) if w not in warnings]
            per[c] = out
        ok = [v for v in per.values() if v.get("status") == "ok"]
        status = "ok" if len(ok) == len(per) else ("partial" if any(
            v.get("status") in ("ok", "partial") for v in per.values()) else "source_unavailable")
        return response(status, counties=per, planned_or_web_only=UNSUPPORTED,
                        sources=sources, warnings=warnings)
    adapter = None if region and county not in REGIONS[region] else make(county, instances)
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
        cls = EVERY.get(county)
        if cls is None or not hasattr(cls, "recent"):
            per_county[county] = {"status": "not_supported",
                                  "message": "Unknown county." if county not in EVERY else
                       "This county can't be listed by date" + (" (Contra Costa: on-demand single lookups only)."
                                                                if county == "contra_costa" else "; look up one place at a time.")}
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
    today = today_local().isoformat()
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
    if per_county and all(v["status"] == "not_supported" for v in per_county.values()):
        status = "not_supported"
    return response(status, since=since, until=until, city=city, problems_only=problems_only,
                    counties=per_county, item_count=len(items), already_reported=already if new_only else None,
                    items=items, sources=sources, warnings=warnings)


def recent_window(county: str | None = None, city: str | None = None, days: int = 7,
                  since: str | None = None, until: str | None = None, all_results: bool = False,
                  new_only: bool = False, instances: dict | None = None, region: str | None = None) -> dict:
    """`recent` with argument checking: a 1-93 day window, counties from a comma list,
    'all', or the city's county."""
    try:
        end = date.fromisoformat(until) if until else today_local()
        start = date.fromisoformat(since) if since else end - timedelta(days=days - 1)
    except ValueError:
        return response("invalid_argument", message="Dates must be YYYY-MM-DD.")
    if not 0 <= (end - start).days <= RECENT_MAX_DAYS - 1:
        return response("invalid_argument", message=f"The window must be 1-{RECENT_MAX_DAYS} days.")
    note = None
    if county and county != "all":
        chosen = list(dict.fromkeys(c.strip() for c in county.split(",") if c.strip()))
        if not chosen:
            return response("invalid_argument", message="Give at least one county.")
        if city:
            for target in chosen:
                _, error = location(city, None, target)
                if error:
                    return error
    elif city:
        routed = route_city(city)
        if routed["status"] != "ok":
            return routed
        chosen = routed["counties"]
    else:
        chosen = list(RECENT_IN[region or "bay_area"])
        if region == "seattle":
            note = "Only King County can be listed by date; Snohomish, Pierce and Kitsap are not included."
    outside = [c for c in chosen if region and c not in REGIONS[region]]
    if outside:
        return response("unsupported_county", county=outside[0], where_to_look=UNSUPPORTED.get(outside[0]))
    city = city_key(city).title() if city else None
    out = recent(chosen, start.isoformat(), end.isoformat(), city, not all_results, new_only,
                 instances=instances)
    if note:
        out["warnings"].append(note)
    return out
