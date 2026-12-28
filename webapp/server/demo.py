"""Fictional demo restaurants and inspections. Coordinates indicate only the general area."""

from __future__ import annotations

from datetime import date, timedelta

import estimate
import events
import ratings

NOTE = "虚构数据，仅供演示。"
R, Y, G = "closure", "conditional_pass", "pass"
# id, name, city, county, lat, lng, [(days ago, result, score, type), ...]
SHOPS = [
    ("scc:DEMO1", "示例面馆", "San Jose", "santa_clara", 37.3120, -121.9760, [(3, R, 58, "Routine"), (190, Y, 71, "Routine"), (380, G, 88, "Routine")]),
    ("scc:DEMO2", "示例火锅", "Cupertino", "santa_clara", 37.3235, -122.0110, [(6, G, None, "Follow-up"), (9, Y, 74, "Routine"), (240, G, 90, "Routine")]),
    ("scc:DEMO3", "示例茶餐厅", "Milpitas", "santa_clara", 37.4300, -121.9010, [(12, Y, 69, "Routine"), (200, Y, 72, "Routine")]),
    ("scc:DEMO4", "示例寿司", "Mountain View", "santa_clara", 37.3930, -122.0800, [(40, G, 96, "Routine"), (300, G, 100, "Routine")]),
    ("scc:DEMO5", "示例塔可", "Sunnyvale", "santa_clara", 37.3700, -122.0370, [(75, G, 82, "Routine"), (260, G, 91, "Routine")]),
    ("sf:DEMO1", "示例点心", "San Francisco", "san_francisco", 37.7800, -122.4760, [(5, Y, None, "Routine"), (210, G, None, "Routine")]),
    ("sf:DEMO2", "示例咖啡", "San Francisco", "san_francisco", 37.7600, -122.4200, [(17, R, None, "Complaint")]),
    ("smc:DEMO1", "示例粥铺", "Millbrae", "san_mateo", 37.6000, -122.3900, [(8, Y, None, "Routine")]),
    ("smc:DEMO2", "示例拉面", "San Mateo", "san_mateo", 37.5650, -122.3230, [(120, G, None, "Routine")]),
    ("marin:DEMO1", "示例披萨", "San Rafael", "marin", 37.9730, -122.5250, [(22, Y, None, "Routine"), (150, G, None, "Routine")]),
    ("ala:DEMO1", "示例烧烤", "Fremont", "alameda", 37.5480, -121.9880, [(175, Y, None, None)]),
]
# King County posts a rating at the door, and its numbers are penalty points: 0 is best.
F = "unsatisfactory"
ROUTINE, RETURN = "Routine Inspection/Field Review", "Return Inspection"
RATED = [
    # id, name, city, lat, lng, rating, [(days ago, result, points, type), ...], kind of place, where that comes from,
    # position in PLACES and name there
    ("king:DEMO1", "示例咖啡", "Seattle", 47.6097, -122.3331, "Excellent", [(12, G, 0, ROUTINE), (200, G, 5, ROUTINE)], "eat", "county"),
    ("king:DEMO2", "示例汉堡", "Seattle", 47.6097, -122.3331, "Good", [(20, F, 25, ROUTINE), (230, G, 0, ROUTINE)], "canteen", "name"),
    ("king:DEMO3", "示例河粉", "Seattle", 47.5979, -122.3250, "Okay", [(9, G, 0, RETURN), (23, F, 60, ROUTINE), (210, F, 40, ROUTINE)], "eat", "county"),
    ("king:DEMO4", "示例自助餐", "Bellevue", 47.6150, -122.1930, "Needs To Improve", [(5, R, 120, ROUTINE), (150, F, 75, ROUTINE)], "corner", "snap"),
    ("king:DEMO5", "示例超市", "Redmond", 47.6740, -122.1210, "Not Rated", [(130, F, 10, ROUTINE)], "market", "county", 0, "@grocery"),
    ("king:DEMO7", "示例超市 - DELI", "Redmond", 47.6740, -122.1210, "Good", [(15, F, 25, ROUTINE), (210, G, 5, ROUTINE)], "market", "county", 0, "@deli"),
    ("king:DEMO8", "示例超市 - BAKERY", "Redmond", 47.6740, -122.1210, "Excellent", [(15, G, 0, ROUTINE)], "market", "county", 0, "@bakery"),
    ("king:DEMO6", "示例面馆", "Renton", 47.4829, -122.2171, "Good", [(4, F, 0, ROUTINE), (190, G, 5, ROUTINE)], "eat", "county"),
]
PLACES = [["示例超市", "market"]]
VISITS = {"scc:DEMO1": 6, "scc:DEMO2": 4, "scc:DEMO4": 9, "scc:DEMO5": 2, "sf:DEMO1": 3, "smc:DEMO2": 5, "ala:DEMO1": 1}


# Match the synthetic violations in health() below.
TYPES = {R: ["pest", "temp"], Y: ["temp", "sanitize", "hands"]}


