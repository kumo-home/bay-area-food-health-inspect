"""Search all facilities by name or address, including those outside the yellow and red lists.
"""

from __future__ import annotations

import re
from typing import NamedTuple

import matching
import points
import ratings
import regions
from bayarea_health import service
from bayarea_health.adapters import alameda, king
from bayarea_health.common import CachedFetcher, Settings, SourceError, date_value, number

FRESH = 60  # Seconds. Reuse live results for at most one minute.
LIMIT = 300  # Per-county cap. A single mall can have over a hundred tenants at one address.
ROWS = 5000
PORTAL_ROWS = 2000

# Address matching

SUFFIX = {"STREET": "ST", "STR": "ST", "AVENUE": "AV", "AVE": "AV", "ROAD": "RD", "BOULEVARD": "BL", "BLVD": "BL", "BLV": "BL",
          "DRIVE": "DR", "LANE": "LN", "COURT": "CT", "PLACE": "PL", "PARKWAY": "PKWY", "PKY": "PKWY", "PY": "PKWY",
          "EXPRESSWAY": "EX", "EXPWY": "EX", "EXPY": "EX", "EXP": "EX", "HIGHWAY": "HWY", "HY": "HWY", "CIRCLE": "CIR", "CR": "CIR",
          "CI": "CIR", "SQUARE": "SQ", "TERRACE": "TER", "PLAZA": "PZ", "PLZ": "PZ", "WAY": "WY", "CENTER": "CTR", "ALLEY": "AL", "ALY": "AL"}
SUFFIXES = set(SUFFIX.values())
WAYS = {"NORTH": "N", "SOUTH": "S", "EAST": "E", "WEST": "W"}
ORDINALS = {w: f"{n}{'ST' if n == 1 else 'ND' if n == 2 else 'RD' if n == 3 else 'TH'}" for n, w in enumerate(
    "FIRST SECOND THIRD FOURTH FIFTH SIXTH SEVENTH EIGHTH NINTH TENTH ELEVENTH TWELFTH".split(), 1)}
# Normalize highway names such as STATE ROUTE 1 and CA-1.
ROUTE = re.compile(r"^(\s*\d+[A-Z]?\s+)(?:CA|SR|STATE (?:ROUTE|RTE|HIGHWAY|HWY)|HIGHWAY|HWY|ROUTE|RTE)[\s-]*(\d{1,3})\b")
UNIT = re.compile(r"(#|\b(STE|SUITE|UNIT|SPC|SPACE|BLDG|KIOSK|RM|FL)\b).*$")


class Street(NamedTuple):
    number: str
    way: str  # N, S, E or W when specified.
    core: str  # Street name without direction or suffix.
    suffix: str


QUADRANTS = {**WAYS, "NORTHEAST": "NE", "NORTHWEST": "NW", "SOUTHEAST": "SE", "SOUTHWEST": "SW"}


def street(address: str, quadrants: bool = False) -> Street | None:
    """Split house number, direction, street name and suffix, ignoring suite numbers. With `quadrants`, the
    direction may also be NE, NW, SE or SW and follow the street name, as in NE 45TH ST and 9TH AVE N.
    """
    text = UNIT.sub("", (address or "").upper().split(",")[0])
    text = re.sub(r"^(\s*\d+)\s*-\s*\d+\b", r"\1", text)  # 101-105 MAIN ST
    text = ROUTE.sub(r"\1HWY \2", text)
    m = re.match(r"\s*0*(\d+)[A-Z]?\s+(.*)", text)
    words = [ORDINALS.get(w, re.sub(r"^0+(?=\d)", "", w)) for w in re.findall(r"[A-Z0-9]+", re.sub(r"['’`]", "", m[2]))] if m else []
    ways = QUADRANTS if quadrants else WAYS
    words = [SUFFIX.get(w, ways.get(w, w)) for w in words]
    if not words:
        return None
    way = ""
    # B in S B ST and E in E ST are street names.
    if len(words) > 1 and words[0] in ways.values() and words[1] not in SUFFIXES:
        way, words = words[0], words[1:]
    if len(words) > 1 and words[0] == "THE":
        words = words[1:]
    end = next((i for i, w in enumerate(words) if i and w in SUFFIXES), len(words))
    if quadrants and not way:
        after = words[end + 1:end + 2] if end < len(words) else words[-1:] if len(words) > 1 else []
        if after and after[0] in ways.values():
            way = after[0]
            end = end if end < len(words) else end - 1
            if end == len(words) - 1:
                words = words[:-1]
    return Street(m[1], way, " ".join(words[:end]), words[end] if end < len(words) else "")


