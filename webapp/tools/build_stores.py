#!/usr/bin/env python3
"""Generate server/king-stores.json: food stores by address, to tell corner shops from grocers.

Source: the list of stores that accept SNAP, published by the US Department of Agriculture's Food and
Nutrition Service (https://www.fns.usda.gov/snap/retailer-locator). No key needed.

python3 webapp/tools/build_stores.py
"""

import json
import sys
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "webapp/server")]
import server  # noqa: E402, F401  Adds the shared lookup core to the path.
import kinds  # noqa: E402

LAYER = "https://services1.arcgis.com/RLQu0rK7h4kbsBq5/arcgis/rest/services/snap_retailer_location_data/FeatureServer/0/query"
# C: convenience store, M: anything from a small grocer to a warehouse store. Left out: drugstores and dollar
# stores ("Other"), bakeries and butchers ("Specialty Store"), farmers markets, and restaurants in the Restaurant Meals Program.
KIND = {"Convenience Store": "C", "Grocery Store": "M", "Supermarket": "M", "Super Store": "M"}
PAGE = 1000


def main() -> None:
    rows: list[dict] = []
    more = True
    while more:
        with urlopen(f"{LAYER}?" + urlencode({
            "where": "State='WA' AND County='KING'", "outFields": "Store_Name,Store_Street_Address,Zip_Code,Store_Type", "orderByFields": "ObjectId",
            "resultOffset": len(rows), "resultRecordCount": PAGE, "returnGeometry": "false", "f": "json"}), timeout=60) as r:
            page = json.load(r)
        if "features" not in page:
            sys.exit(f"The list could not be read: {page.get('error')}")
        rows += [f["attributes"] for f in page["features"]]
        more = bool(page["features"]) and page.get("exceededTransferLimit", False)
    out: dict[str, dict[str, list]] = defaultdict(lambda: defaultdict(list))
    for r in rows:
        kind, street = KIND.get(r["Store_Type"]), kinds.key(r["Store_Street_Address"] or "")
        if kind and street and r["Zip_Code"]:
            out[r["Zip_Code"][:5]][street].append([r["Store_Name"].strip(), kind])
    if len(rows) < 500:
        sys.exit(f"Only {len(rows)} stores came back; the file was not changed.")
    kinds.FILE.write_text(json.dumps({z: {k: sorted(v) for k, v in sorted(a.items())} for z, a in sorted(out.items())}, separators=(",", ":")) + "\n", encoding="utf-8")
    print(len(rows), "stores read,", sum(len(v) for a in out.values() for v in a.values()), "kept,", kinds.FILE.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