def _day(ago: int) -> str:
    return (date.today() - timedelta(days=ago)).isoformat()


def _finding(result: str, code: str, title: str, critical: bool, points: int) -> dict:
    return {"code": code, "form_item": None, "description": title, "critical": critical, "points": points, "comment": None}


FINDINGS = {
    R: [("0400", "Hands washed as required", True, 25), ("2110", "Proper cold holding temperatures", True, 10),
        ("3200", "Insects, rodents, animals not present; entrance controlled", False, 5)],
    F: [("2110", "Proper cold holding temperatures", True, 10), ("4200", "Food contact surfaces maintained, cleaned, sanitized", False, 5), ("3400", "Wiping cloths properly used, stored; sanitizer concentration", False, 5)],
    G: [],
}


def _rated_inspections(shop: tuple) -> list[dict]:
    out = [{"inspection_id": f"{shop[0]}-{n}", "date": _day(ago), "type": kind, "result": result, "score": None, "penalty_points": points,
            "estimate": None, "comment": None, "violations": [_finding(result, *v) for v in FINDINGS[result] if points], "report_url": None}
           for n, (ago, result, points, kind) in enumerate(shop[6])]
    events.mark("king", out)
    return out


def rated(county: str) -> dict:
    rows = []
    for shop in RATED:
        seen = _rated_inspections(shop)
        routine = next(i for i in seen if i["type"] == ROUTINE and not ratings.unstated(i["result"], i["penalty_points"]))
        found = [i for i in seen if "types" in i]
        passed = max((i["date"] for i in seen if found and events.is_clean(i) and i["date"] > found[0]["date"]), default=None)
        rows.append([shop[0].split(":")[1], shop[1], f"{RATED.index(shop) + 1} Demo St", shop[2], "", shop[3], shop[4], shop[5],
                     routine["penalty_points"], routine["date"], seen[0]["date"], seen[0]["result"],
                     [[i["date"], i["result"], i["penalty_points"], i["types"]] for i in found], passed, *shop[7:9], *(shop[9:] or (-1, ""))])
    return {"county": county, "status": "ok", "message": None, "truncated": False, "since": _day(365), "until": _day(0),
            "latest_inspection_date": max(r[10] for r in rows), "later_checked": True, "types_checked": True, "saved_at": None,
            "stale": False, "refresh_failed": False, "items": [], "places": PLACES, "shops": rows}


def recent(county: str, days: int) -> dict:
    if county == "king":
        return rated(county)
    items = []
    for rid, name, city, c, lat, lng, hist in SHOPS:
        bad = [h for h in hist if h[1] in (R, Y) and h[0] < days]
        if c != county or not bad:
            continue
        items.append({"id": rid, "county": c, "name": name, "address": "（虚构地址）", "city": city,
                      "date": _day(bad[0][0]), "result": bad[0][1], "worst": R if any(h[1] == R for h in bad) else Y,
                      "score": bad[0][2], "count": len(bad),
                      "events": [{"date": _day(h[0]), "result": h[1], "score": h[2], "types": TYPES[h[1]]} for h in bad], "link": "", "lat": lat, "lng": lng,
                      "approx": c == "san_mateo",
                      "passed_on": _day(hist[0][0]) if hist[0][1] == G else None})
    items.sort(key=lambda i: i["date"], reverse=True)
    return {"county": county, "status": "ok", "message": None, "truncated": False, "since": _day(days - 1),
            "until": _day(0), "latest_inspection_date": _day(175) if county == "alameda" else None, "later_checked": True, "types_checked": True, "saved_at": None,
            "stale": False, "refresh_failed": False, "items": items}