def same_street(typed: Street, official: Street) -> bool:
    """Reject differing suffixes or directions only when both addresses specify them."""
    if typed.number != official.number or (typed.way and official.way and typed.way != official.way):
        return False
    if typed.suffix and official.suffix and typed.suffix != official.suffix:
        return False
    mine, theirs = typed.core.replace(" ", ""), official.core.replace(" ", "")  # O'FARRELL / O FARRELL
    if mine == theirs:
        return True
    # A trailing letter can be an unmarked unit, as in 1929 BROADWAY A.
    return not typed.suffix and theirs.startswith(mine)


def split_city(text: str, region: regions.Region = regions.DEFAULT) -> tuple[str, str]:
    """Strip city, state and ZIP. Return the remainder and city without consuming a bare number or direction."""
    text = " ".join(text.split()).strip(" ,")
    text = re.sub(r"[\s,]+(?:USA|U\.S\.A\.)$", "", text, flags=re.I)
    text = re.sub(r"[\s,]+\d{5}(?:-\d{4})?$", "", text)
    text = re.sub(rf"[\s,]+(?:{region.state}|{region.state_name})\.?$", "", text, flags=re.I)
    for city in region.city_names:
        m = re.search(rf"[\s,]+{re.escape(city)}$", text, re.I)
        if m and re.search(r"[A-Z]{2}|\b[A-Z]\b.*\b(?:ST|AVE?)\b", re.sub(r"\b(?:THE|EL|[NSEW]|NORTH|SOUTH|EAST|WEST)\b", "", text[:m.start()].upper())):
            return text[:m.start()].strip(" ,"), city
    return text, ""


# Name matching


def squash(text: str) -> str:
    return "".join(matching.words(text))


def name_pattern(text: str) -> str:
    """Interleave LIKE wildcards to tolerate punctuation and spacing differences."""
    tight = squash(text)
    return "%" + "%".join(tight if len(tight) > 4 else matching.words(text)) + "%"


# Public county datasets

# SF permits also include tobacco, massage, laundry, tattoo, pet and pool businesses.
NOT_FOOD = re.compile(r"TOBACCO|MASSAGE|LAUNDR|TATTOO|KENNEL|\bPET\b|SWIMMING", re.I)


def _row(county: str, oid: object, name: object, address: object, city: object, code: object, lat: object, lng: object,
         last: str | None = None, **extra) -> dict:
    prefix = regions.ADAPTERS[county].id_prefix
    lat, lng = number(lat), number(lng)
    clean = lambda v: " ".join(str(v or "").split())  # noqa: E731
    return {"id": f"{prefix}:{oid}", "name": clean(name), "address": clean(address), "city": clean(city),
            "postal_code": clean(code)[:5], "lat": round(lat, 5) if lat and lng else None,
            "lng": round(lng, 5) if lat and lng else None, "last": last, **extra}


# County to name and address columns.
COLUMNS = {"santa_clara": ("upper(name)", "address"), "san_francisco": ("upper(dba)", "street_address_clean"),
           "marin": ("upper(business_name)", "formatted_address"), "alameda": ("UPPER(Facility_Name)", "Address"),
           "king": ("upper(name || ' ' || coalesce(program_identifier, ''))", "upper(address)")}


