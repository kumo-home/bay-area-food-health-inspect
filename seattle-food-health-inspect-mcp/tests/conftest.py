"""Stand-ins for the four counties: no network, synthetic restaurants."""

import pytest
from food_health_mcp.config import Settings
from food_health_mcp.service import HealthService

from seattle_food_health_inspect_mcp.region import REGION

PREFIX = {"king": "king", "snohomish": "sno", "pierce": "pierce", "kitsap": "kitsap"}


class County:
    capabilities: dict = {}
    quadrants = True

    def __init__(self, county):
        self.county, self.searched, self.asked = county, [], []

    def search(self, name, city, address, limit):
        self.searched.append((name, city, address))
        shop = {
            "restaurant_id": f"{PREFIX[self.county]}:X1",
            "county": self.county,
            "official_id": "X1",
            "name": "EXAMPLE KITCHEN",
            "address": "100 EXAMPLE ST",
            "city": city or "SOMEWHERE",
            "state": "WA",
        }
        return {"status": "ok", "candidates": [shop], "sources": [], "warnings": []}

    def health(self, official_id, history):
        self.asked.append(official_id)
        visit = {
            "date": "2026-12-01",
            "result": "unsatisfactory",
            "score": None,
            "penalty_points": 25,
            "violations": [],
        }
        return {
            "status": "ok",
            "restaurant": {
                "restaurant_id": f"{PREFIX[self.county]}:{official_id}",
                "county": self.county,
                "official_id": official_id,
                "name": "EXAMPLE KITCHEN",
            },
            "inspections": [visit],
            "has_more_history": False,
            "portal_url": "https://example.org/portal",
            "sources": [],
            "warnings": [],
        }

    def coverage(self):
        return {"status": "ok", "county": self.county, "sources": [], "warnings": []}

    def recent(self, since, until, city, problems_only):
        return {"status": "ok", "items": [], "sources": [], "warnings": []}


@pytest.fixture
def service(tmp_path):
    def no_network(url):
        raise AssertionError(url)

    return HealthService(
        REGION,
        Settings(cache_path=tmp_path / "cache.sqlite3"),
        fetch=no_network,
        instances={c: County(c) for c in PREFIX},
    )
