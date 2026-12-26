"""Geographic registry shared by the CLI, regional MCPs and map."""

from __future__ import annotations

import re

from . import match
from .adapters import REGIONS, UNSUPPORTED, UNSUPPORTED_CITIES, load_all
from .common import response

EVERY = load_all(list(dict.fromkeys(c for group in REGIONS.values() for c in group)))
ADAPTERS = {c: EVERY[c] for c in REGIONS["bay_area"]}
RECENT_IN = {r: [c for c in group if hasattr(EVERY[c], "recent")] for r, group in REGIONS.items()}
RECENT_COUNTIES = RECENT_IN["bay_area"]
STATES = {c: getattr(adapter, "state", "CA") for c, adapter in EVERY.items()}
US_STATES = set("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT "
                "NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split())
STREET_WORDS = {"NE", "CT"}  # Northeast and Court, as well as Nebraska and Connecticut
CITY_INDEX: dict[str, list[str]] = {}
for county, adapter in EVERY.items():
    for city in adapter.cities:
        CITY_INDEX.setdefault(city, []).append(county)

CITY_ALIASES = {
    "S SAN FRANCISCO": "SOUTH SAN FRANCISCO", "SO SAN FRANCISCO": "SOUTH SAN FRANCISCO",
    "SOUTH SF": "SOUTH SAN FRANCISCO", "SSF": "SOUTH SAN FRANCISCO", "MT VIEW": "MOUNTAIN VIEW",
    "MTN VIEW": "MOUNTAIN VIEW", "REDWOOD SHORES": "REDWOOD CITY", "E PALO ALTO": "EAST PALO ALTO",
    "SEA TAC": "SEATAC", "VASHON ISLAND": "VASHON", "WEST SEATTLE": "SEATTLE",
}


# ---------- routing ----------


def counties() -> dict:
    return response(
        "ok",
        supported={c: a.display_name for c, a in EVERY.items()},
        planned_or_web_only=UNSUPPORTED,
    )


def city_key(city: str) -> str:
    """'San José, CA 95112' -> 'SAN JOSE'."""
    key = re.sub(r"(?<=\w)\s+(?:CA|CALIFORNIA|WA|WASHINGTON)?\s*(?:\d{5}(?: \d{4})?)?\s*(?:USA)?$", "", match.fold(city))
    return CITY_ALIASES.get(key, key)


def state_of(text: str | None) -> str | None:
    """'Auburn, CA 95603' -> 'CA'. Recognize other postal states too, so they cannot silently match a local city."""
    m = re.search(r"\b([A-Z]{2}|CALIFORNIA|WASHINGTON)(?: \d{5}(?: \d{4})?)?(?: USA)?$", match.fold(text or ""))
    if not m:
        return None
    code = {"CALIFORNIA": "CA", "WASHINGTON": "WA"}.get(m[1], m[1])
    return code if code in US_STATES else None


def address_state(address: str) -> str | None:
    """state_of for a full address, where the last letters can belong to the street or the unit:
    '5508 35th Ave NE 98105' is in Seattle, not in Nebraska."""
    state = state_of(address)
    if state is None or state in STATES.values():
        return state
    key = match.fold(address)
    if re.search(rf"\b(?:UNIT|STE|SUITE|APT|SPC|SPACE|BLDG|RM|ROOM) {state}\b", key):
        return None
    postal = re.search(r"\b(\d{5})(?: \d{4})?(?: USA)?$", key)
    if postal:  # A California or Washington ZIP outweighs the letters before it.
        return None if "900" <= postal[1][:3] <= "961" or "980" <= postal[1][:3] <= "994" else state
    parts = [p.strip() for p in address.split(",") if p.strip()]
    street = match.street_part(address)
    in_street = parts[-1] == street or (match.fold(parts[-1]) == state and parts[-2:-1] == [street])
    return None if state in STREET_WORDS and in_street else state


def split_address(address: str | None) -> tuple[str | None, str | None]:
    """(street, city) of a pasted full address: '112 S B St, San Mateo, CA 94401'. The city is
    None unless it is a known city after a comma, so a street called Fremont is safe."""
    if not address:
        return None, None
    street = match.street_part(address)
    after = [p.strip() for p in address.split(",")]
    after = after[after.index(street) + 1:] if street in after else []
    state = address_state(address) if after else None
    for part in after:
        if route_city(part, state)["status"] in ("ok", "unsupported_county"):
            return address, city_key(part)
    return address, None


def route_city(city: str | None, state: str | None = None) -> dict:
    """The county of a city. A written state must agree: Auburn, CA is not Auburn, WA."""
    if not city:
        return response("invalid_argument", message="Give --city.")
    key = city_key(city)
    state = state or state_of(city)
    targets = [c for c in CITY_INDEX.get(key, ()) if state in (None, STATES[c])]
    if targets:
        if len({STATES[c] for c in targets}) > 1:
            return response("unknown_city", city=city, message="Specify the state for this city.")
        return response("ok", city=city, county=targets[0], counties=targets, supported=True)
    for county, cities in UNSUPPORTED_CITIES.items():
        if key in cities and state in (None, "CA"):
            return response(
                "unsupported_county",
                city=city,
                county=county,
                supported=False,
                where_to_look=UNSUPPORTED.get(county),
            )
    return response(
        "unknown_city",
        city=city,
        message="City not in the routing table; check references/counties.md or ask the user.",
    )


def location(city: str | None, address: str | None, county: str | None) -> tuple[dict | None, dict | None]:
    """Resolve explicit and pasted locations together, before contacting a county."""
    _, inside = split_address(address)
    # Without a comma, require a ZIP to distinguish a postal suffix from a street direction.
    has_region = address and ("," in address or re.search(r"\b\d{5}(?:-\d{4})?\s*$", address))
    state = address_state(address) if has_region else None
    if city and state and state_of(city) not in (None, state):
        return None, response("invalid_argument", message="The city and address specify different states.")
    state = state or state_of(city)
    if city and inside and city_key(city) != inside:
        return None, response("invalid_argument", message="The city and address disagree.")
    city = city or inside
    if state and (state not in STATES.values() or (county in STATES and STATES[county] != state)):
        return None, response("unsupported_county", message="The address is outside the requested area.")
    if not city and state and county in STATES:
        return None, None  # The county was given and is in the stated state.
    if not city and state:
        return None, response("unknown_city", message="Give a supported city in the stated state.")
    if not city:
        return None, None
    route = route_city(city, state)
    if route["status"] == "ok":
        if county in STATES and county not in route["counties"]:
            return None, response("invalid_argument", message="The county and city disagree.")
        return route, None
    if county in STATES and route["status"] == "unknown_city" and city_key(city) not in CITY_INDEX:
        return None, None  # An explicit county can disambiguate an unlisted locality.
    return None, route
