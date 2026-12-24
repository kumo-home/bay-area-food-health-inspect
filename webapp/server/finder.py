"""按店名或地址查任意一家店，不只黄/红牌名单里的。

- find()：现查。每次只查一个县，直接问官方来源。
- directory()：一个县登记过的店名和地址，只用来在浏览器里边打边提示，不含检查结果。

县里的写法和人输入的常常不同（Haidilao / HAI DI LAO，North Wolfe Road / N WOLFE RD），所以都是先向官方
要宽一点的结果，再在这里比对。skill 和“我去过的”用的 adapter.search() 不受影响。
"""

from __future__ import annotations

import re
from typing import NamedTuple

import matching
from bayarea_health import service
from bayarea_health.adapters import alameda
from bayarea_health.common import CachedFetcher, Settings, SourceError, date_value, number

FRESH = 60  # 秒。“现查”最多用一分钟前的回答
LIMIT = 300  # 大商场一个门牌能有一百多家； 一个县最多回这么多家
ROWS = 5000
PORTAL_ROWS = 2000
DIRECTORY = ["santa_clara", "san_francisco", "marin", "alameda"]  # 能一次取到全部店名的县

# ---------- 地址 ----------

SUFFIX = {"STREET": "ST", "STR": "ST", "AVENUE": "AV", "AVE": "AV", "ROAD": "RD", "BOULEVARD": "BL", "BLVD": "BL", "BLV": "BL",
          "DRIVE": "DR", "LANE": "LN", "COURT": "CT", "PLACE": "PL", "PARKWAY": "PKWY", "PKY": "PKWY", "PY": "PKWY",
          "EXPRESSWAY": "EX", "EXPWY": "EX", "EXPY": "EX", "EXP": "EX", "HIGHWAY": "HWY", "HY": "HWY", "CIRCLE": "CIR", "CR": "CIR",
          "CI": "CIR", "SQUARE": "SQ", "TERRACE": "TER", "PLAZA": "PZ", "PLZ": "PZ", "WAY": "WY", "CENTER": "CTR", "ALLEY": "AL", "ALY": "AL"}
SUFFIXES = set(SUFFIX.values())
WAYS = {"NORTH": "N", "SOUTH": "S", "EAST": "E", "WEST": "W"}
ORDINALS = {w: f"{n}{'ST' if n == 1 else 'ND' if n == 2 else 'RD' if n == 3 else 'TH'}" for n, w in enumerate(
    "FIRST SECOND THIRD FOURTH FIFTH SIXTH SEVENTH EIGHTH NINTH TENTH ELEVENTH TWELFTH".split(), 1)}
# 同一条公路，县里写 STATE ROUTE 1，地图写 CA-1 或 Highway 1
ROUTE = re.compile(r"^(\s*\d+[A-Z]?\s+)(?:CA|SR|STATE (?:ROUTE|RTE|HIGHWAY|HWY)|HIGHWAY|HWY|ROUTE|RTE)[\s-]*(\d{1,3})\b")
UNIT = re.compile(r"(#|\b(STE|SUITE|UNIT|SPC|SPACE|BLDG|KIOSK|RM|FL)\b).*$")
CITY_COUNTY = {city: county for county, a in service.ADAPTERS.items() for city in a.cities}
CITY_NAMES = sorted(CITY_COUNTY, key=len, reverse=True)


class Street(NamedTuple):
    number: str
    way: str  # N / S / E / W，没写是空的
    core: str  # 街名本身
    suffix: str


def street(address: str) -> Street | None:
    """'10123 North Wolfe Road #2' -> ('10123', 'N', 'WOLFE', 'RD')。不是门牌号开头的为 None。"""
    text = UNIT.sub("", (address or "").upper().split(",")[0])
    text = re.sub(r"^(\s*\d+)\s*-\s*\d+\b", r"\1", text)  # 101-105 MAIN ST
    text = ROUTE.sub(r"\1HWY \2", text)
    m = re.match(r"\s*0*(\d+)[A-Z]?\s+(.*)", text)
    words = [ORDINALS.get(w, re.sub(r"^0+(?=\d)", "", w)) for w in re.findall(r"[A-Z0-9]+", re.sub(r"['’`]", "", m[2]))] if m else []
    words = [SUFFIX.get(w, WAYS.get(w, w)) for w in words]
    if not words:
        return None
    way = ""
    # “S B ST”的 B 是街名；“E ST”的 E 也是街名
    if len(words) > 1 and words[0] in WAYS.values() and words[1] not in SUFFIXES:
        way, words = words[0], words[1:]
    if len(words) > 1 and words[0] == "THE":
        words = words[1:]
    end = next((i for i, w in enumerate(words) if i and w in SUFFIXES), len(words))
    return Street(m[1], way, " ".join(words[:end]), words[end] if end < len(words) else "")


