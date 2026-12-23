"""去过的店 -> 县里登记的门店。

Google 上的店名和县里登记的名字经常不一样（Seapot Hot Pot & Bar 登记成 SEAPOT，Starbucks Coffee Company
登记成 STARBUCKS COFFEE #20170），所以先按门牌和街道找，再比店名；地址找不到才按店名找。
同一地址只有别的名字时不替用户认定，把登记的门店列出来让用户自己选。"""

from __future__ import annotations

import re
import unicodedata
from difflib import SequenceMatcher

from bayarea_health import service

LIMIT = 50
# 只剩这些词相同不能算同一家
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
    """0–1。只比有辨识度的词；0.6 以上当作同一个名字。"""
    mine, theirs = distinctive(name, city), distinctive(official, city)
    whole = words(name)
    # 县里的名字包含整个店名，全是通用词也算
    if whole and set(whole) <= set(words(official)):
        return 1.0 if len(whole) == len(words(official)) else 0.9
    if not mine or not theirs:
        # 店名全是通用词（“The Kitchen”）时要求整体几乎一样
        a, b = "".join(words(name)), "".join(words(official))
        return 1.0 if a and a == b else 0.0
    a, b = "".join(mine), "".join(theirs)
    if a == b:
        return 1.0
    short, long = sorted((a, b), key=len)
    if len(short) >= 4 and long.startswith(short):
        return 0.95
    # 长词允许拼写差一两个字母（THALAPPAKATTI / THALAPAKATTI）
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
    """Google 有时少写开头一位（855 / 2855），所以也接受结尾相同。"""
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


def find(name: str, city: str, street: str, instances: dict | None = None) -> dict:
    """{status, county, restaurant_id, note, candidates}。status: ok / ambiguous / not_found / 其他沿用查询层的状态。"""
    def score(c: dict) -> float:
        return max(name_score(name, n, city) for n in _names(c))

    here: list[dict] = []
    county = ""
    if house_number(street):
        out = service.search(None, city, street, limit=LIMIT, instances=instances)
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

    # 地址写法对不上，或者没有地址：用最有辨识度的词按店名找
    named: list[dict] = []
    # 县里写成 HUCKLEBERRY'S，去掉词尾的 S 才搜得到
    keys = [k[:-1] if len(k) > 4 and k.endswith("S") else k for k in distinctive(name, city)]
    for query in dict.fromkeys([" ".join(keys[:2]), keys[0]] if keys else [name]):
        out = service.search(query, city, None, limit=LIMIT, instances=instances)
        county = out.get("county") or county
        if out["status"] not in ("ok", "ambiguous", "not_found"):
            return {**out, "county": county}
        # 地址不能帮忙确认时，名字要更像才算；门牌一样的可以宽一点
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
