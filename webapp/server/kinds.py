"""What sort of place holds a King County food permit: somewhere to eat, a cafeteria, an airport lounge,
a convenience store, a supermarket or something else.

The county's `classification` settles schools and food stores, but it files company cafeterias, 7-Eleven
and supermarket counters under general food service. Names and the federal list of stores that accept
SNAP (king-stores.json, made by tools/build_stores.py) tell those apart. Each answer says where it came
from, because a name can mislead.
"""

from __future__ import annotations

import json
import re
from difflib import SequenceMatcher
from functools import lru_cache
from pathlib import Path

import finder

FILE = Path(__file__).with_name("king-stores.json")
EAT, CANTEEN, LOUNGE, CORNER, MARKET, OTHER = "eat", "canteen", "lounge", "corner", "market", "other"
COUNTY, NAME, SNAP = "county", "name", "snap"

# `classification` starts with one of these; some values are cut short or misspelled.
OFFICIAL = {"SCHOOL": CANTEEN, "NONPROFIT": CANTEEN, "DFDO": CANTEEN, "GROCERY": MARKET, "MEAT": MARKET, "BAKERY": EAT, "MOBILE": EAT,
            "GENERAL": EAT, "LIMITED": EAT, "CATERING": OTHER, "COMMISSARY": OTHER, "BED AND": OTHER}


def _any(*words: str) -> re.Pattern:
    return re.compile(rf"(?<![A-Z0-9])(?:{'|'.join(words)})(?![A-Z0-9])")


VENDING = _any(r"VENN?DING", r"MICRO ?-?MARKETS?", "AVANTI MARKETS?", r"CLUB DEMONSTRATION\w*")
# The caterers and sponsors below also run stadiums, concert halls and shops that are open to everyone.
VENUE = _any("SODEXO LIVE", r"(?:T-?MOBILE|LUMEN|AMAZON) (?:PARK|FIELD)", "STADIUM", "ARENA", "BENAROYA", r"CONV\w*", "AMAZON (?:GO|FRESH)", "BOEING FIELD", "MUSEUM")
CATERER = _any(r"BON APP?ETIT(?! BAKERY)", "BAMCO", "GUCKENHEIMER", "SODEXO", "ARAMARK", "COMPASS GROUP", "EUREST", "CANTEEN(?= (?:@|AT))", "FLIK")
OFFICE = _any("GOOGLE", r"META(?! L)", "FACEBOOK", "LINKEDIN", "AMAZON", "MICROSOFT", "MSFT", r"T-?MOBILE", "BOEING", "EXPEDIA", "SALESFORCE", "NVIDIA", "SPACEX", "TIKTOK", "OPENAI", "NINTENDO",
              r"EMPLOYEE\w*", r"STAFF (?:CAFE|DINING|KITCHEN)\w*", r"MICRO ?-?KITCHENS?", r"(?<!^THE )BREAK ?ROOMS?")
# Microsoft registers its cafeterias by building number only.
BUILDING = re.compile(r"^(?:MS |REDMOND TOWN CENTER )?BUILDING \d+\b")
SCHOOL = _any("SCHOOLS?", "ELEMENTARY", "ELEM", "PRESCHOOL", "MONTESSORI", "HEAD START", r"(?:DAY|CHILD) ?CARE", "EARLY LEARNING", "ECEAP", "ACADEMY", "MIDDLE SCHOOL")
CARE = _any("HOSPITAL", "MEDICAL CENTER", "NURSING", "ASSISTED LIVING", r"SENIORS?", "RETIREMENT", "CHURCH", "YMCA", "COMMUNITY CENTER", "SALVATION ARMY",
            "SHELTER", "JAIL", r"CORRECTIONAL\w*", "FOOD BANK")
