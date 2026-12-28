"""Postal codes for San Francisco permits, which the city publishes without any. Made by tools/build_sf_zips.py."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

import finder

FILE = Path(__file__).with_name("sf-zips.json")


def key(address: str) -> str:
    """The suffix stays: 18TH ST and 18TH AVE are far apart."""
    s = finder.street(address)
    return f"{s.number} {s.core.replace(' ', '')} {s.suffix}".strip() if s else ""


@lru_cache(maxsize=1)
def _table() -> dict[str, str]:
    return {k: code for code, keys in json.loads(FILE.read_text(encoding="utf-8")).items() for k in keys}


def known(address: str | None) -> str | None:
    """None for addresses the city's own list does not have. Nothing is guessed."""
    return _table().get(key(address or "")) or None