def same_street(typed: Street, official: Street) -> bool:
    """后缀和方向常常有一边没写，两边都写了又不同才算不同。"""
    if typed.number != official.number or (typed.way and official.way and typed.way != official.way):
        return False
    if typed.suffix and official.suffix and typed.suffix != official.suffix:
        return False
    mine, theirs = typed.core.replace(" ", ""), official.core.replace(" ", "")  # O'FARRELL / O FARRELL
    if mine == theirs:
        return True
    # 街名后面可能还有没写明的单元号（1929 BROADWAY A），也可能街名只打了一半
    return not typed.suffix and theirs.startswith(mine)


def split_city(text: str) -> tuple[str, str]:
    """去掉末尾的城市、州和邮编 -> (剩下的, 城市)。只剩门牌号或方向时，那个词是街名，不是城市。"""
    text = " ".join(text.split()).strip(" ,")
    text = re.sub(r"[\s,]+(?:USA|U\.S\.A\.)$", "", text, flags=re.I)
    text = re.sub(r"[\s,]+\d{5}(?:-\d{4})?$", "", text)
    text = re.sub(r"[\s,]+(?:CA|California)\.?$", "", text, flags=re.I)
    for city in CITY_NAMES:
        m = re.search(rf"[\s,]+{re.escape(city)}$", text, re.I)
        if m and re.search(r"[A-Z]{2}|\b[A-Z]\b.*\b(?:ST|AVE?)\b", re.sub(r"\b(?:THE|EL|[NSEW]|NORTH|SOUTH|EAST|WEST)\b", "", text[:m.start()].upper())):
            return text[:m.start()].strip(" ,"), city
    return text, ""


# ---------- 店名 ----------


def squash(text: str) -> str:
    return "".join(matching.words(text))


def name_pattern(text: str) -> str:
    """LIKE 用的写法。每个字母之间都可以有别的字，所以空格和标点不同也找得到；只含字母和数字，不会混进查询语句。
    很短的词这样写会带回太多，只在词之间放宽。"""
    tight = squash(text)
    return "%" + "%".join(tight if len(tight) > 4 else matching.words(text)) + "%"


# ---------- 各县的公开表 ----------

# SF 的许可证里混着烟草、按摩、洗衣、纹身、宠物和泳池
NOT_FOOD = re.compile(r"TOBACCO|MASSAGE|LAUNDR|TATTOO|KENNEL|\bPET\b|SWIMMING", re.I)


def _row(county: str, oid: object, name: object, address: object, city: object, code: object, lat: object, lng: object,
         last: str | None = None, **extra) -> dict:
    prefix = service.ADAPTERS[county].id_prefix
    lat, lng = number(lat), number(lng)
    clean = lambda v: " ".join(str(v or "").split())  # noqa: E731
    return {"id": f"{prefix}:{oid}", "name": clean(name), "address": clean(address), "city": clean(city),
            "postal_code": clean(code)[:5], "lat": round(lat, 5) if lat and lng else None,
            "lng": round(lng, 5) if lat and lng else None, "last": last, **extra}


# 县 -> (店名那一列, 地址那一列)
COLUMNS = {"santa_clara": ("upper(name)", "address"), "san_francisco": ("upper(dba)", "street_address_clean"),
           "marin": ("upper(business_name)", "formatted_address"), "alameda": ("UPPER(Facility_Name)", "Address")}


def rows(county: str, where: str, adapter, limit: int = ROWS) -> tuple[list[dict], bool]:
    """(每家一行, 是不是被截断)。同一编号改过名的，留最近一次检查时的名字。"""
    if county == "santa_clara":
        got = adapter._query("businesses", {"$select": "business_id,name,address,city,postal_code,latitude,longitude",
                                            "$where": where, "$order": "business_id", "$limit": limit}, [], [])
        out = [_row(county, r.get("business_id"), r.get("name"), r.get("address"), r.get("city"), r.get("postal_code"),
                    r.get("latitude"), r.get("longitude")) for r in got]
        return [r for r in out if r["name"]], len(got) >= limit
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


# 说明是哪种店的词，很多店名里都有。matching.GENERIC 之外再加这些，只用来挑拿哪个词去查
KINDS = set("""IZAKAYA TRATTORIA OSTERIA TAVERNA TAVERN BRASSERIE CANTINA TAQUERIA HANDROLL ROLL ROLLS STEAKHOUSE STEAK LOUNGE
ROOFTOP PUB BREWERY TASTING PIZZERIA BAKERY ROASTERS CREAMERY DESSERT DESSERTS CURRY TACOS HANDCRAFTED AUTHENTIC PUBLIC""".split())


def live_adapter(county: str, instances: dict | None = None):
    if instances and county in instances:
        return instances[county]
    settings = Settings()
    # Contra Costa 的网站不欢迎程序，同一家一小时内不重复问
    settings.cache_ttl = 3600 if county == "contra_costa" else FRESH
    settings.max_stale = 0  # 连不上就说连不上，不拿旧的查询结果充数
    return service.ADAPTERS[county](CachedFetcher(settings))


