"""Everything that differs between the maps this server answers for.

One server and one /api serve every region. County ids and restaurant id prefixes are unique across
regions, so most requests identify the region by themselves; the others send `region`.
The page has its own half in src/regions/. To add a region, see "加一个地区" in README.md.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import cached_property

import report
import timeline_restaurants as timeline
from bayarea_health import service
from bayarea_health.adapters import alameda, king, marin, san_francisco, san_mateo, santa_clara


@dataclass(frozen=True)
class Region:
    id: str  # Same key as service.REGIONS.
    path: str  # Where its page lives. Keep in sync with src/regions/list.ts and vercel.json.
    state: str
    state_name: str
    bounds: tuple[float, float, float, float]  # South, north, west, east. Coordinates outside are dropped.
    suggest_area: tuple[float, float, float, float]  # West, south, east, north for Esri address suggestions.
    notes: dict[str, str]  # Chinese note on each county's data, in display order. English is in src/lib/server-text.ts.
    portals: dict[str, str]
    directory: tuple[str, ...]  # Counties with a bulk facility list. Each needs a reader in finder.py.
    rated: bool = False  # Doors carry a rating: the map shows every shop, not only recent problems. See ratings.py.
    quadrants: bool = False  # 500 9TH AVE N and 500 9TH AVE S are different places.

    @property
    def counties(self) -> list[str]:
        """The counties on the map. The lookup core may know more in the same region."""
        return [c for c in service.REGIONS[self.id] if c in self.notes]

    @property
    def recent(self) -> list[str]:
        return [c for c in service.RECENT_IN[self.id] if c in self.notes]

    @cached_property
    def elsewhere(self) -> set[str]:
        """Cities of the region that only counties missing from the map cover."""
        return {city for c in service.REGIONS[self.id] for city in service.EVERY[c].cities} - set(self.cities)

    @cached_property
    def cities(self) -> dict[str, list[str]]:
        """A city on a county line belongs to several counties."""
        out: dict[str, list[str]] = {}
        for county in self.counties:
            for city in service.EVERY[county].cities:
                out.setdefault(city, []).append(county)
        return out

    @cached_property
    def city_names(self) -> list[str]:
        """Longest first, so SOUTH SAN FRANCISCO is tried before SAN FRANCISCO."""
        return sorted(self.cities, key=len, reverse=True)

    def contains(self, lat, lng) -> bool:
        south, north, west, east = self.bounds
        return lat is not None and lng is not None and south <= lat <= north and west <= lng <= east


_south, _north, _west, _east = timeline.REGIONS["bay"]
BAY = Region(
    id="bay_area",
    path="/sf-bay-area/",
    state="CA",
    state_name="California",
    bounds=(_south, _north, _west, _east),
    suggest_area=(_west, _south, _east, 38.35),
    # Keep estimates from estimate.py distinct from official scores.
    notes={
        "santa_clara": "唯一有百分制分数的县。牌色只看严重违规，和分数是两回事。只保留最近两年。",
        "san_francisco": "没有官方分数，只有通过 / 有条件通过 / 关停；≈ 是估算分。2025 年 7 月后公开记录明显变少，近期名单可能不全。",
        "san_mateo": "没有官方分数；≈ 是估算分。只能列出“最新结果仍是黄/红牌”的店，已复查通过的不会出现。",
        "marin": "没有官方分数；≈ 是按严重违规标记算的估算分。常缺现场描述。",
        "alameda": "没有分数，信息太少也不估算。只收录有违规的检查，所以查不到不代表没检查过。不含 Berkeley。",
        "contra_costa": "没有分数。县网站不允许批量查询，所以不列名单，只能在搜索栏或店的明细里一家一家查。",
    },
    portals={
        "santa_clara": santa_clara.PORTAL_URL,
        "san_francisco": san_francisco.PORTAL_URL,
        "san_mateo": san_mateo.PORTAL_URL,
        "marin": marin.PORTAL_URL,
        "alameda": alameda.PORTAL_URL,
        "contra_costa": report.CONTRA_COSTA_PORTAL,
    },
    directory=("santa_clara", "san_francisco", "marin", "alameda"),
)

SEATTLE = Region(
    id="seattle",
    path="/seattle/",
    state="WA",
    state_name="Washington",
    bounds=(47.05, 47.82, -122.6, -121.0),
    suggest_area=(-122.6, 47.05, -121.0, 47.82),
    notes={
        "king": "只收录 King County（西雅图、Bellevue、Redmond 等），不含 Everett、Tacoma 和 Bremerton 所在的县。颜色是门口贴的评级，"
                "由县里按最近几次例行检查评定；超市、学校等没有评级。县里只公开扣了多少分，不公开检查员写的内容。"
                "公开数据还会漏掉一些关门，原因要到县里的关门名单看。",
    },
    portals={"king": king.PORTAL_URL},
    directory=("king",),
    rated=True,
    quadrants=True,
)

# Only regions listed here are answered; ids from any other county are refused.
REGIONS = {r.id: r for r in (BAY, SEATTLE)}
DEFAULT = BAY  # For pages from before `region` was sent, and for the old links at the site root.

ADAPTERS = {c: service.EVERY[c] for r in REGIONS.values() for c in r.counties}
RECENT = [c for r in REGIONS.values() for c in r.recent]
ARCHIVE = [c for r in REGIONS.values() if not r.rated for c in r.recent]  # A rated county's snapshot already goes back a year.
DIRECTORY = [c for r in REGIONS.values() for c in r.directory]
_COUNTY_OF_PREFIX = {a.id_prefix: c for c, a in ADAPTERS.items()}


def of_county(county: str) -> Region:
    return next(r for r in REGIONS.values() if county in r.counties)


def county_of_id(restaurant_id: str) -> str:
    """'scc:PR0300002' -> 'santa_clara', or '' for an unknown prefix."""
    return _COUNTY_OF_PREFIX.get(restaurant_id.partition(":")[0], "")
