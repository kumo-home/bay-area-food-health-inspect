#!/usr/bin/env python3
"""Check that the live maps open and can look up a shop in every county, as a visitor would.

  python3 scripts/check_site.py [--base http://127.0.0.1:8765]

check_sources.py asks the counties directly. This asks the website, so it also notices a missing
key on Vercel, a county that refuses Vercel's servers, or a broken deployment. A failed check is
repeated once after a pause. Exit code 1 if any still fails.

Contra Costa is left out on purpose: its website is only for lookups a person asked for.
Standard library only, no API key, no personal data.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

SITE = "https://food.cloud-kumo-home.com"
MAPS = {"bay_area": "/sf-bay-area/", "seattle": "/seattle/"}
COUNTIES = ["santa_clara", "alameda", "san_francisco", "san_mateo", "marin", "king"]
NAME = "STARBUCKS"  # A chain, so the check does not depend on one shop staying open.
ADDRESS = {"bay_area": "1 Ferry Building", "seattle": "400 Broad St"}
TIMEOUT = 60
RETRY_AFTER = 60


class Broken(Exception):
    pass


def need(ok: object, message: str) -> None:
    if not ok:
        raise Broken(message)


def fetch(url: str, body: dict | None = None) -> tuple[bytes, str]:
    headers = {"User-Agent": "food-health-map-check"}
    if body is not None:
        headers |= {"Content-Type": "application/json", "X-Health-Map": "1"}
    request = urllib.request.Request(url, json.dumps(body).encode() if body is not None else None, headers)
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            return response.read(), response.headers.get_content_type()
    except urllib.error.HTTPError as exc:
        raise Broken(f"HTTP {exc.code} from {exc.url}") from None


def ask(url: str, body: dict | None = None) -> dict:
    out = json.loads(fetch(url, body)[0])
    need(out.get("status") == "ok", f"{url} answered {out.get('status')!r}")
    return out


def check_page(base: str, path: str) -> str:
    html, kind = fetch(base + path)
    need(kind == "text/html", f"the page is {kind}")
    assets = re.findall(r'(?:src|href)="(/[^"]+\.(js|css))"', html.decode())
    need({ext for _, ext in assets} == {"js", "css"} or path == "/", "the page names no script or no style")
    for asset, ext in assets:
        content, kind = fetch(base + asset)
        # A missing file can come back as the page itself.
        need(content and kind.endswith("javascript" if ext == "js" else "css"), f"{asset} is {kind}")
    return f"page and {len(assets)} files"


def check_address(base: str, region: str) -> str:
    out = ask(f"{base}/api/suggest", {"text": ADDRESS[region], "region": region})
    need(out.get("items"), "no address suggestion")
    return "address suggestions"


def check_county(base: str, county: str) -> str:
    listed = ask(f"{base}/api/recent?county={county}")
    need(not listed.get("refresh_failed"), "the list on the map could not be refreshed")
    found = ask(f"{base}/api/find", {"text": NAME, "county": county})
    need(found["items"], f"no {NAME} found")
    shop = found["items"][0]["id"]
    visits = ask(f"{base}/api/health?id={urllib.request.quote(shop)}").get("inspections")
    need(visits, f"{shop} has no inspections")
    return f"list, search and details, last visit of the sample shop {visits[0]['date']}"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base", default=SITE, help=f"Default: {SITE}")
    base = parser.parse_args().base.rstrip("/")

    checks = {"home page": (check_page, "/")}
    for region, path in MAPS.items():
        checks[f"{region} map"] = (check_page, path)
        checks[f"{region} addresses"] = (check_address, region)
    checks |= {county: (check_county, county) for county in COUNTIES}

    def one(name: str) -> tuple[bool, str]:
        call, target = checks[name]
        try:
            return True, call(base, target)
        except Broken as exc:
            return False, str(exc)
        except Exception as exc:  # noqa: BLE001 - A changed format usually shows up as a parsing error.
            return False, f"{type(exc).__name__}: {exc}"

    def run(names: list[str]) -> dict[str, tuple[bool, str]]:
        with ThreadPoolExecutor(4) as pool:
            return dict(zip(names, pool.map(one, names)))

    results = run(list(checks))
    failed = [name for name, (ok, _) in results.items() if not ok]
    if failed:
        print(f"Asking again in {RETRY_AFTER} s: {', '.join(failed)}", flush=True)
        time.sleep(RETRY_AFTER)
        results.update(run(failed))

    lines = [f"| {'ok' if ok else 'FAILED'} | {name} | {note} |" for name, (ok, note) in results.items()]
    table = "\n".join([f"Checked {base}", "", "| | Part | Detail |", "| --- | --- | --- |", *lines])
    print(table)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write(table + "\n")
    return 0 if all(ok for ok, _ in results.values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