SUPER = _any(r"SUPER ?MARKETS?", "SUPERMERCADO", "SAFEWAY", "COSTCO", "WHOLE FOODS", "TRADER JOE'?S", "GROCERY OUTLET", "SPROUTS", r"(?:99 RANCH|RANCH 99)",
             "H ?MART", "T&T", "UWAJIMAYA", "QFC", "FRED MEYER", "PCC", "PUGET CONSUMERS", "WINCO", "ALBERTSONS?", "TOWN (?:&|AND) COUNTRY MARKETS?", r"WAL-?MART", "TARGET",
             "AMAZON FRESH", "HAGGEN", "METROPOLITAN MARKET", "ISLAND PACIFIC", "SEAFOOD CITY", "THRIFTWAY", "RED APPLE", "IGA", "SAAR'?S?", "CHEF'?S'? ?STORE")
CORNER_SHOP = _any(r"7 ?-? ?ELEVEN", "CIRCLE K", r"AM ?/? ?PM", "CHEVRON", "SHELL", "ARCO", "(?<!#)76", "TEXACO", "EXXON", r"GAS(?: STATION|OLINE)?", "PETROLEUM",
                   r"MINI ?-?MARTS?", r"FOOD ?MARTS?", r"(?:QUIK|QUICK) STOP", "LIQUORS?", "SMOKE SHOP", "CONVENIENCE", "JACKSONS(?: FOOD STORES?)?", "EXTRA ?MILE", "TRUCK STOP")
STORE = _any(r"GROCER\w*", "PRODUCE", r"SUPER ?SAVER", r"MARKETS?", "MARKETPLACE", "MERCADO", "CARNICERIA", r"BUTCHER\w*", "TIENDA", "BAZAA?R")
SHOP = _any("WALGREENS?", "CVS", "RITE AID", "BARTELL(?: DRUGS?)?", "PHARMACY", "DOLLAR (?:TREE|GENERAL)", "ROSS DRESS FOR LESS", "MARSHALLS", r"T\.?J\.? ?MAXX",
            "HOME ?GOODS", "WORLD MARKET", "TOTAL WINE", "BEST BUY", "HOME DEPOT", "LOWE'?S", "STAPLES", "PETCO", "DAISO", r"BARNES (?:&|AND) NOBLE",
            r"CINEMAS?", "CINEMARK", "REGAL(?= [A-Z])", r"THEAT(?:ER|RE)S?")
# Words that mean a meal, whatever else the name says: UNIVERSITY MARKET DELI, CHURCH'S CHICKEN.
MEAL = _any(r"RESTAURANTE?S?", "CAFE", "CAFFE", "COFFEE", "ESPRESSO", r"GRILLE?", "PIZZA", "PIZZERIA", "KITCHEN", "SUSHI", "BBQ", "TAQUERIA", "TERIYAKI", "PHO", r"NOODLES?",
            "RAMEN", "BISTRO", "DINER", "DELI", "DELICATESSEN", "BAKERY", "TEA", "JUICE", "BAR", "PUB", "EATERY", "CHICKEN", "BURGERS?", "TACOS?", "STARBUCKS", "BREWERY", "TAPROOM", "BARBE[CQ]UE", "TABLE", "IN THE MARKET")

# Sea-Tac Airport has a postal code of its own, while its addresses come in many spellings.
AIRPORT = "98158"
# Names of the lounges themselves, or an airline or card with LOUNGE. A bare LOUNGE may be a bar open to everyone, such as REL'LISH BURGER LOUNGE.
AIR_LOUNGE = _any("BOARD ROOM", "CENTURION", "SKY CLUB", "UNITED CLUB", "ADMIRALS CLUB", "CLUB AT SEA",
                  r"(?:AIR|AIRLINES?|AIRWAYS|DELTA ONE|LUFTHANSA|EMIRATES|CHASE|SAPPHIRE|CAPITAL ONE|PRIORITY PASS)(?: \w+)? LOUNGE")

FEDERAL = {"C": CORNER, "M": MARKET}


