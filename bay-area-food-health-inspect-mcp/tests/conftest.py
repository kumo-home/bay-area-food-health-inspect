"""Synthetic county-shaped records, unrelated to the owner's location history."""

from copy import deepcopy
from urllib.parse import urlsplit

import pytest
from bayarea_health.adapters.santa_clara import DATASETS
from bayarea_health.common import SourceError
from food_health_mcp.config import Settings
from food_health_mcp.service import HealthService

from bay_area_food_health_inspect_mcp.region import REGION

BUSINESS = {
    "business_id": "PR100",
    "name": "EXAMPLE KITCHEN",
    "address": "100 EXAMPLE ST",
    "city": "SANTA CLARA",
    "state": "CA",
    "postal_code": "95050",
    "latitude": "37.35",
    "longitude": "-121.95",
}
INSPECTIONS = [
    {
        "business_id": "PR100",
        "inpsection_id": "DA200",
        "date": "20261203",
        "result": "G",
        "type": "FOLLOW-UP INSPECTION",
        "inspection_comment": "Corrected.",
    },
    {
        "business_id": "PR100",
        "inpsection_id": "DA100",
        "date": "20261201",
        "result": "R",
        "score": "72",
        "type": "ROUTINE INSPECTION",
    },
]


class StubSource:
    """Plays the Santa Clara Socrata API; any other host is a test bug."""

    def __init__(self):
        self.rows = {
            "businesses": [deepcopy(BUSINESS)],
            "inspections": deepcopy(INSPECTIONS),
            "violations": [
                {
                    "inspection_id": "DA100",
                    "code": "K07",
                    "description": "Temperature",
                    "critical": True,
                    "violation_comment": "Synthetic report.",
                }
            ],
            "feed_info": [{"feed_date": "20261207", "feed_version": "2.0"}],
            "coverage": [{"n": "23", "earliest": "20241209", "latest": "20261204"}],
        }
        self.fail = set()
        self.calls = []

    def __call__(self, url):
        parts = urlsplit(url)
        assert parts.netloc == "data.sccgov.org", url
        self.calls.append(url)
        dataset_id = parts.path.rsplit("/", 1)[-1].removesuffix(".json")
        dataset = next(key for key, value in DATASETS.items() if value == dataset_id)
        if dataset in self.fail:
            raise SourceError("Synthetic upstream failure.")
        if dataset == "inspections" and "count" in parts.query:
            return deepcopy(self.rows["coverage"])
        return deepcopy(self.rows[dataset])


class OtherCounty:
    """A non-Santa-Clara county that finds nothing (keeps tests offline)."""

    def __init__(self, county, prefix):
        self.county = county
        self.id_prefix = prefix
        self.searched = []

    def search(self, name, city, address, limit):
        self.searched.append((name, city, address))
        return {
            "status": "not_found",
            "county": self.county,
            "candidates": [],
            "message": "No match.",
            "sources": [],
            "warnings": [],
        }

    def health(self, official_id, history):
        return {"status": "not_found", "message": "No match.", "sources": [], "warnings": []}

    def coverage(self):
        return {
            "status": "ok",
            "county": self.county,
            "feed_date": "2026-12-01",
            "sources": [],
            "warnings": [],
        }

    def recent(self, since, until, city, problems_only):
        return {"status": "ok", "items": [], "sources": [], "warnings": []}


OTHER = {
    "alameda": "ala",
    "san_francisco": "sf",
    "san_mateo": "smc",
    "marin": "marin",
    "contra_costa": "cc",
}


@pytest.fixture
def backend(tmp_path):
    source = StubSource()
    others = {county: OtherCounty(county, prefix) for county, prefix in OTHER.items()}
    service = HealthService(
        REGION, Settings(cache_path=tmp_path / "cache.sqlite3"), fetch=source, instances=others
    )
    return service, source


@pytest.fixture
def others(backend):
    return {c: a for c, a in backend[0].instances.items() if c != "santa_clara"}
