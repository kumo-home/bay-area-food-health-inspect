#!/usr/bin/env python3
"""Generate server/king-points.json: coordinates for the addresses of King County food permits.

The county publishes addresses without coordinates. Take building positions from Overture Maps' address
data (collected from the county and cities, no key needed) and ask the Census geocoder about the rest.
Addresses found by neither stay in the file as null, so that the server does not ask again.

pip install pyarrow
python3 webapp/tools/build_points.py 2026-12-16.0     # version at https://docs.overturemaps.org/release/latest/
"""

import csv
import io
import json
import math
import os
import re
import sys
import uuid
from collections import Counter, defaultdict
from pathlib import Path
from urllib.request import Request, urlopen

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "skills/restaurant-health-inspection/scripts"), str(ROOT / "webapp/server"), str(ROOT / "tools/timeline-restaurants")]
import points  # noqa: E402
import regions  # noqa: E402
from bayarea_health import service  # noqa: E402

SHORT = {"AVENUE": "AVE", "AV": "AVE", "STREET": "ST", "ROAD": "RD", "DRIVE": "DR", "BOULEVARD": "BLVD", "BL": "BLVD", "PLACE": "PL",
         "COURT": "CT", "LANE": "LN", "PARKWAY": "PKWY", "PW": "PKWY", "HIGHWAY": "HWY", "CIRCLE": "CIR", "SQUARE": "SQ", "TERRACE": "TER",
         "WY": "WAY", "CRESCENT": "CRES", "ALY": "ALLEY", "PLZ": "PLAZA", "NORTH": "N", "SOUTH": "S", "EAST": "E", "WEST": "W",
         "NORTHEAST": "NE", "NORTHWEST": "NW", "SOUTHEAST": "SE", "SOUTHWEST": "SW", "MEMORIAL": "MEM", "PARK": "PK", "CENTER": "CTR",
         "BLK": "BLACK", "VLLY": "VALLEY", "VLY": "VALLEY", "HGTS": "HEIGHTS", "SAINT": "ST", "MT": "MOUNT",
         **{w: f"{n}{'ST' if n == 1 else 'ND' if n == 2 else 'RD' if n == 3 else 'TH'}" for n, w in enumerate(
             "FIRST SECOND THIRD FOURTH FIFTH SIXTH SEVENTH EIGHTH NINTH TENTH".split(), 1)}}
WAYS = {"N", "S", "E", "W", "NE", "NW", "SE", "SW"}
KINDS = {"AVE", "ST", "RD", "DR", "BLVD", "PL", "CT", "LN", "PKWY", "HWY", "CIR", "SQ", "TER", "WAY", "CRES", "ALLEY", "PLAZA", "LOOP", "TRL", "MALL"}
UNIT = re.compile(r"\b(?:SUITE|STE|UNIT|BLDG|BUILDING|FLOOR|SPACE|KIOSK|RM|ROOM)\b|#")
# Terminals and concourses have no street number.
AIRPORT = re.compile(r"\bSEA-?\s?TAC\b|INT'?L AIRPORT")
TERMINAL = (47.4436, -122.3017)
NEXT_DOOR = 40  # A missing number takes the place of the nearest one on the same side of the street.
SAME_PLACE_M = 250


def parse(address: str) -> tuple[int, tuple[str, ...]] | None:
    """House number and street words, without the unit."""
    m = re.match(r"\s*0*(\d+)(?:\s*1/2)?(?:\s*-\s*\w+|[A-Z]\b)?\s+(.*)", UNIT.split(address.upper().split(",")[0])[0])
    words = [SHORT.get(w, w) for w in re.findall(r"[A-Z0-9]+", m[2].replace("'", ""))] if m else []
    for i in range(len(words) - 1, 0, -1):  # Drop a unit written without a comma.
        if words[i] in KINDS:
            words = words[:i + (2 if words[i + 1:i + 2] and words[i + 1] in WAYS else 1)]
            break
    return (int(m[1]), tuple(words)) if words else None


def loose(words: tuple[str, ...]) -> tuple:
    """The same street whichever side the direction is on, and without its type."""
    return tuple(sorted(w for w in words if w in WAYS)), tuple(w for w in words if w not in WAYS and w not in KINDS)


# One road, several official names along the way.
ALSO = {("INTERNATIONAL", "BLVD"): [("TUKWILA", "INTERNATIONAL", "BLVD")],
        ("INTERNATIONAL", "BLVD", "S"): [("TUKWILA", "INTERNATIONAL", "BLVD"), ("INTERNATIONAL", "BLVD")],
        ("PACIFIC", "HWY", "S"): [("INTERNATIONAL", "BLVD"), ("TUKWILA", "INTERNATIONAL", "BLVD")]}


def metres(a, b) -> float:
    return math.hypot((a[0] - b[0]) * 111_320, (a[1] - b[1]) * 111_320 * 0.675)


