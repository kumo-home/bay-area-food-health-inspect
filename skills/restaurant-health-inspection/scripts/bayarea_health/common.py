"""Shared pieces for every county adapter: unified output shape, HTTP, cache.

Standard library only (Python 3.9+). Importing this module creates no files.
Every county adapter returns plain dicts in the same shape, so the skill (SKILL.md)
and the MCP server can explain all counties the same way.
"""

from __future__ import annotations

import html
import json
import math
import os
import re
import sqlite3
import time
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

MAX_RESPONSE_BYTES = 4 * 1024 * 1024
USER_AGENT = "restaurant-health-inspection-skill/0.1"

# Placard outcome of one inspection, shared by all counties.
RESULT_VALUES = ("pass", "conditional_pass", "closure", "unknown")


class SourceError(Exception):
    """An official source failed or returned something unexpected."""


class Settings:
    def __init__(self) -> None:
        default = Path.home() / ".cache" / "restaurant-health-inspection" / "cache.sqlite3"
        self.cache_path = Path(os.environ.get("FOOD_HEALTH_INSPECT_CACHE_PATH", default)).expanduser()
        self.cache_ttl = float(os.environ.get("FOOD_HEALTH_INSPECT_CACHE_TTL_SECONDS", "3600"))
        self.max_stale = float(os.environ.get("FOOD_HEALTH_INSPECT_MAX_STALE_SECONDS", "604800"))
        self.timeout = float(os.environ.get("FOOD_HEALTH_INSPECT_TIMEOUT_SECONDS", "15"))


def iso_utc(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).isoformat(timespec="seconds")


def http_get_json(url: str, timeout: float) -> object:
    request = Request(url, headers={"Accept": "application/json", "User-Agent": USER_AGENT})
    try:
        with urlopen(request, timeout=timeout) as response:
            payload = response.read(MAX_RESPONSE_BYTES + 1)
    except HTTPError as exc:
        raise SourceError(f"Official data request failed (HTTP {exc.code}).") from exc
    except (URLError, TimeoutError, OSError) as exc:
        raise SourceError(f"Official data could not be reached: {exc}") from exc
    if len(payload) > MAX_RESPONSE_BYTES:
        raise SourceError("Official data response exceeded the size limit.")
    try:
        return json.loads(payload)
    except ValueError as exc:
        raise SourceError("Official data returned invalid JSON.") from exc


def http_post_form_json(url: str, form: dict, timeout: float) -> object:
    """POST an application/x-www-form-urlencoded body and parse the JSON reply."""
    body = urlencode(form).encode()
    request = Request(
        url,
        data=body,
        headers={
            "Accept": "application/json",
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "User-Agent": USER_AGENT,
        },
    )
    try:
        with urlopen(request, timeout=timeout) as response:
            payload = response.read(MAX_RESPONSE_BYTES + 1)
    except HTTPError as exc:
        raise SourceError(f"Official data request failed (HTTP {exc.code}).") from exc
    except (URLError, TimeoutError, OSError) as exc:
        raise SourceError(f"Official data could not be reached: {exc}") from exc
    if len(payload) > MAX_RESPONSE_BYTES:
        raise SourceError("Official data response exceeded the size limit.")
    try:
        return json.loads(payload)
    except ValueError as exc:
        raise SourceError("Official data returned invalid JSON.") from exc


def _read(request: Request, timeout: float) -> bytes:
    try:
        with urlopen(request, timeout=timeout) as response:
            payload = response.read(MAX_RESPONSE_BYTES + 1)
    except HTTPError as exc:
        raise SourceError(f"Official data request failed (HTTP {exc.code}).") from exc
    except (URLError, TimeoutError, OSError) as exc:
        raise SourceError(f"Official data could not be reached: {exc}") from exc
    if len(payload) > MAX_RESPONSE_BYTES:
        raise SourceError("Official data response exceeded the size limit.")
    return payload


def http_post_json(url: str, body: dict, timeout: float) -> object:
    """POST a JSON body and parse the JSON reply."""
    payload = _read(Request(url, data=json.dumps(body).encode(), headers={
        "Accept": "application/json", "Content-Type": "application/json", "User-Agent": USER_AGENT}), timeout)
    try:
        return json.loads(payload)
    except ValueError as exc:
        raise SourceError("Official data returned invalid JSON.") from exc


def http_get_text(url: str, timeout: float) -> str:
    """GET an HTML page."""
    return _read(Request(url, headers={"Accept": "text/html", "User-Agent": USER_AGENT}), timeout).decode("utf-8", "replace")


