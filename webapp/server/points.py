"""Coordinates for King County addresses, which the county publishes without any. Made by tools/build_points.py."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

FILE = Path(__file__).with_name("king-points.json")


def key(address: str, code: str) -> tuple[str, str]:
    """All units of a building share one position."""
    return " ".join((address or "").upper().split(",")[0].split()), (code or "")[:5]


@lru_cache(maxsize=1)
def _table() -> dict[str, dict]:
    return json.loads(FILE.read_text(encoding="utf-8"))


def known(address: str, code: str) -> tuple[float, float] | None:
    street, area = key(address, code)
    at = _table().get(area, {}).get(street)
    return (at[0], at[1]) if at else None


def is_new(address: str, code: str) -> bool:
    """Not in the table yet. Addresses that could not be found are listed as null."""
    street, area = key(address, code)
    return bool(street) and street not in _table().get(area, {})