def _by_name(name: str) -> str | None:
    if VENDING.search(name):
        return OTHER
    if SUPER.search(name):
        return MARKET  # Counters and coffee stands inside belong to it as well.
    if not VENUE.search(name) and not CORNER_SHOP.search(name) and (CATERER.search(name) or OFFICE.search(name) or BUILDING.search(name)):
        return CANTEEN
    if CORNER_SHOP.search(name):
        return CORNER
    if SCHOOL.search(name) and not re.search("COOKING SCHOOL|MCMENAMINS", name) or CARE.search(name) and not re.search(r"CHURCH'S|CHURCH ST", name):
        return CANTEEN
    if SHOP.search(name):
        return OTHER
    return MARKET if STORE.search(name) and not MEAL.search(name) else None


GENERIC = {"THE", "INC", "LLC", "CO", "CORP", "STORE", "STORES", "SHOP", "AND", "OF"}


def _words(name: str) -> list[str]:
    """Without store numbers, which the two lists write differently."""
    return [w for w in re.findall(r"[A-Z0-9]+", re.sub(r"['’.]", "", name.upper())) if w not in GENERIC and not re.fullmatch(r"\d{2,}[A-Z]?", w)]


def same_store(a: str, b: str) -> bool:
    x, y = _words(a), _words(b)
    if not x or not y:
        return False
    short = min(set(x), set(y), key=len)
    return (short <= set(x) & set(y) and len("".join(short)) > 4) or SequenceMatcher(None, "".join(x), "".join(y)).ratio() >= 0.8


def key(address: str) -> str:
    s = finder.street(address, True)
    return f"{s.number} {s.core}" if s else ""


@lru_cache(maxsize=1)
def _stores() -> dict[str, dict[str, list]]:
    return json.loads(FILE.read_text(encoding="utf-8"))


def _federal(name: str, address: str, code: str) -> str | None:
    if not (area := _stores().get((code or "")[:5])):
        return None
    found = {kind for store, kind in area.get(key(address), []) if same_store(name, store)}
    return FEDERAL.get(found.pop()) if len(found) == 1 else None


def kind_of(name: str, classification: str | None, address: str = "", code: str = "", title: str = "") -> tuple[str, str]:
    """The kind and what it rests on: the county's own class, the name, or the federal list.

    `title` is the name with the label of the single permit, such as SUPER SAVER FOODS - DELI or W SEATTLE
    HOTEL - EMPLOYEE CAFETERIA. The deli stays part of the store, but the label can reveal a cafeteria.
    """
    if (code or "")[:5] == AIRPORT and AIR_LOUNGE.search(f"{name} {title}".upper()):  # Before the caterers, who run some of them
        return LOUNGE, NAME
    first = _kind(name, classification, address, code)
    if not title or title == name or VENUE.search(name.upper()):
        return first
    second = _kind(title, classification, address, code)
    if second[0] == CANTEEN:
        return second
    # MARKET alone is also what hotels and campuses call a snack counter, so only a known store counts here.
    store = second[0] == MARKET and (SUPER.search(title.upper()) or second[1] == "snap")
    return second if first[0] == EAT and store else first


def _kind(name: str, classification: str | None, address: str, code: str) -> tuple[str, str]:
    name = " ".join((name or "").upper().replace("’", "'").split())
    text = (classification or "").upper()
    official = next((k for start, k in OFFICIAL.items() if text.startswith(start)), None)
    if official == CANTEEN or text.startswith("MOBILE"):
        return official, COUNTY
    named = _by_name(name)
    # The federal list tells a corner shop from a grocer. It has no say on cafeterias and drugstores.
    listed = None if named in (CANTEEN, OTHER) else _federal(name, address, code)
    if listed and not (listed == MARKET and not named and official == EAT and MEAL.search(name)):  # A bakery or deli that takes SNAP
        return listed, COUNTY if listed == official else SNAP
    if named:
        return named, COUNTY if named == official else NAME
    return official or EAT, COUNTY