class CachedFetcher:
    """GET (or form-POST) JSON with a small SQLite cache; falls back to a stale copy if the
    source is down. For POSTs pass `form` and a stable `cache_key` (the form may carry
    volatile tokens)."""

    def __init__(self, settings: Settings | None = None, fetch=None, clock=time.time, post=None) -> None:
        self.settings = settings or Settings()
        self.fetch = fetch or (lambda url: http_get_json(url, self.settings.timeout))
        self.post = post or (lambda url, form: http_post_form_json(url, form, self.settings.timeout))
        self.clock = clock

    def _db(self):
        self.settings.cache_path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(str(self.settings.cache_path), timeout=10)
        db.execute(
            "CREATE TABLE IF NOT EXISTS responses "
            "(url TEXT PRIMARY KEY, payload TEXT NOT NULL, retrieved_at REAL NOT NULL)"
        )
        return db

    def store(self, key: str, payload, retrieved_at: float, warnings: list[str]) -> None:
        """Cache a response at its original fetch time, including embedded details."""
        try:
            with closing(self._db()) as db, db:
                db.execute(
                    "INSERT OR REPLACE INTO responses VALUES (?, ?, ?)",
                    (key, json.dumps(payload, ensure_ascii=False), retrieved_at),
                )
        except (sqlite3.Error, OSError):
            warnings.append("Could not save the response to the local cache.")

    def get(self, url: str, label: str, form: dict | None = None, cache_key: str | None = None,
            loader=None) -> tuple[object, dict, list[str]]:
        """Return (payload, source, warnings). `loader()` (with a `cache_key`) replaces the
        HTTP call for multi-step flows such as an ASP.NET form; it must return JSON-able data."""
        warnings: list[str] = []
        now = self.clock()
        cached = None
        key = cache_key or url
        try:
            with closing(self._db()) as db:
                cached = db.execute(
                    "SELECT payload, retrieved_at FROM responses WHERE url = ?", (key,)
                ).fetchone()
        except (sqlite3.Error, OSError):
            warnings.append("Local cache unavailable; querying the official source.")
        if cached:
            try:
                cached = (json.loads(cached[0]), float(cached[1]))
            except (TypeError, ValueError):
                cached = None
                warnings.append("Ignored a corrupt local cache entry; querying the official source.")
        age = now - cached[1] if cached else math.inf
        if cached and 0 <= age < self.settings.cache_ttl:
            payload, retrieved_at, status = cached[0], cached[1], "cached"
        else:
            try:
                if loader is not None:
                    payload = loader()
                elif form is not None:
                    payload = self.post(url, form)
                else:
                    payload = self.fetch(url)
            except SourceError:
                if not cached or age < 0 or age > self.settings.max_stale:
                    raise
                payload, retrieved_at, status = cached[0], cached[1], "stale"
                warnings.append(
                    f"{label}: official source unavailable; using a cached copy from "
                    f"{iso_utc(retrieved_at)}."
                )
            else:
                retrieved_at, status = self.clock(), "live"
                self.store(key, payload, retrieved_at, warnings)
        source = {
            "dataset": label,
            "url": url,
            "retrieved_at": iso_utc(retrieved_at),
            "cache_status": status,
        }
        return payload, source, warnings


# ---------- value helpers shared by adapters ----------


def strip_html(value: object) -> str | None:
    if not value:
        return None
    text = re.sub(r"<\s*(br|/p|/li|/div)\s*/?>", "\n", str(value), flags=re.I)
    text = html.unescape(re.sub(r"<[^>]+>", "", text)).replace("\xa0", " ")
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.replace("\r", "").split("\n")]
    return "\n".join(line for line in lines if line) or None


def clean_text(value: str | None, label: str, max_len: int = 200) -> str | None:
    if value is None:
        return None
    value = " ".join(str(value).split())
    if not value:
        return None
    if len(value) > max_len:
        raise ValueError(f"{label} must be at most {max_len} characters.")
    return value


def date_value(value: object) -> str | None:
    text = str(value or "").strip()
    if not text:
        return None
    try:
        if re.fullmatch(r"\d{8}", text):
            return datetime.strptime(text, "%Y%m%d").date().isoformat()
        return datetime.fromisoformat(text.replace("Z", "+00:00")).date().isoformat()
    except ValueError:
        return None


def today_local() -> date:
    """Today in the Bay Area, wherever this runs. Without a time zone database, a fixed UTC-8."""
    try:
        from zoneinfo import ZoneInfo

        return datetime.now(ZoneInfo("America/Los_Angeles")).date()
    except Exception:  # noqa: BLE001 - ZoneInfoNotFoundError, missing tzdata on Windows
        return (datetime.now(timezone.utc) - timedelta(hours=8)).date()


def number(value: object) -> float | None:
    try:
        parsed = float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return parsed if math.isfinite(parsed) else None


def bool_value(value: object) -> bool | None:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return {"true": True, "false": False, "yes": True, "no": False, "y": True, "n": False}.get(
            value.strip().lower()
        )
    return None


