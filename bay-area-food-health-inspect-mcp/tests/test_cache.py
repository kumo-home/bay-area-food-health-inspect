"""The shared core's cache, as configured by the MCP's settings."""

import sqlite3

import pytest
from bayarea_health.common import CachedFetcher, SourceError

from bay_area_food_health_inspect_mcp.config import Settings

URL = "https://data.sccgov.org/resource/vuw7-jmjk.json?$limit=1"


def fetcher(settings, fetch, clock=None):
    kwargs = {"fetch": fetch}
    if clock:
        kwargs["clock"] = clock
    return CachedFetcher(settings.core_settings(), **kwargs)


def test_cache_freshness_stale_fallback_and_maximum_age(tmp_path):
    now = [1000.0]
    calls = []
    fail = [False]

    def fetch(url):
        calls.append(url)
        if fail[0]:
            raise SourceError("offline")
        return [{"name": "EXAMPLE"}]

    client = fetcher(
        Settings(tmp_path / "cache.sqlite3", cache_ttl_seconds=60, max_stale_seconds=120),
        fetch,
        clock=lambda: now[0],
    )
    _, first, _ = client.get(URL, "businesses")
    assert first["cache_status"] == "live"
    now[0] += 30
    _, cached, _ = client.get(URL, "businesses")
    assert cached["cache_status"] == "cached"
    assert len(calls) == 1
    fail[0] = True
    now[0] += 40
    _, stale, warnings = client.get(URL, "businesses")
    assert stale["cache_status"] == "stale"
    assert stale["retrieved_at"] == first["retrieved_at"]
    assert warnings
    now[0] += 60
    with pytest.raises(SourceError):
        client.get(URL, "businesses")


def test_empty_success_is_cached(tmp_path):
    calls = []

    def fetch(url):
        calls.append(url)
        return []

    client = fetcher(Settings(tmp_path / "cache.sqlite3"), fetch)
    assert client.get(URL, "businesses")[0] == []
    assert client.get(URL, "businesses")[1]["cache_status"] == "cached"
    assert len(calls) == 1


def test_readonly_or_broken_cache_still_allows_live_query(tmp_path):
    parent = tmp_path / "a-file"
    parent.write_text("not a directory")
    client = fetcher(Settings(parent / "cache.sqlite3"), lambda _: [{"name": "EXAMPLE"}])
    payload, source, warnings = client.get(URL, "businesses")
    assert payload == [{"name": "EXAMPLE"}]
    assert source["cache_status"] == "live"
    assert len(warnings) == 2


def test_corrupt_cache_is_replaced_by_live_response(tmp_path):
    settings = Settings(tmp_path / "cache.sqlite3")
    client = fetcher(settings, lambda _: [{"x": 1}])
    client.get(URL, "businesses")
    with sqlite3.connect(settings.cache_path) as connection:
        connection.execute("UPDATE responses SET payload = 'bad json'")
    payload, source, warnings = client.get(URL, "businesses")
    assert payload == [{"x": 1}]
    assert source["cache_status"] == "live"
    assert warnings


@pytest.mark.parametrize(
    "field,value",
    [("cache_ttl_seconds", -1), ("timeout_seconds", 0), ("timeout_seconds", float("nan"))],
)
def test_invalid_configuration_is_rejected(tmp_path, field, value):
    with pytest.raises(ValueError):
        Settings(tmp_path / "cache.sqlite3", **{field: value})
