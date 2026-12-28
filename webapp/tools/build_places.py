#!/usr/bin/env python3
"""Generate src/data/places.json (Bay Area) or seattle-places.json: restaurant names and addresses for search autocomplete in the map.

Names on file often don’t match signs (e.g., 'Xiao Liu Qing Zhu' listed as 'MEI GARDEN') and lack Chinese names. Use Overture Maps' public location data (no API key needed) to add sign names and Chinese names. Verify via county records after clicking. Inspection records remain from county official site.

- San Mateo and Contra Costa lack full public lists; include all.
- Other counties: only include restaurants with no matching name in records, and those with Chinese, Japanese, or Korean characters.
- aliases: learned "Chinese → English" mappings (e.g., 'Kuai Keli' → 'QUICKLY'), only for Bay Area.

pip install pyarrow opencc-python-reimplemented pypinyin
python3 webapp/tools/build_places.py 2026-12-16.0 [seattle]     # version at https://docs.overturemaps.org/release/latest/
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
sys.path[:0] = [str(ROOT / "skills/restaurant-health-inspection/scripts"), str(ROOT / "webapp/server"), str(ROOT / "tools/timeline-restaurants")]
import finder  # noqa: E402
import matching  # noqa: E402
import regions  # noqa: E402

REGION = regions.REGIONS[sys.argv[2] if len(sys.argv) > 2 else "bay_area"]
WEST, SOUTH, EAST, NORTH = (-123.1, 36.85, -121.2, 38.35) if REGION is regions.BAY else REGION.suggest_area
FILE = "places.json" if REGION is regions.BAY else f"{REGION.id}-places.json"
# 2026-12-24 Sampled 14 restaurants in San Mateo. For same address with identical names: 11 had scores
# above 0.95, 7 had scores 0.8–0.95, 2 had scores 0.6–0.8.
MIN_CONFIDENCE = 0.8
NOWHERE = 0.9  # No registration at the address in the county is acceptable until we have more reliable data.
CJK = r"\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af"
HAS_CJK = re.compile(f"[{CJK}]")
HAN = re.compile(r"[\u3400-\u9fff]+")
COMPANY = re.compile(r"\b(INC|LLC|CORP|CORPORATION|LTD|LP|PBC)\b\.?", re.I)
# Consistent with src/lib/types.ts Shop.sign
NO_LIST, SAME_NAME, OTHER_NAME, NO_RECORD, UNSURE = 0, 1, 2, 3, 4
UNSURE_CONFIDENCE = 0.75  # New businesses may have confidence this low and no operating status.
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
    """Remove the city from the end of the English part of the restaurant name."""
    words = matching.words(re.sub(f"[{CJK}]+", " ", name))
    text = " ".join(words)
    for city in REGION.city_names:
        if text.endswith(" " + city):
            return text[: -len(city)].split()
    return words


def main(release: str) -> None:
    data = ds.dataset(f"overturemaps-us-west-2/release/{release}/theme=places/type=place/", filesystem=s3(), format="parquet")
    x, y = pc.field("bbox", "xmin"), pc.field("bbox", "ymin")
    with ThreadPoolExecutor(8) as pool:
        lists = dict(zip(REGION.directory, pool.map(finder.directory, REGION.directory)))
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
            if s := finder.street(address, REGION.quadrants):
                listed[county, s.number].append((s, name))

    # Multiple entries with the same street number and phone number belong to the same restaurant, listed
    # under different names (e.g., The Porridge Xiao Liu Qing Zhu / Taiwan Porridge)
    places = defaultdict(list)
    for i, r in enumerate(local):
        address = (r["addresses"] or [{}])[0]
        r["street"], r["city"] = " ".join((address.get("freeform") or "").split()), (address.get("locality") or "").strip()
        r["zip"], r["name"], r["county"] = (address.get("postcode") or "")[:5], primary(r), next(iter(REGION.cities.get(r["city"].upper(), [])), None)
        if r["county"] and r["name"] and r["street"][:1].isdigit() and is_food(r) and r["operating_status"] != "permanently_closed":
            s = finder.street(r["street"], REGION.quadrants)
            phone = (r["phones"] or [""])[0]
            places[(r["county"], s.number, s.core, phone) if s and phone else i].append(r)

    out: dict[str, list] = {c: [] for c in (*(c for c in REGION.counties if c not in REGION.directory), *REGION.directory)}
    pairs: Counter = Counter()  # Chinese and English names.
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
            s = finder.street(best["street"], REGION.quadrants)
            here = [name for t, name in listed[county, s.number] if finder.same_street(s, t)] if s else []
            if any(matching.name_score(r["name"], name, r["city"]) >= 0.6 for r in group for name in here):
                if not cjk:
                    continue  # List of restaurants in county is already available
                flag = SAME_NAME
            else:
                flag = (UNSURE if unsure else OTHER_NAME) if here else NO_RECORD
                if not cjk and COMPANY.search(best["name"]):
                    continue  # Company registered address, not the sign
                if flag == NO_RECORD and not (good and good[0]["confidence"] >= NOWHERE):
                    continue
        key = (best["name"].upper(), best["street"].upper(), best["city"].upper())
        if key in seen:
            continue
        seen.add(key)
        also = sorted({r["name"] for r in group if finder.squash(r["name"]) not in finder.squash(best["name"])})
        row = [best["name"], best["street"], best["city"], best["zip"], round(best["bbox"]["ymin"], 5), round(best["bbox"]["xmin"], 5)]
        out[county].append(row + ([flag, *also] if flag or also else []))

    # Chinese name in North America: both Chinese and English names listed. Keep only those with matching
    # restaurants in the Bay Area.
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
            continue  # Most places with quick inspections have been changed — likely reopened or replaced.
        tight = name.replace(" ", "")
        if set(name.split()) <= GENERIC and len(name.split()) < 2 or len(tight) < 4 or len(word) > 12:
            continue
        # Consistent with src/lib/directory.ts's isBrand().
        if any(b == tight or (len(tight) >= 8 and b.startswith(tight)) for b in brands):
            aliases[word].add(tight)

    used = set("".join(aliases) + "".join(simple(n) for rows in out.values() for row in rows for n in (row[0], *map(str, row[7:]))))
    table = Path(opencc.__file__).parent / "dictionary/TSCharacters.txt"
    trad = "".join(sorted(t + s.split()[0] for t, s in (line.split("\t") for line in table.read_text(encoding="utf-8").splitlines() if "\t" in line)
                          if len(t) == 1 and t != s.split()[0] and len(s.split()[0]) == 1 and s.split()[0] in used))
    sounds = defaultdict(str)
    for high in range(0xB0, 0xF8):  # GB2312's 6763 commonly used characters
        for low in range(0xA1, 0xFF):
            try:
                char = bytes([high, low]).decode("gb2312")
            except UnicodeDecodeError:
                continue
            sounds[pypinyin.lazy_pinyin(char, v_to_u=False)[0].upper().replace("Ü", "V")] += char
    for rows in out.values():
        rows.sort(key=lambda row: [str(v) for v in row])
    path = ROOT / "webapp/src/data" / FILE
    path.write_text(json.dumps({"release": release, "trad": trad, "pinyin": sounds, "aliases": sorted([w, *sorted(n)] for w, n in aliases.items()), **out},
                               ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print({c: Counter(row[6] if len(row) > 6 else 0 for row in rows) for c, rows in out.items()}, len(aliases), len(trad) // 2, f"{path.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main(sys.argv[1])
