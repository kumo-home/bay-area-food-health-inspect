#!/usr/bin/env python3
"""Generate server/sf-zips.json: postal codes for the addresses of San Francisco food permits.

The inspection data has no postal codes, so look them up in the city's address list (Addresses, 3mea-di5p,
no key needed). An address that is missing there, or has two codes, is left out.

python3 webapp/tools/build_sf_zips.py
"""

import json
import sys
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "webapp/server"), str(ROOT / "skills/restaurant-health-inspection/scripts"), str(ROOT / "tools/timeline-restaurants")]
import finder  # noqa: E402
import sf_zips  # noqa: E402

PAGE = 50000


def rows(dataset: str, **query):
    offset = 0
    while True:
        with urlopen(f"https://data.sf.gov/resource/{dataset}.json?" + urlencode({**{f"${k}": v for k, v in query.items()}, "$limit": PAGE, "$offset": offset}), timeout=120) as r:
            page = json.load(r)
        yield from page
        if len(page) < PAGE:
            return
        offset += PAGE


codes: dict[tuple[str, str], dict[str, set[str]]] = defaultdict(lambda: defaultdict(set))
for r in rows("3mea-di5p", select="address,zip_code", where="zip_code IS NOT NULL", order="eas_address_id"):
    if s := finder.street(r["address"]):
        codes[s.number, s.core.replace(" ", "")][s.suffix].add(r["zip_code"][:5])

found: dict[str, set[str]] = defaultdict(set)
missing = []
wanted = {r["street_address_clean"] for r in rows("tvy3-wexg", select="street_address_clean", group="street_address_clean", order="street_address_clean") if r.get("street_address_clean")}
for address in sorted(wanted):
    s = finder.street(address)
    by_suffix = codes.get((s.number, s.core.replace(" ", "")), {}) if s else {}
    fits = set().union(*(z for suffix, z in by_suffix.items() if not s.suffix or not suffix or suffix == s.suffix))
    if len(fits) == 1:
        found[fits.pop()].add(sf_zips.key(address))
    else:
        missing.append(address)

sf_zips.FILE.write_text(json.dumps({z: sorted(found[z]) for z in sorted(found)}, separators=(",", ":")) + "\n", encoding="utf-8")
print(f"{len(wanted) - len(missing)} of {len(wanted)} addresses, {sf_zips.FILE.stat().st_size // 1024} KB. Not found, for example: {missing[::max(1, len(missing) // 40)]}")