def agree(found: list[tuple]) -> tuple | None:
    """One building can have many address points. Several towns with the same street are no answer."""
    if not found:
        return None
    middle = found[len(found) // 2]
    return middle[:2] if all(metres(p, middle) < SAME_PLACE_M for p in found) else None


class Buildings:
    def __init__(self, release: str) -> None:
        proxy = os.environ.get("HTTPS_PROXY")
        s3 = fs.S3FileSystem(anonymous=True, region="us-west-2", **({"proxy_options": proxy} if proxy else {}))
        data = ds.dataset(f"overturemaps-us-west-2/release/{release}/theme=addresses/type=address/", filesystem=s3, format="parquet")
        x, y = pc.field("bbox", "xmin"), pc.field("bbox", "ymin")
        table = data.to_table(columns=["number", "street", "postcode", "bbox"], filter=(x > -122.6) & (x < -121.0) & (y > 47.05) & (y < 47.82))
        self.exact, self.loose, self.bare, self.roads = (defaultdict(list) for _ in range(4))
        streets: dict[str, tuple | None] = {}
        for r in zip(*(table[c].to_pylist() for c in ("number", "street", "postcode", "bbox"))):
            number, street = re.sub(r"\D", "", r[0] or ""), r[1]
            if not number or not street:
                continue
            if street not in streets:
                streets[street] = parse("1 " + street)
            if not (words := streets[street]):
                continue
            at = (r[3]["ymin"], r[3]["xmin"], (r[2] or "")[:5])
            self.exact[int(number), words[1]].append(at)
            self.loose[int(number), loose(words[1])].append(at)
            self.bare[int(number), loose(words[1])[1]].append(at)
            self.roads[words[1]].append((int(number), at))

    def find(self, address: str, code: str) -> tuple[tuple | None, bool]:
        """Coordinates, and whether they are certain."""
        if not (parsed := parse(address)):
            return None, False
        number, words = parsed
        here = lambda found: [p for p in found if p[2] == code]  # noqa: E731
        for street in (words, *ALSO.get(words, [])):
            if at := agree(here(self.exact.get((number, street), []))):
                return at, True
        near = [(abs(n - number), p) for n, p in self.roads.get(words, []) if p[2] == code and n % 2 == number % 2 and abs(n - number) <= NEXT_DOOR]
        guess = (agree(here(self.loose.get((number, loose(words)), []))) or (min(near)[1][:2] if near else None)
                 # The direction is often missing or wrong. Number, name and ZIP code together still name one building.
                 or agree(here(self.bare.get((number, loose(words)[1]), [])))
                 or agree(self.exact.get(parsed, [])))
        return guess, False


def census(rows: list[tuple[str, str, str]]) -> dict[int, tuple]:
    """Batch geocoder. Keep a corrected match only if the number and the direction or ZIP code are unchanged."""
    out = {}
    for start in range(0, len(rows), 700):
        text = io.StringIO()
        csv.writer(text).writerows([start + i, a, c, "WA", z] for i, (a, c, z) in enumerate(rows[start:start + 700]))
        edge = uuid.uuid4().hex
        body = (f'--{edge}\r\nContent-Disposition: form-data; name="benchmark"\r\n\r\nPublic_AR_Current\r\n--{edge}\r\n'
                f'Content-Disposition: form-data; name="addressFile"; filename="a.csv"\r\nContent-Type: text/csv\r\n\r\n{text.getvalue()}\r\n--{edge}--\r\n')
        ask = Request("https://geocoding.geo.census.gov/geocoder/locations/addressbatch", body.encode(),
                      {"Content-Type": f"multipart/form-data; boundary={edge}"})
        with urlopen(ask, timeout=600) as r:
            for row in csv.reader(io.TextIOWrapper(r, "utf-8")):
                if len(row) < 6 or row[2] != "Match":
                    continue
                mine, theirs = parse(rows[int(row[0])][0]), parse(row[4])
                if mine and theirs and mine[0] == theirs[0] and (
                        loose(mine[1])[0] == loose(theirs[1])[0] or row[4][-5:] == rows[int(row[0])][2]):
                    lng, lat = map(float, row[5].split(","))
                    out[int(row[0])] = (lat, lng)
    return out


def main(release: str) -> None:
    rows = service.make("king")._query({"$select": "address,city,zip_code", "$group": "address,city,zip_code", "$limit": 50_000}, "points", [], [])
    wanted = {}
    for r in rows:
        address = " ".join((r.get("address") or "").split())
        if address:
            wanted.setdefault(points.key(address, r.get("zip_code") or ""), (address.split(",")[0], r.get("city") or "", (r.get("zip_code") or "")[:5]))
    buildings, sure, guess = Buildings(release), {}, {}
    for k, (address, _, code) in wanted.items():
        at, certain = (TERMINAL, True) if AIRPORT.search(address.upper()) else buildings.find(address, code)
        (sure if certain else guess)[k] = at
    ask = list(guess)
    checked = {ask[i]: at for i, at in census([wanted[k] for k in ask]).items()}
    known = {**sure, **{k: checked.get(k) or guess[k] for k in ask}}
    inside = lambda at: at and regions.SEATTLE.contains(*at)  # noqa: E731
    out: dict[str, dict] = defaultdict(dict)
    for (street, code), at in sorted(known.items()):
        out[code][street] = [round(at[0], 5), round(at[1], 5)] if inside(at) else None
    points.FILE.write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    print(len(known), "addresses,", len(sure), "exact,", len(checked), "from the Census,", sum(not inside(at) for at in known.values()), "not found,",
          points.FILE.stat().st_size // 1024, "KB", Counter(k[1] for k, at in known.items() if not inside(at)).most_common(5))


if __name__ == "__main__":
    main(sys.argv[1])