def health(rid: str) -> dict:
    if place := next((s for s in RATED if s[0] == rid), None):
        seen = _rated_inspections(place)
        return {"status": "ok", "message": None, "inspections": seen, "source_links": [],
                "events": [{k: i[k] for k in ("date", "result", "types")} for i in seen if "types" in i],
                "restaurant": {"name": place[1], "address": f"{RATED.index(place) + 1} Demo St", "city": place[2], "county": "king",
                               "rating": place[5], "latitude": place[3], "longitude": place[4]}}
    shop = next((s for s in SHOPS if s[0] == rid), None)
    if shop is None:
        return {"status": "not_found", "message": NOTE, "restaurant": None, "inspections": [], "source_links": []}
    inspections = []
    for n, (ago, result, score, kind) in enumerate(shop[6]):
        flag = True if shop[3] in ("santa_clara", "marin") else None
        violations = {
            R: [{"code": "DEMO", "form_item": {"item": 7}, "description": "冷藏温度不达标", "critical": flag, "comment": "示例：冷藏柜 52°F，要求 41°F 以下。"},
                {"code": "DEMO", "form_item": {"item": 23}, "description": "发现虫害迹象", "critical": flag, "comment": None}],
            Y: [{"code": "DEMO", "form_item": {"item": 5}, "description": "员工洗手不规范", "critical": flag, "comment": "示例：已当场纠正。"},
                {"code": "DEMO", "form_item": {"item": 7}, "description": "冷藏温度不达标", "critical": flag, "comment": None},
                {"code": "DEMO", "form_item": {"item": 14}, "description": "砧板没有消毒", "critical": None, "comment": None},
                {"code": "DEMO", "form_item": {"item": 45}, "description": "地面不干净", "critical": None, "comment": None}],
            G: [{"code": "DEMO", "form_item": {"item": 6}, "description": "洗手池缺纸巾", "critical": None, "comment": None},
                {"code": "DEMO", "form_item": {"item": 35}, "description": "设备密封条老化", "critical": None, "comment": None}],
        }[result]
        inspections.append({"inspection_id": f"{rid}-{n}", "date": _day(ago), "type": kind, "result": result,
                            "score": score, "comment": NOTE, "violations": violations, "report_url": None,
                            "major_violation_found": result != G, **({"types": TYPES[result]} if result != G else {})})
    estimate.annotate(shop[3], inspections)
    return {"status": "ok", "message": None, "restaurant": {"name": shop[1], "address": "（虚构地址）", "city": shop[2], "county": shop[3],
                                                                  "latitude": shop[4], "longitude": shop[5]},
            "inspections": inspections, "source_links": []}


def _where(shop: tuple) -> str:
    return f"{SHOPS.index(shop) + 1} Demo St"


def directory(county: str) -> dict:
    if county == "king":
        return {"status": "ok", "rows": [[s[0], s[1], f"{n} Demo St", s[2], "", s[3], s[4], _day(s[6][0][0])] for n, s in enumerate(RATED, 1)]}
    return {"status": "ok", "rows": [[s[0], s[1], _where(s), s[2], "", s[4], s[5], _day(s[6][0][0])[:7]] for s in SHOPS if s[3] == county]}


def find(body: dict) -> dict:
    text, county = str(body.get("text") or "").strip().lower(), body.get("county")
    if county == "king":
        rows = [dict(zip(("id", "name", "address", "city", "postal_code", "lat", "lng", "last"), r)) for r in directory(county)["rows"]]
        items = [{**r, "county": county} for r in rows if text in r["name"].lower() or r["address"].lower() in text]
        return {"county": county, "status": "ok", "items": items, "more": False, "near": False}
    items = [{"id": s[0], "county": county, "name": s[1], "address": _where(s), "city": s[2], "postal_code": "", "lat": s[4], "lng": s[5],
              "last": _day(s[6][0][0])} for s in SHOPS if s[3] == county and (text in s[1].lower() or _where(s).lower() in text)]
    return {"county": county, "status": "ok", "items": items, "more": False, "near": False}


def visited() -> dict:
    places = [{"key": s[0], "name": s[1], "street": s[0], "city": s[2], "address": f"（虚构地址），{s[2]}",
               "lat": s[4], "lng": s[5], "visits": VISITS[s[0]], "last_visit": _day(20)}
              for s in SHOPS if s[0] in VISITS]
    places.append({"key": "cc", "name": "示例小馆", "street": "cc", "city": "Walnut Creek",
                   "address": "（虚构地址），Walnut Creek", "lat": 37.9000, "lng": -122.0610, "visits": 2,
                   "last_visit": _day(50)})
    return {"unresolved": 0,
            "places": sorted(places, key=lambda p: -p["visits"])}


def lookup(row: dict) -> dict:
    shop = next((s for s in SHOPS if s[0] == row.get("street")), None)
    if shop is None and row.get("one") is True:
        return {"status": "not_found", "county": "contra_costa", "note": ""}
    if shop is None:
        return {"status": "skipped", "county": "contra_costa", "note": "Contra Costa 不批量查询，请打开官方查询页",
                "link": "https://hsdmobile.cchealth.org/ffinspectionsearch/InspectionSearch.aspx?AgencyID=2"}
    hist = shop[6]
    scored = next((h for h in hist if h[2] is not None), None)
    bad = [h for h in hist if h[1] in (R, Y)]
    guessed = next((i for i in health(shop[0])["inspections"] if (i.get("estimate") or {}).get("score") is not None), None)
    return {"status": "ok", "county": shop[3], "note": "", "link": "", "id": shop[0], "official_name": shop[1],
            "official_address": "（虚构地址）", "date": _day(hist[0][0]), "result": hist[0][1],
            "score": scored[2] if scored else None, "score_date": _day(scored[0]) if scored else None,
            "estimate": guessed["estimate"] if guessed else None, "estimate_date": guessed["date"] if guessed else None,
            "checked": len(hist), "problems": len(bad),
            "events": [{"date": _day(h[0]), "result": h[1], "score": h[2], "types": TYPES[h[1]]} for h in bad], "last_problem_date": _day(bad[0][0]) if bad else None}