def rows(county: str, where: str, adapter, limit: int = ROWS) -> tuple[list[dict], bool]:
    """Return one row per ID and a truncation flag. Keep the most recently inspected name."""
    if county == "santa_clara":
        got = adapter._query("businesses", {"$select": "business_id,name,address,city,postal_code,latitude,longitude",
                                            "$where": where, "$order": "business_id", "$limit": limit}, [], [])
        out = [_row(county, r.get("business_id"), r.get("name"), r.get("address"), r.get("city"), r.get("postal_code"),
                    r.get("latitude"), r.get("longitude")) for r in got]
        return [r for r in out if r["name"]], len(got) >= limit
    if county == "king":
        got, page = [], [{}]
        while page and len(got) < limit:
            page = adapter._query({"$select": f"{king.BUSINESS_FIELDS},max(inspection_date) as last_day", "$where": where,
                                   "$group": king.BUSINESS_FIELDS, "$order": "business_id", "$limit": ROWS, "$offset": len(got)}, "find", [], [])
            got += page
            if len(page) < ROWS:
                break
        out = []
        for r in got:
            if not (r.get("business_id") and r.get("name")):
                continue
            place = adapter._restaurant(r)
            at = points.known(place["address"], place["postal_code"]) or (None, None)
            out.append(_row(county, r["business_id"], ratings.title(place["name"], place["also_listed_as"]), place["address"], place["city"],
                            place["postal_code"], *at, date_value(r.get("last_day"))))
        return out, len(got) >= limit
    if county == "alameda":
        got, more, offset = [], True, 0
        while more and len(got) < limit:
            page, more = adapter._features(
                {"where": where, "groupByFieldsForStatistics": "Facility_ID,Facility_Name,Address,City,Zip,Latitude,Longitude",
                 "outStatistics": '[{"statisticType":"max","onStatisticField":"Activity_Date","outStatisticFieldName":"last_day"}]',
                 "orderByFields": "Facility_ID", "resultOffset": offset, "resultRecordCount": 2000, "returnGeometry": "false"},
                "find", [], [])
            got, offset = got + page, offset + len(page)
            more = more and bool(page)
        listed = [(alameda.epoch_or_date(r.get("last_day")), r.get("Facility_ID"), r.get("Facility_Name"), r.get("Address"), r.get("City"),
                   r.get("Zip"), r.get("Latitude"), r.get("Longitude"), "") for r in got]
        cut = more
    elif county == "san_francisco":
        fields = "permit_number,dba,street_address_clean,permit_type"
        got = adapter._query({"$select": f"{fields},max(latitude) as lat,max(longitude) as lng,max(inspection_date) as last_day",
                              "$where": f"permit_number IS NOT NULL AND ({where})", "$group": fields, "$order": "permit_number",
                              "$limit": limit}, "find", [], [])
        listed = [(date_value(r.get("last_day")), r.get("permit_number"), r.get("dba"), r.get("street_address_clean"), "San Francisco", "",
                   r.get("lat"), r.get("lng"), r.get("permit_type")) for r in got if not NOT_FOOD.search(r.get("permit_type") or "")]
        cut = len(got) >= limit
    else:
        fields = "business_id,business_name,formatted_address,business_city,business_postal_code"
        got = adapter._query({"$select": f"{fields},max(businessaddress.latitude) as lat,max(businessaddress.longitude) as lng,"
                                         "max(inspection_date) as last_day",
                              "$where": where, "$group": fields, "$order": "business_id", "$limit": limit}, "find", [], [])
        listed = [(date_value(r.get("last_day")), r.get("business_id"), r.get("business_name"), (r.get("formatted_address") or "").split(",")[0],
                   r.get("business_city"), r.get("business_postal_code"), r.get("lat"), r.get("lng"), "") for r in got]
        cut = len(got) >= limit
    merged: dict[str, dict] = {}
    for last, oid, name, address, city, code, lat, lng, _ in sorted(listed, key=lambda r: r[0] or ""):
        if oid and name:
            merged[str(oid)] = _row(county, oid, name, address, city, code, lat, lng, last)
    return list(merged.values()), cut


# Ignore common business categories when selecting search terms.
KINDS = set("""IZAKAYA TRATTORIA OSTERIA TAVERNA TAVERN BRASSERIE CANTINA TAQUERIA HANDROLL ROLL ROLLS STEAKHOUSE STEAK LOUNGE
ROOFTOP PUB BREWERY TASTING PIZZERIA BAKERY ROASTERS CREAMERY DESSERT DESSERTS CURRY TACOS HANDCRAFTED AUTHENTIC PUBLIC""".split())


def live_adapter(county: str, instances: dict | None = None):
    if instances and county in instances:
        return instances[county]
    settings = Settings()
    # Reuse Contra Costa responses for an hour to limit portal traffic.
    settings.cache_ttl = 3600 if county == "contra_costa" else FRESH
    settings.max_stale = 0  # Report outages instead of substituting stale results.
    return regions.ADAPTERS[county](CachedFetcher(settings))


def _portal(county: str, adapter, name: str, typed: Street | None) -> tuple[list[dict], bool]:
    """Use the official search portals for San Mateo and Contra Costa."""
    address = None
    if typed:
        # Search by street name when a short house number would match much of Contra Costa.
        short = county == "contra_costa" and len(typed.number) < 3 and re.search(r"[A-Z0-9]{3}", typed.core)
        address = max(typed.core.split(), key=len) if short else typed.number
    out = adapter.search(name or None, None, address, PORTAL_ROWS)
    if out["status"] == "source_unavailable":
        raise SourceError(out.get("message") or "")
    return [_row(county, c["official_id"], c["name"], c["address"], c["city"], c.get("postal_code"), None, None,
                 closed="CLOSED" in (c.get("permit_status") or "").upper())
            for c in out.get("candidates") or []], bool(out.get("has_more"))


