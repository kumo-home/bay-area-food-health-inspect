#!/usr/bin/env python3
"""生成 src/data/places.json：地图数据里的店名和地址，只用来在搜索栏里边打边提示。

县里登记的名字常常不是招牌上的名字（小劉清粥 Milpitas 店登记的是 MEI GARDEN），也没有中文名。这里用 Overture Maps
的地点数据（公开下载，不用 key）补上招牌名和中文名，点了提示再按地址去县里现查。检查记录仍然只来自县官方网站。

- San Mateo 和 Contra Costa 没有能一次取到全部店名的公开表，所以全部收。
- 其余四个县只收县里那个地址没有同名登记的店，和带中日韩文字的店名。
- aliases：北美同名店里学来的“中文名 -> 英文名”（快可立 -> QUICKLY），只留湾区用得上的。

  pip install pyarrow opencc-python-reimplemented pypinyin
  python3 webapp/tools/build_places.py 2026-12-16.0     # 版本号见 https://docs.overturemaps.org/release/latest/
"""

import json
import os
import re
import sys
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import opencc
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pypinyin

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "skills/restaurant-health-inspection/scripts"), str(ROOT / "webapp/server")]
import finder  # noqa: E402
import matching  # noqa: E402

WEST, SOUTH, EAST, NORTH = -123.1, 36.85, -121.2, 38.35
# 2026-12-24 在 San Mateo 各抽 14 家核对，县里同一地址有同名登记的：0.95 以上 11 家，0.8–0.95 7 家，0.6–0.8 2 家
MIN_CONFIDENCE = 0.8
NOWHERE = 0.9  # 县里那个地址什么登记都没有的，要更可靠才收
CJK = r"\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af"
HAS_CJK = re.compile(f"[{CJK}]")
HAN = re.compile(r"[\u3400-\u9fff]+")
COMPANY = re.compile(r"\b(INC|LLC|CORP|CORPORATION|LTD|LP|PBC)\b\.?", re.I)
# 和 src/lib/types.ts 的 Shop.sign 一致
NO_LIST, SAME_NAME, OTHER_NAME, NO_RECORD, UNSURE = 0, 1, 2, 3, 4
UNSURE_CONFIDENCE = 0.75  # 新店常常只有这么高，也没有营业状态
GENERIC = {"RESTAURANT", "CAFE", "KITCHEN", "HOUSE", "CHINESE", "CUISINE", "FOOD", "BAR", "GRILL", "NOODLE", "NOODLES", "TEA", "BBQ",
           "BAKERY", "THE", "AND", "OF", "USA", "INC", "LLC", "HOT", "POT", "HOTPOT", "SEAFOOD", "ASIAN", "MARKET", "SUPERMARKET", "SUSHI",
           "RAMEN", "DIM", "SUM", "DUMPLING", "DUMPLINGS", "CHINA", "TAIWAN", "TAIWANESE", "JAPANESE", "KOREAN", "PORRIDGE", "RICE", "COFFEE",
           "HUOGUO", "BUBBLE", "BEEF", "SOUP", "SHOP", "EXPRESS", "GARDEN", "FAST", "BUFFET", "DELI", "DESSERT", "BOBA", "CORP", "CO", "SHANGHAI", "SICHUAN"}


def s3():
    proxy = os.environ.get("HTTPS_PROXY")
    return fs.S3FileSystem(anonymous=True, region="us-west-2", **({"proxy_options": proxy} if proxy else {}))


def is_food(r: dict) -> bool:
    kind = (r["taxonomy"] or {}).get("hierarchy") or []
    return kind[:1] == ["food_and_drink"] or kind[:2] == ["shopping", "food_and_beverage_store"]


def primary(r: dict) -> str:
    return " ".join(((r["names"] or {}).get("primary") or "").split())


def latin(name: str) -> list[str]:
    """店名里英文的部分，去掉末尾的城市"""
    words = matching.words(re.sub(f"[{CJK}]+", " ", name))
    text = " ".join(words)
    for city in finder.CITY_NAMES:
        if text.endswith(" " + city):
            return text[: -len(city)].split()
    return words