def _portal(county: str, adapter, name: str, typed: Street | None) -> tuple[list[dict], bool]:
    """San Mateo 和 Contra Costa 没有公开表，用官方网站自己的查询。"""
    address = None
    if typed:
        # 门牌太短时 Contra Costa 会带回大半个县，改按街名要
        short = county == "contra_costa" and len(typed.number) < 3 and re.search(r"[A-Z0-9]{3}", typed.core)
        address = max(typed.core.split(), key=len) if short else typed.number
    out = adapter.search(name or None, None, address, PORTAL_ROWS)
    if out["status"] == "source_unavailable":
        raise SourceError(out.get("message") or "")
    return [_row(county, c["official_id"], c["name"], c["address"], c["city"], c.get("postal_code"), None, None,
                 closed="CLOSED" in (c.get("permit_status") or "").upper())
            for c in out.get("candidates") or []], bool(out.get("has_more"))


def find(text: str, county: str, name: str = "", instances: dict | None = None) -> dict:
    """{status, items, more, near}。near：没有同名的，这些只是名字相近。

    name：地址是从提示里选的那家店的，回答里会标出名字对得上的（same）。"""
    body, city = split_city(text)
    typed = street(body)
    label, label_city = split_city(text)
    if city and CITY_COUNTY[city] != county and typed:
        return {"status": "ok", "items": [], "more": False, "near": False}
    if not typed and len(squash(text)) < 2:
        return {"status": "need_english", "items": [], "more": False, "near": False}
    adapter = live_adapter(county, instances)

    def is_here(r: dict) -> bool:
        return bool(typed and (s := street(r["address"])) and same_street(typed, s))

    whole, part = squash(text), squash(label) if label_city and CITY_COUNTY[label_city] == county else ""

    def is_named(r: dict) -> bool:
        official = squash(r["name"])
        return whole in official or bool(part and part in official and squash(label_city) in squash(r["city"]))

    try:
        # “7 Leaves”“99 Ranch”像门牌，其实是店名，所以数字开头的两种都查；写了街道后缀的一定是地址
        both = typed and not typed.suffix and not name
        if county in COLUMNS:
            by_name, by_address = COLUMNS[county]
            wanted = [f"{by_address} like '{typed.number} %'"] if typed else []
            if typed and county == "marin":
                wanted.append(f"{by_address} like '\"{typed.number} %'")  # 有些行外面多一层引号
            if both or not typed:
                wanted.append(f"{by_name} like '{name_pattern(label if part else text)}'")
            found, cut = rows(county, " OR ".join(wanted), adapter)
        else:
            found, cut = _portal(county, adapter, "" if typed else (label if part else text), typed)
            if both and not any(map(is_here, found)):
                found, cut = _portal(county, adapter, text, None)
        items = [r for r in found if is_here(r) or ((both or not typed) and is_named(r))]
        if typed and city:
            # 500 El Camino Real 每个城市都有。登记的城市偶尔和招牌上的不同，所以一家都没有时照旧全列
            items = [r for r in items if squash(r["city"]) == squash(city)] or items
        near = False
        if not items and not typed and not (label_city and not part):  # 写了城市，就不到别的县找相近的
            # 名字多写或少写了几个词：用最有辨识度的一个词再要一次
            # 店名里带的城市不算（Walnut Creek Yacht Club 不能对上所有带 Walnut Creek 的店）
            padded = f" {' '.join(matching.words(label))} "
            place = label_city or next((c for c in CITY_NAMES if f" {c} " in padded), "")
            # Izakaya Rintaro 登记成 RINTARO：IZAKAYA 只说明种类，拿它去问会带回一堆别的居酒屋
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
    # 已关闭的许可证放最后；有日期的县，最近检查过的在前
    items.sort(key=lambda r: r["name"].upper())
    items.sort(key=lambda r: r["last"] or "", reverse=True)
    items.sort(key=lambda r: bool(r.get("closed")))
    return {"status": "ok", "items": items[:LIMIT], "more": cut or len(items) > LIMIT, "near": near}


def directory(county: str, instances: dict | None = None) -> dict:
    """[编号, 店名, 地址, 城市, 邮编, 纬度, 经度, 最近检查的年月]。只当作提示用，点开后一律现查。"""
    try:
        found, cut = rows(county, "1=1", (instances or {}).get(county) or service.make(county), 50_000)
    except SourceError as exc:
        return {"status": "source_unavailable", "message": str(exc), "rows": []}
    return {"status": "ok" if found and not cut else "source_unavailable",
            "rows": [[r["id"], r["name"], r["address"], r["city"], r["postal_code"], r["lat"], r["lng"], (r["last"] or "")[:7]] for r in found]}