def response(status: str, **fields) -> dict:
    out = {"status": status}
    out.update(fields)
    out.setdefault("sources", [])
    out.setdefault("warnings", [])
    return out


def socrata_table(dataset: str, columns: tuple[str, ...], business_id: str) -> str:
    """A business's rows as a table on the open-data site, for a person to read. The API address
    (/resource/<id>.json) only shows raw JSON. `dataset` is the page as https://host/category/name/id."""
    fields = ",".join(f"`{c}`" for c in columns)
    query = f'SELECT {fields} WHERE `business_id` = "{business_id}" ORDER BY `inspection_date` DESC'
    return f"{dataset}/explore/query/{quote(query, safe='')}/page/filter"


def warn_same_day(inspections: list[dict], warnings: list, advice: str = "check the county portal",
                  next_day: str | None = None) -> None:
    """The feeds have a day but no time. Two results on the newest day can't be put in order, so
    neither may be presented as "the latest result" when they differ. `next_day` is the date of
    the first inspection left out by the history limit."""
    if inspections and next_day and next_day == inspections[-1]["date"]:
        warnings.append(f"{next_day} has more inspections than shown, and their order that day is unknown; "
                        "raise the history limit.")
    day = inspections[0]["date"] if inspections else None
    results = [i.get("placard_code") or i["result"] for i in inspections if i["date"] == day]
    if day and len(results) > 1:
        if len(set(results)) > 1:
            warnings.append(f"{day} has {len(results)} inspections with different results ({', '.join(results)}). Which "
                            f"came last is unknown: report all of them, not one as the latest, and {advice}.")
        else:
            warnings.append(f"Several inspections share the newest date ({day}); their order that day is unknown.")


# Words that rarely match the county's own spelling of an address (AVE vs AV, unit numbers...).
ADDRESS_NOISE = {
    "N", "S", "E", "W", "AVE", "AV", "AVENUE", "ST", "STREET", "BLVD", "BOULEVARD", "RD", "ROAD",
    "DR", "DRIVE", "LN", "LANE", "WAY", "CT", "COURT", "PL", "PLACE", "PKWY", "PARKWAY", "EXPY",
    "HWY", "STE", "SUITE", "UNIT", "APT", "BLDG", "FL", "THE", "OF",
}


def address_tokens(address: str) -> list[str]:
    """'898 S Bascom Ave, San Jose, CA 95128' -> ['898', 'BASCOM']."""
    street = address.split(",")[0].upper()
    street = re.sub(r"#\s*\S+", " ", street)
    tokens = [t for t in re.findall(r"[A-Z0-9]+", street) if t not in ADDRESS_NOISE]
    number_tokens = [t for t in tokens[:1] if t.isdigit()]
    words = [t for t in tokens if not t.isdigit() and len(t) >= 2]
    return number_tokens + words[:1]


MAX_REPORT_BYTES = 15 * 1024 * 1024


def download_pdf(url: str, dest: Path, timeout: float, fetch=None) -> Path:
    """Download an official report PDF to `dest` (kept as a local cache). Returns the path."""
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    if fetch is None:
        request = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/pdf"})
        try:
            with urlopen(request, timeout=timeout) as resp:
                data = resp.read(MAX_REPORT_BYTES + 1)
        except HTTPError as exc:
            raise SourceError(f"Report download failed (HTTP {exc.code}).") from exc
        except (URLError, TimeoutError, OSError) as exc:
            raise SourceError(f"Report could not be reached: {exc}") from exc
    else:
        data = fetch(url)
    if len(data) > MAX_REPORT_BYTES:
        raise SourceError("Report is larger than the size limit.")
    if not data.startswith(b"%PDF"):
        raise SourceError("The county returned something that is not a PDF (report may not exist).")
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".part")
    tmp.write_bytes(data)
    tmp.replace(dest)
    return dest


# ---------- `recent`: problem inspections across a county ----------

PROBLEM_RESULTS = ("conditional_pass", "closure")
RECENT_LIMIT = 1000


def recent_item(restaurant: dict, inspection_id: str, date: str | None, result: str, **extra) -> dict:
    """One row of `recent`: who, when, which placard. `key` is stable across runs."""
    item = {
        "key": f"{restaurant['restaurant_id']}|{inspection_id}",
        "restaurant_id": restaurant["restaurant_id"],
        "name": restaurant.get("name"),
        "address": restaurant.get("address"),
        "city": restaurant.get("city"),
        "postal_code": restaurant.get("postal_code") or None,
        "latitude": restaurant.get("latitude"),
        "longitude": restaurant.get("longitude"),
        "date": date,
        "result": result,
    }
    item.update(extra)
    return item


def city_matches(city: str | None, wanted: str | None) -> bool:
    if not wanted:
        return True
    return " ".join(wanted.upper().split()) in " ".join(str(city or "").upper().split())
