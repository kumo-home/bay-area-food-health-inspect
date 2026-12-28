"""Match visits to registered facilities. A shared address alone cannot establish a match."""

from __future__ import annotations

import re
import unicodedata
from difflib import SequenceMatcher

from bayarea_health import service

LIMIT = 50
# Shared generic terms alone do not identify a business.
GENERIC = set("""THE A AN AND OF AT BY IN ON DE LA EL RESTAURANT RISTORANTE RESTAURANTE CAFE COFFEE TEA BAR GRILL KITCHEN HOUSE
BAKERY PIZZA PIZZERIA BURGER BURGERS SUSHI RAMEN NOODLE NOODLES PHO BBQ BREAKFAST LUNCH DINNER BRUNCH FOOD FOODS CUISINE
EATERY BISTRO DELI MARKET SHOP STORE COMPANY CO INC LLC CORP HOT POT HOTPOT SEAFOOD CHICKEN DUMPLING DUMPLINGS GARDEN EXPRESS
CHINESE JAPANESE KOREAN THAI VIETNAMESE INDIAN MEXICAN ITALIAN AMERICAN ASIAN NEW ORIGINAL USA CALIFORNIA""".split())


def words(text: str) -> list[str]:
    text = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode().upper()
    return re.findall(r"[A-Z0-9]+", re.sub(r"['`]", "", text))


def distinctive(name: str, city: str = "") -> list[str]:
    drop = GENERIC | set(words(city))
    return [w for w in words(re.sub(r"#\s*\d+", " ", name)) if w not in drop and (len(w) > 1 or w.isdigit())]


def name_score(name: str, official: str, city: str = "") -> float:
    """Compare distinctive words on a 0–1 scale. Treat scores of at least 0.6 as matches."""
    mine, theirs = distinctive(name, city), distinctive(official, city)
    whole = words(name)
    # A registered name containing the entire supplied name can match even for generic words.
    if whole and set(whole) <= set(words(official)):
        return 1.0 if len(whole) == len(words(official)) else 0.9
    if not mine or not theirs:
        # Require near equality for wholly generic names such as The Kitchen.
        a, b = "".join(words(name)), "".join(words(official))
        return 1.0 if a and a == b else 0.0
    a, b = "".join(mine), "".join(theirs)
    if a == b:
        return 1.0
    short, long = sorted((a, b), key=len)
    if len(short) >= 4 and long.startswith(short):
        return 0.95
    # Allow minor spelling differences in long words.
    common = [w for w in mine if len(w) > 2 and any(
        w == t or (min(len(w), len(t)) >= 6 and SequenceMatcher(None, w, t).ratio() >= 0.85) for t in theirs)]
    if common:
        return max(0.6 if len(common) * 2 >= min(len(mine), len(theirs)) else 0.4, SequenceMatcher(None, a, b).ratio())
    ratio = SequenceMatcher(None, a, b).ratio()
    return ratio if ratio >= 0.8 else 0.0


def house_number(address: str) -> str:
    m = re.match(r"\s*(\d+)", address or "")
    return m.group(1) if m else ""


def unit(address: str) -> str:
    m = re.search(r"(?:#|\b(?:STE|SUITE|UNIT|SPC|SPACE)\b\.?)\s*#?\s*([A-Z]?-?\d*[A-Z]?)\b", (address or "").upper())
    if m:
        return m.group(1).replace("-", "")
    m = re.search(r"\b(?:RD|ROAD|ST|STREET|AVE?|AVENUE|BLVD|REAL|DR|DRIVE|WAY|EXPY|LN)\.?\s+([A-Z]\d*|\d+[A-Z]?)$",
                  (address or "").upper().strip())
    return m.group(1) if m else ""


def same_number(street: str, address: str) -> bool:
    """Google sometimes drops a leading digit (855 vs 2855). Accept matching endings."""
    mine, theirs = house_number(street), house_number(address)
    return bool(mine) and (mine == theirs or (len(mine) >= 3 and theirs.endswith(mine)))


def brief(c: dict) -> dict:
    return {"id": c.get("restaurant_id"), "name": c.get("name"), "address": c.get("address")}


def _recent_first(c: dict) -> str:
    return c.get("last_inspection_date") or ""


def _is_open(c: dict) -> bool:
    return "CLOSED" not in (c.get("permit_status") or "").upper()


def _names(c: dict) -> list[str]:
    return [c.get("name") or "", *(c.get("other_names") or [])]


def find(name: str, city: str, street: str, instances: dict | None = None, region: str = "bay_area",
         only: str | None = None) -> dict:
    """Return the status, county, restaurant ID, note and candidates. Preserve upstream error statuses.
    `only` names the county to ask instead of the city's own."""
    def score(c: dict) -> float:
        return max(name_score(name, n, city) for n in _names(c))

    here: list[dict] = []
    county = ""
    if house_number(street):
        out = service.search(None, city, street, only, limit=LIMIT, instances=instances, region=region)
        county = out.get("county") or ""
        if out["status"] not in ("ok", "ambiguous", "not_found"):
            return {**out, "county": county}
        found = out.get("candidates") or []
        exact = [c for c in found if house_number(c.get("address") or "") == house_number(street)]
        here = exact or [c for c in found if same_number(street, c.get("address") or "")]
        hits = [c for c in here if score(c) >= 0.6]
        if hits:
            best = max(hits, key=lambda c: (_is_open(c), unit(c.get("address") or "") == unit(street), score(c), _recent_first(c)))
            note = f"这个地址有 {len(hits)} 个名字相近的许可证，只列了一个" if len(hits) > 1 else ""
            return {"status": "ok", "county": county, "restaurant_id": best["restaurant_id"], "note": note}

    # Retry with distinctive name tokens when the address is missing or formatted differently.
    named: list[dict] = []
    # Drop the final S to match registrations such as HUCKLEBERRY'S.
    keys = [k[:-1] if len(k) > 4 and k.endswith("S") else k for k in distinctive(name, city)]
    for query in dict.fromkeys([" ".join(keys[:2]), keys[0]] if keys else [name]):
        out = service.search(query, city, None, only, limit=LIMIT, instances=instances, region=region)
        county = out.get("county") or county
        if out["status"] not in ("ok", "ambiguous", "not_found"):
            return {**out, "county": county}
        # Require stronger name agreement without a matching house number.
        named = [c for c in out.get("candidates") or []
                 if score(c) >= (0.6 if same_number(street, c.get("address") or "") else 0.9)]
        if named:
            break
    near = [c for c in named if same_number(street, c.get("address") or "")]
    if len(near) == 1 or (len(named) == 1 and not here):
        best = (near or named)[0]
        note = "" if near else f"门牌号没对上，县里登记的地址是 {best.get('address')}，请核对"
        return {"status": "ok", "county": county, "restaurant_id": best["restaurant_id"], "note": note}
    options = (near or [c for c in here if _is_open(c)] or here or named)[:12]
    options = sorted(options, key=lambda c: not (unit(street) and unit(c.get("address") or "") == unit(street)))
    if not options:
        return {"status": "not_found", "county": county}
    reason = "这个地址没有同名的登记，可能换过店名或用公司名登记" if options[0] in here else f"找到 {len(named)} 家同名门店，门牌号都没对上"
    return {"status": "ambiguous", "county": county, "note": reason, "candidates": [brief(c) for c in options]}