def main(release: str) -> None:
    data = ds.dataset(f"overturemaps-us-west-2/release/{release}/theme=places/type=place/", filesystem=s3(), format="parquet")
    x, y = pc.field("bbox", "xmin"), pc.field("bbox", "ymin")
    with ThreadPoolExecutor(8) as pool:
        lists = dict(zip(finder.DIRECTORY, pool.map(finder.directory, finder.DIRECTORY)))
    down = [c for c, d in lists.items() if d["status"] != "ok"]
    if down:
        sys.exit(f"没有取到 {down} 的名单，请稍后再试")
    local = data.to_table(columns=["names", "addresses", "bbox", "taxonomy", "confidence", "operating_status", "phones"],
                          filter=(x > WEST) & (x < EAST) & (y > SOUTH) & (y < NORTH)).to_pylist()
    abroad = data.to_table(columns=["names", "taxonomy"], filter=(x > -170) & (x < -52) & (y > 18.5) & (y < 60)
                           & pc.match_substring_regex(pc.field("names", "primary"), r"\p{Han}")).to_pylist()

    listed = defaultdict(list)
    for county, d in lists.items():
        for _, name, address, *_ in d["rows"]:
            if s := finder.street(address):
                listed[county, s.number].append((s, name))

    # 同一门牌、同一电话的几条是同一家店的几个名字（The Porridge 小劉清粥 / Taiwan Porridge）
    places = defaultdict(list)
    for i, r in enumerate(local):
        address = (r["addresses"] or [{}])[0]
        r["street"], r["city"] = " ".join((address.get("freeform") or "").split()), (address.get("locality") or "").strip()
        r["zip"], r["name"], r["county"] = (address.get("postcode") or "")[:5], primary(r), finder.CITY_COUNTY.get(r["city"].upper())
        if r["county"] and r["name"] and r["street"][:1].isdigit() and is_food(r) and r["operating_status"] != "permanently_closed":
            s = finder.street(r["street"])
            phone = (r["phones"] or [""])[0]
            places[(r["county"], s.number, s.core, phone) if s and phone else i].append(r)

    out: dict[str, list] = {c: [] for c in ("san_mateo", "contra_costa", *finder.DIRECTORY)}
    pairs: Counter = Counter()  # (中文名, 英文名)
    simple = opencc.OpenCC("t2s").convert
    han = lambda name: simple("".join(HAN.findall(name)))  # noqa: E731
    seen = set()
    for group in places.values():
        group.sort(key=lambda r: -(r["confidence"] or 0))
        chinese = {han(r["name"]) for r in group if len(han(r["name"])) > 1}
        for word in chinese:
            pairs.update((word, " ".join(w)) for r in group if (w := latin(r["name"])))
        good = [r for r in group if r["operating_status"] == "open" and (r["confidence"] or 0) >= MIN_CONFIDENCE]
        cjk = next((r for r in group if HAS_CJK.search(r["name"])), None)
        best = next((r for r in good if HAS_CJK.search(r["name"])), None) or cjk or (good[0] if good else None)
        maybe = next((r for r in group if r["operating_status"] is None and (r["confidence"] or 0) >= UNSURE_CONFIDENCE), None)
        unsure = not best
        best = best or maybe
        if not best or (not good and best["county"] not in lists):
            continue
        county, flag = best["county"], NO_LIST
        if county in lists:
            s = finder.street(best["street"])
            here = [name for t, name in listed[county, s.number] if finder.same_street(s, t)] if s else []
            if any(matching.name_score(r["name"], name, r["city"]) >= 0.6 for r in group for name in here):
                if not cjk:
                    continue  # 县里的名单已经有了
                flag = SAME_NAME
            else:
                flag = (UNSURE if unsure else OTHER_NAME) if here else NO_RECORD
                if not cjk and COMPANY.search(best["name"]):
                    continue  # 公司注册地址，不是招牌
                if flag == NO_RECORD and not (good and good[0]["confidence"] >= NOWHERE):
                    continue
        key = (best["name"].upper(), best["street"].upper(), best["city"].upper())
        if key in seen:
            continue
        seen.add(key)
        also = sorted({r["name"] for r in group if finder.squash(r["name"]) not in finder.squash(best["name"])})
        row = [best["name"], best["street"], best["city"], best["zip"], round(best["bbox"]["ymin"], 5), round(best["bbox"]["xmin"], 5)]
        out[county].append(row + ([flag, *also] if flag or also else []))

    # 中文名 -> 英文名：北美带中文的店名里两种都写了的。只留湾区有店对得上的
    for r in abroad:
        name = primary(r)
        if is_food(r) and len(han(name)) > 1 and (words := latin(name)):
            pairs[han(name), " ".join(words)] += 1
            short = words[:]
            while short and short[-1] in GENERIC:
                short.pop()  # HAIDILAO HOT POT -> HAIDILAO
            if len(short) < len(words) and len("".join(short)) >= 5 and not set(short) <= GENERIC:
                pairs[han(name), " ".join(short)] += 1
    brands = {finder.squash(re.sub(r"#.*$|[\s-]+\d+$", "", row[1])) for d in lists.values() for row in d["rows"]}
    brands |= {finder.squash(row[0]) for rows in out.values() for row in rows}
    aliases = defaultdict(set)
    most = Counter()
    for (word, _), n in pairs.items():
        most[word] = max(most[word], n)
    for (word, name), n in pairs.items():
        if n * 5 < most[word]:
            continue  # 几乎都写 QUICKLY 时，只见过一次的多半是换过的店
        tight = name.replace(" ", "")
        if set(name.split()) <= GENERIC and len(name.split()) < 2 or len(tight) < 4 or len(word) > 12:
            continue
        # 和 src/lib/directory.ts 的 isBrand() 一致
        if any(b == tight or (len(tight) >= 8 and b.startswith(tight)) for b in brands):
            aliases[word].add(tight)

    used = set("".join(aliases) + "".join(simple(n) for rows in out.values() for row in rows for n in (row[0], *map(str, row[7:]))))
    table = Path(opencc.__file__).parent / "dictionary/TSCharacters.txt"
    trad = "".join(sorted(t + s.split()[0] for t, s in (line.split("\t") for line in table.read_text(encoding="utf-8").splitlines() if "\t" in line)
                          if len(t) == 1 and t != s.split()[0] and len(s.split()[0]) == 1 and s.split()[0] in used))
    sounds = defaultdict(str)
    for high in range(0xB0, 0xF8):  # GB2312 的 6763 个常用字
        for low in range(0xA1, 0xFF):
            try:
                char = bytes([high, low]).decode("gb2312")
            except UnicodeDecodeError:
                continue
            sounds[pypinyin.lazy_pinyin(char, v_to_u=False)[0].upper().replace("Ü", "V")] += char
    for rows in out.values():
        rows.sort(key=lambda row: [str(v) for v in row])
    path = ROOT / "webapp/src/data/places.json"
    path.write_text(json.dumps({"release": release, "trad": trad, "pinyin": sounds, "aliases": sorted([w, *sorted(n)] for w, n in aliases.items()), **out},
                               ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print({c: Counter(row[6] if len(row) > 6 else 0 for row in rows) for c, rows in out.items()}, len(aliases), len(trad) // 2, f"{path.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main(sys.argv[1])
