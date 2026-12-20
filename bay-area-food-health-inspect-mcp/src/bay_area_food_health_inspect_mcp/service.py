"""MCP-side service: validates arguments, calls the shared core, returns typed models.

All county logic lives in `bayarea_health` (shared with the Claude skill). This module only
builds one adapter per county around a cache in the MCP's own location, and turns the core's
dicts into the pydantic models published as tool output schemas.
"""

from bayarea_health import service as core
from bayarea_health.common import CachedFetcher

from .config import Settings
from .models import (
    COUNTIES,
    CoverageResponse,
    HealthResponse,
    LookupResponse,
    RecentResponse,
    SearchResponse,
)

UNSUPPORTED_MESSAGE = (
    "This place is not in a supported county ({supported}); nothing was queried. "
    "Say so plainly and point the user to where_to_look if present."
)


def _invalid(model, message: str):
    return model(status="invalid_argument", message=message)


def _clean(value: str | None) -> str | None:
    if value is None:
        return None
    value = " ".join(value.split())
    return value or None


def _county(value: str | None) -> str | None:
    """Accept 'Santa Clara', 'santa-clara', 'SANTA_CLARA' ... for a county argument."""
    value = _clean(value)
    if value is None:
        return None
    key = value.lower().replace("-", "_").replace(" ", "_")
    key = key.removesuffix("_county")
    return "all" if key == "all" else key


def _unsupported(out: dict) -> dict:
    if out.get("status") == "unsupported_county" and not out.get("message"):
        out["message"] = UNSUPPORTED_MESSAGE.format(supported=", ".join(COUNTIES))
    return out


def _unknown_city(out: dict) -> dict:
    """Don't guess a county for a city we can't place: a same-name restaurant elsewhere would
    be a wrong answer. Tell the model how to retry instead."""
    if out.get("status") == "unknown_city":
        out["message"] = (
            f"City '{out.get('city')}' is not in the routing table. If it is a neighborhood or a "
            "spelling variant, retry with the official city name or pass county; if it is "
            f"outside {', '.join(COUNTIES)}, tell the user it is not supported."
        )
    return out


class HealthService:
    def __init__(
        self,
        settings: Settings | None = None,
        *,
        instances: dict | None = None,
        fetch=None,
        clock=None,
    ) -> None:
        """`instances` replaces the adapter of a county (tests); `fetch`/`clock` replace the
        HTTP GET and the time source of the shared cache (tests)."""
        self.settings = settings or Settings.from_env()
        core_settings = self.settings.core_settings()
        kwargs = {}
        if fetch is not None:
            kwargs["fetch"] = fetch
        if clock is not None:
            kwargs["clock"] = clock
        self.fetcher = CachedFetcher(core_settings, **kwargs)
        self.instances = {c: cls(self.fetcher) for c, cls in core.ADAPTERS.items()}
        self.instances.update(instances or {})

    # ---------- tools ----------

    def lookup_restaurant(
        self,
        name: str | None,
        city: str | None = None,
        address: str | None = None,
        county: str | None = None,
        max_facilities: int = 5,
        history_limit: int = 5,
    ) -> LookupResponse:
        name, city, address, county = _clean(name), _clean(city), _clean(address), _county(county)
        if not name and not address:
            return _invalid(LookupResponse, "Give a name, an address, or both.")
        if not name and not city and county in (None, "all"):
            return _invalid(LookupResponse, "An address-only lookup needs a city or county.")
        if (
            not 1 <= max_facilities <= core.FACILITIES_MAX
            or not 1 <= history_limit <= core.HISTORY_MAX
        ):
            return _invalid(LookupResponse, "max_facilities and history_limit must be 1-20.")
        out = core.lookup_place(
            name, city, address, county, max_facilities, history_limit, instances=self.instances
        )
        return LookupResponse.model_validate(_unsupported(_unknown_city(out)))

    def search_restaurants(
        self,
        query: str | None,
        city: str | None = None,
        address: str | None = None,
        jurisdiction: str | None = None,
        limit: int = 10,
    ) -> SearchResponse:
        query, city, address, county = (
            _clean(query),
            _clean(city),
            _clean(address),
            _county(jurisdiction),
        )
        if not query and not address:
            return _invalid(SearchResponse, "Give a name (query), an address, or both.")
        if not 1 <= limit <= core.LIMIT_MAX:
            return _invalid(SearchResponse, f"limit must be 1-{core.LIMIT_MAX}.")
        if county is None and city is None:
            county = "all"
        if county == "all" and not query:
            return _invalid(SearchResponse, "An address-only search needs a city or county.")
        out = core.search(query, city, address, county, limit, instances=self.instances)
        return SearchResponse.model_validate(_unsupported(_unknown_city(out)))

    def get_restaurant_health(self, restaurant_id: str, history_limit: int = 5) -> HealthResponse:
        if not 1 <= history_limit <= core.HISTORY_MAX:
            return _invalid(HealthResponse, f"history_limit must be 1-{core.HISTORY_MAX}.")
        out = core.health((restaurant_id or "").strip(), history_limit, instances=self.instances)
        return HealthResponse.model_validate(out)

    def get_data_coverage(self, jurisdiction: str | None = None) -> CoverageResponse:
        county = _county(jurisdiction) or "all"
        out = core.coverage(county, instances=self.instances)
        if county != "all" and out.get("status") != "unsupported_county":
            sources, warnings = out.pop("sources", []), out.pop("warnings", [])
            out = {
                "status": out.get("status", "ok"),
                "counties": {county: out},
                "sources": sources,
                "warnings": warnings,
            }
        out.pop("planned_or_web_only", None)
        return CoverageResponse.model_validate(_unsupported(out))

    def list_recent_problem_inspections(
        self,
        county: str | None = None,
        city: str | None = None,
        days: int = 7,
        include_passes: bool = False,
    ) -> RecentResponse:
        if not 1 <= days <= core.RECENT_MAX_DAYS:
            return _invalid(RecentResponse, f"days must be 1-{core.RECENT_MAX_DAYS}.")
        out = core.recent_window(
            _county(county),
            _clean(city),
            days,
            all_results=include_passes,
            instances=self.instances,
        )
        return RecentResponse.model_validate(out)