def find(text: str, county: str, name: str = "", instances: dict | None = None) -> dict:
    """Return status, items, pagination and possible nearby matches."""
    region = regions.of_county(county)
    body, city = split_city(text, region)
    typed = street(body, region.quadrants)
    label, label_city = split_city(text, region)
    if city and county not in region.cities[city] and typed:
        return {"status": "ok", "items": [], "more": False, "near": False}
    if not typed and len(squash(text)) < 2:
        return {"status": "need_english", "items": [], "more": False, "near": False}
    adapter = live_adapter(county, instances)

    def is_here(r: dict) -> bool:
        return bool(typed and (s := street(r["address"], region.quadrants)) and same_street(typed, s))

    whole, part = squash(text), squash(label) if label_city and county in region.cities[label_city] else ""

    def is_named(r: dict) -> bool:
        official = squash(r["name"])
        return whole in official or bool(part and part in official and squash(label_city) in squash(r["city"]))

    try:
        # Numbers can begin a business name, as in 7 Leaves or 99 Ranch.
        both = typed and not typed.suffix and not name
        if county in COLUMNS:
            by_name, by_address = COLUMNS[county]
            wanted = [f"{by_address} like '{typed.number} %'"] if typed else []
            if typed and county == "marin":
                wanted.append(f"{by_address} like '\"{typed.number} %'")  # Some rows have an extra pair of outer quotes.
            if both or not typed:
                wanted.append(f"{by_name} like '{name_pattern(label if part else text)}'")
            found, cut = rows(county, " OR ".join(wanted), adapter)
        else:
            found, cut = _portal(county, adapter, "" if typed else (label if part else text), typed)
            if both and not any(map(is_here, found)):
                found, cut = _portal(county, adapter, text, None)
        items = [r for r in found if is_here(r) or ((both or not typed) and is_named(r))]
        if typed and city:
            # Street addresses repeat across cities, and registered cities can differ from mailing addresses.
            items = [r for r in items if squash(r["city"]) == squash(city)] or items
        near = False
        if not items and not typed and not (label_city and not part):  # Keep approximate matches in the requested city's county.
            # Retry with the most distinctive word, ignoring the city in the business name.
            padded = f" {' '.join(matching.words(label))} "
            place = label_city or next((c for c in region.city_names if f" {c} " in padded), "")
            # Izakaya Rintaro is registered as RINTARO.
            own = matching.distinctive(label, place)
            key = max([w for w in own if w not in KINDS] or own, key=len, default="")
            if len(key) >= 3:
                if county in COLUMNS:
                    if squash(key) != squash(label if part else text):
                        found, cut = rows(county, f"{COLUMNS[county][0]} like '{name_pattern(key)}'", adapter)
                items = [r for r in found if matching.name_score(label, r["name"], place) >= 0.6
                         and (not part or squash(label_city) in squash(r["city"]))]
                near = bool(items)
    except SourceError:
        return {"status": "source_unavailable", "items": [], "more": False, "near": False}
    for r in items:
        r["county"] = county
        if name:
            r["same"] = matching.name_score(name, r["name"], r["city"]) >= 0.6
    # Put closed permits last and sort dated records by latest inspection.
    items.sort(key=lambda r: r["name"].upper())
    items.sort(key=lambda r: r["last"] or "", reverse=True)
    items.sort(key=lambda r: bool(r.get("closed")))
    return {"status": "ok", "items": items[:LIMIT], "more": cut or len(items) > LIMIT, "near": near}


def directory(county: str, instances: dict | None = None) -> dict:
    """Compact directory row with ID, name, address, city, ZIP, coordinates and inspection date."""
    try:
        found, cut = rows(county, "1=1", (instances or {}).get(county) or service.make(county), 50_000)
    except SourceError as exc:
        return {"status": "source_unavailable", "message": str(exc), "rows": []}
    return {"status": "ok" if found and not cut else "source_unavailable",
            "rows": [[r["id"], r["name"], r["address"], r["city"], r["postal_code"], r["lat"], r["lng"], (r["last"] or "")[:7]] for r in found]}
