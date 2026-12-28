"""Typed MCP outputs over the shared core's dict shapes (bayarea_health).

Every county returns the same core fields; county-specific extras (San Mateo readings,
Alameda placard notes, Contra Costa permit status, ...) pass through unchanged
(`extra="allow"`), so nothing the county publishes is dropped. Unknown values stay null.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Open(BaseModel):
    model_config = ConfigDict(extra="allow")


class Source(Open):
    dataset: str
    url: str
    retrieved_at: str
    cache_status: Literal["live", "cached", "stale"]


class Match(Open):
    """How a facility compares with the question. `different` anywhere means: confirm first."""

    name: Literal["same", "similar", "different", "not_given"]
    address: Literal["same", "similar", "different", "not_given"]
    unit: Literal["same", "different"] | None = None
    city: Literal["same", "different"] | None = None


class Restaurant(Open):
    restaurant_id: str = Field(description="Namespaced official ID; pass to get_restaurant_health.")
    county: str
    official_id: str
    name: str
    address: str | None = None
    city: str | None = None
    state: str | None = None
    postal_code: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    match: Match | None = None


class Violation(Open):
    code: str | None = None
    description: str | None = None
    critical: bool | None = None
    comment: str | None = None


class Inspection(Open):
    inspection_id: str | None = None
    date: str | None = Field(None, description="Inspection date, YYYY-MM-DD (day precision).")
    type: str | None = None
    result: Literal["pass", "conditional_pass", "closure", "unsatisfactory", "unknown"] = Field(
        "unknown",
        description="Outcome of this inspection. pass / conditional_pass / closure are green / "
        "yellow / red; unsatisfactory is not a yellow placard and only used around Seattle.",
    )
    score: float | None = Field(
        None, description="Numeric score, 100 is best; null where the county publishes none."
    )
    violations: list[Violation] | None = Field(
        None, description="null means unavailable; an empty list means no rows in the feed."
    )
    violations_complete: bool | None = Field(
        None,
        description="false: some violations are missing from the list; don't call it complete.",
    )
    critical_violation_count: int | None = None
    report_url: str | None = Field(None, description="Official per-inspection report, if any.")


class SourceLink(BaseModel):
    date: str | None = None
    kind: Literal[
        "official_pdf",
        "facility_page",
        "facility_map",
        "records_table",
        "portal_search",
        "portal",
    ] = Field(
        description="facility_map: the county's map at this business; HISTORY beside its name "
        "opens the visits, and an inactive permit is not on it. records_table: every published "
        "row of this business as a table."
    )
    url: str


SearchStatus = Literal[
    "partial",
    "ok",
    "ambiguous",
    "not_found",
    "invalid_argument",
    "unsupported_county",
    "unknown_city",
    "source_unavailable",
]
HealthStatus = Literal[
    "ok",
    "partial",
    "not_found",
    "no_inspections",
    "invalid_argument",
    "unsupported_county",
    "unknown_city",
    "source_unavailable",
]


MatchLevel = Literal["confirmed", "named", "address", "candidates", "none"]


class Base(Open):
    sources: list[Source] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    message: str | None = None


class SearchResponse(Base):
    status: SearchStatus
    county: str | None = Field(None, description='County searched, or "all".')
    match_level: MatchLevel | None = Field(
        None,
        description="confirmed: same name at the given address. named: same name, no address "
        "given. address: facilities at the address, no name given. candidates: something "
        "disagrees, so none of them is confirmed. none: nothing found.",
    )
    candidates: list[Restaurant] = Field(default_factory=list, description="Best match first.")
    has_more: bool = False
    where_to_look: str | None = Field(
        None, description="For unsupported places: where a person can look the records up."
    )


class HealthResponse(Base):
    status: HealthStatus
    restaurant: Restaurant | None = None
    inspections: list[Inspection] = Field(default_factory=list)
    latest: dict | None = Field(
        None,
        description="Newest visit, newest placard and newest score, each with its own date.",
    )
    has_more_history: bool = False
    source_links: list[SourceLink] = Field(
        default_factory=list, description="Most direct official link per inspection; cite these."
    )


class Facility(Open):
    status: str
    county: str | None = None
    restaurant: Restaurant | None = None
    inspections: list[Inspection] = Field(default_factory=list)
    latest: dict | None = Field(
        None,
        description="Newest visit, newest placard and newest score, each with its own date.",
    )
    has_more_history: bool = False
    source_links: list[SourceLink] = Field(default_factory=list)
    message: str | None = None


class LookupResponse(Base):
    status: Literal[
        "ok",
        "partial",
        "ambiguous",
        "not_found",
        "invalid_argument",
        "unsupported_county",
        "unknown_city",
        "source_unavailable",
    ]
    county: str | None = None
    match_level: MatchLevel | None = Field(
        None,
        description="confirmed: same name at the given address. named: same name, no address "
        "given. address: facilities at the address, no name given. candidates: something "
        "disagrees, so none of them is confirmed. none: nothing found.",
    )
    candidates: list[Restaurant] = Field(
        default_factory=list,
        description="Only when nothing agreed with everything given: possible facilities, history "
        "not fetched. Confirm one, then call get_restaurant_health.",
    )
    facility_count: int = 0
    has_more_facilities: bool = False
    facilities: list[Facility] = Field(default_factory=list)
    where_to_look: str | None = None


class CoverageResponse(Base):
    status: Literal["ok", "partial", "source_unavailable", "unsupported_county", "invalid_argument"]
    supported_counties: list[str] = Field(default_factory=list)
    counties: dict[str, dict] = Field(
        default_factory=dict, description="Per county: feed date, date range, portal, capabilities."
    )


class RecentItem(Open):
    county: str
    restaurant_id: str
    name: str | None = None
    address: str | None = None
    city: str | None = None
    postal_code: str | None = None
    date: str | None = None
    result: str


class RecentResponse(Base):
    status: Literal[
        "not_supported",
        "ok",
        "partial",
        "source_unavailable",
        "invalid_argument",
        "unsupported_county",
        "unknown_city",
    ]
    since: str | None = None
    until: str | None = None
    item_count: int = 0
    items: list[RecentItem] = Field(default_factory=list)
    counties: dict[str, dict] = Field(default_factory=dict)
