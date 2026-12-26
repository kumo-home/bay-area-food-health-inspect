"""Fictional demo restaurants and inspections. Coordinates indicate only the general area."""

from __future__ import annotations

from datetime import date, timedelta

import estimate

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
VISITS = {"scc:DEMO1": 6, "scc:DEMO2": 4, "scc:DEMO4": 9, "scc:DEMO5": 2, "sf:DEMO1": 3, "smc:DEMO2": 5, "ala:DEMO1": 1}


# Match the synthetic violations in health() below.
TYPES = {R: ["pest", "temp"], Y: ["temp", "sanitize", "hands"]}


def _day(ago: int) -> str:
    return (date.today() - timedelta(days=ago)).isoformat()


def recent(county: str, days: int) -> dict:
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
    return {"status": "ok", "rows": [[s[0], s[1], _where(s), s[2], "", s[4], s[5], _day(s[6][0][0])[:7]] for s in SHOPS if s[3] == county]}


def find(body: dict) -> dict:
    text, county = str(body.get("text") or "").strip().lower(), body.get("county")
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
