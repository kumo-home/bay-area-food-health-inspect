"""Is a registered facility the place the user means? Pure text rules, no network.

Signs, Google and county registrations rarely agree letter for letter: "112 South B Street" is
"112 S B ST", "Seapot Hot Pot & Bar" is SEAPOT, "Haidilao" is HAI DI LAO. `service.find` asks the
county a broad question and uses these rules to keep, rank and label the answers.
"""

from __future__ import annotations

import re
import unicodedata
from difflib import SequenceMatcher
from typing import NamedTuple

SAME = 0.9  # good enough on the name alone
CLOSE = 0.75  # worth offering from another address
SIMILAR = 0.6  # good enough only when the address agrees too

# ---------- addresses ----------

SUFFIX = {
    "STREET": "ST", "STR": "ST", "AVENUE": "AV", "AVE": "AV", "ROAD": "RD", "BOULEVARD": "BL", "BLVD": "BL",
    "BLV": "BL", "DRIVE": "DR", "LANE": "LN", "COURT": "CT", "PLACE": "PL", "PARKWAY": "PKWY", "PKY": "PKWY",
    "PY": "PKWY", "EXPRESSWAY": "EX", "EXPWY": "EX", "EXPY": "EX", "EXP": "EX", "HIGHWAY": "HWY", "HY": "HWY",
    "CIRCLE": "CIR", "CR": "CIR", "CI": "CIR", "CL": "CIR", "SQUARE": "SQ", "TERRACE": "TER", "PLAZA": "PZ", "PLZ": "PZ",
    "WAY": "WY", "CENTER": "CTR", "ALLEY": "AL", "ALY": "AL",
}
SUFFIXES = set(SUFFIX.values())
WAYS = {"NORTH": "N", "SOUTH": "S", "EAST": "E", "WEST": "W"}
# Seattle: 2746 NE 45th St, 500 9th Ave N. Only for counties that say so, because in the Bay Area a
# letter after the street is a unit.
QUADRANTS = {**WAYS, "NORTHEAST": "NE", "NORTHWEST": "NW", "SOUTHEAST": "SE", "SOUTHWEST": "SW"}
AFTER_STREET = re.compile(r"(?<=\w)\s+(?:N|S|E|W|NE|NW|SE|SW)\b\.?(?=\s*(?:$|,|#|(?:STE|SUITE|UNIT|APT|SPC|SPACE|BLDG|FL)\b))")
ORDINALS = {
    w: f"{n}{'ST' if n == 1 else 'ND' if n == 2 else 'RD' if n == 3 else 'TH'}"
    for n, w in enumerate("FIRST SECOND THIRD FOURTH FIFTH SIXTH SEVENTH EIGHTH NINTH TENTH ELEVENTH TWELFTH".split(), 1)
}
# One highway, many spellings: STATE ROUTE 1, CA-1, Highway 1.
ROUTE = re.compile(
    r"^(\s*\d+[A-Z]?\s+)(?:CA|SR|STATE (?:ROUTE|RTE|HIGHWAY|HWY)|HIGHWAY|HWY|ROUTE|RTE)[\s-]*(\d{1,3})\b"
)
UNIT_WORDS = r"STE|SUITE|UNIT|APT|SPC|SPACE|BLDG|KIOSK|RM|FL"
UNIT_TAIL = re.compile(rf"(#|\b({UNIT_WORDS})\b).*$")


class Street(NamedTuple):
    number: str
    way: str  # N / S / E / W, or "" when not written
    core: str  # the street's own name
    suffix: str


def street_part(address: str) -> str:
    """The segment that starts with a house number: Google may put a mall's name first
    ("De Anza Shopping Center, 1183 S De Anza Blvd")."""
    parts = [p.strip() for p in (address or "").split(",")]
    return next((p for p in parts if re.match(r"\d", p)), parts[0])


def street(address: str, quadrants: bool = False) -> Street | None:
    """'10123 North Wolfe Road #2' -> ('10123', 'N', 'WOLFE', 'RD'). None without a house number."""
    text = UNIT_TAIL.sub("", street_part(address).upper())
    text = re.sub(r"^(\s*\d+)\s*-\s*\d+\b", r"\1", text)  # 101-105 MAIN ST
    text = ROUTE.sub(r"\1HWY \2", text)
    m = re.match(r"\s*0*(\d+)[A-Z]?\s+(.*)", text)
    if not m:
        return None
    words = [ORDINALS.get(w, re.sub(r"^0+(?=\d)", "", w)) for w in re.findall(r"[A-Z0-9]+", re.sub(r"['’`]", "", m[2]))]
    ways = QUADRANTS if quadrants else WAYS
    words = [SUFFIX.get(w, ways.get(w, w)) for w in words]
    if not words:
        return None
    way = ""
    # In "S B ST" the B is the street's name; in "E ST" so is the E.
    if len(words) > 1 and words[0] in ways.values() and words[1] not in SUFFIXES:
        way, words = words[0], words[1:]
    if quadrants and not way and len(words) > 1 and words[-1] in ways.values():
        way, words = words[-1], words[:-1]
    if len(words) > 1 and words[0] == "THE":
        words = words[1:]
    end = next((i for i, w in enumerate(words) if i and w in SUFFIXES), len(words))
    return Street(m[1], way, " ".join(words[:end]), words[end] if end < len(words) else "")


def street_word(address: Street) -> str | None:
    """The one word to ask a county's street search for: WOLFE, 196TH, 99 of HWY 99."""
    return next((w for w in address.core.split() if len(w) > 1 and w not in SUFFIXES), None)


def _unit_like(word: str) -> bool:
    return bool(re.fullmatch(r"[A-Z]?\d+[A-Z]?|[A-Z]", word))


def same_road(typed: Street, official: Street) -> bool:
    """Same street, whatever the number. Direction and suffix count only when both sides have them."""
    if typed.way and official.way and typed.way != official.way:
        return False
    if typed.suffix and official.suffix and typed.suffix != official.suffix:
        return False
    a, b = typed.core.split(), official.core.split()
    if "".join(a) == "".join(b):  # O'FARRELL / O FARRELL
        return True
    short, long = sorted((a, b), key=len)
    if long[: len(short)] == short and all(map(_unit_like, long[len(short):])):
        return True  # an unmarked unit: 1929 BROADWAY A
    mine = "".join(a)
    return not typed.suffix and len(mine) >= 4 and "".join(b).startswith(mine)


def same_street(typed: Street, official: Street) -> bool:
    return typed.number == official.number and same_road(typed, official)


def short_number(typed: Street, official: Street) -> bool:
    """Google sometimes drops the first digit (855 for 2855 Stevens Creek)."""
    return (len(typed.number) >= 3 and len(official.number) == len(typed.number) + 1
            and official.number.endswith(typed.number) and same_road(typed, official))


def unit(address: str, quadrants: bool = False) -> str:
    if quadrants:
        address = AFTER_STREET.sub("", (address or "").upper())
    text = street_part(address).upper() if re.search(r"#|\d", street_part(address)) else ""
    rest = (address or "").upper()
    m = re.search(rf"(?:#|\b(?:{UNIT_WORDS})\b\.?)\s*#?\s*([A-Z]?-?\d+[A-Z]?|[A-Z])\b", rest)
    if m:
        return m.group(1).replace("-", "").lstrip("0")
    m = re.search(r"\b(?:RD|ROAD|ST|STREET|AVE?|AVENUE|BLVD?|REAL|DR|DRIVE|WAY|WY|EXPY|LN|PKWY)\.?\s+([A-Z]\d*|\d+[A-Z]?)$", text.strip())
    return m.group(1).lstrip("0") if m else ""


# ---------- names ----------

# Two names that share only these words are not the same place.
GENERIC = set("""THE A AN AND OF AT BY IN ON DE LA EL RESTAURANT RISTORANTE RESTAURANTE CAFE COFFEE TEA BAR GRILL KITCHEN HOUSE
BAKERY PIZZA PIZZERIA BURGER BURGERS SUSHI RAMEN NOODLE NOODLES PHO BBQ BREAKFAST LUNCH DINNER BRUNCH FOOD FOODS CUISINE
EATERY BISTRO DELI MARKET SHOP STORE COMPANY CO INC LLC CORP HOT POT HOTPOT SEAFOOD CHICKEN DUMPLING DUMPLINGS GARDEN EXPRESS
CHINESE JAPANESE KOREAN THAI VIETNAMESE INDIAN MEXICAN ITALIAN AMERICAN ASIAN NEW ORIGINAL USA CALIFORNIA""".split())
# The part of GENERIC that says nothing about the food: "ROLLATI LLC" can still be "Rollati Ristorante".
FILLER = set("""THE A AN AND OF AT BY IN ON DE LA EL RESTAURANT RISTORANTE RESTAURANTE CAFE BAR GRILL KITCHEN HOUSE FOOD FOODS
CUISINE EATERY BISTRO SHOP STORE COMPANY CO INC LLC CORP NEW ORIGINAL USA CALIFORNIA""".split())
# Where a branch is, not what it is called.
MALLS = re.compile(r"\b(?:WESTFIELD\s+)?VALLEY FAIR\b|\bWESTFIELD\b|\bGREAT MALL\b|\bSANTANA ROW\b|\bSTANFORD SHOPPING CENTER\b"
                   r"|\bSTONESTOWN(?: GALLERIA)?\b|\bSERRAMONTE(?: CENTER)?\b|\bSTONERIDGE(?: MALL)?\b|\bHILLSDALE SHOPPING CENTER\b")
SIDE_ROOM = re.compile(r"\bSTORAGE\b|\bWAREHOUSE\b|\bREMOTE\b|\bEMPLOYEE\b|\bBREAK ?ROOM\b|\bCOMMISSARY\b", re.I)
NOT_FOOD = re.compile(r"TOBACCO|MASSAGE|LAUNDR|TATTOO|KENNEL|\bPET\b|SWIMMING", re.I)


def fold(text: str) -> str:
    """Upper-case ASCII without accents or apostrophes: Läderach -> LADERACH, Peet’s -> PEETS."""
    text = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode().upper()
    return " ".join(re.findall(r"[A-Z0-9]+", re.sub(r"['`]", "", text)))


def words(text: str) -> list[str]:
    return fold(text).split()


def distinctive(name: str, city: str = "") -> list[str]:
    text = MALLS.sub(" ", fold(re.sub(r"#\s*[A-Z]?-?\d+", " ", name or "", flags=re.I)))
    drop = GENERIC | set(words(city))
    return [w for w in text.split() if w not in drop and w not in ("S", "N")]


def _other_dish(mine: list[str], theirs: list[str], whole: list[str], full: list[str]) -> bool:
    """True when the registered name shares only its first word with the typed one and then names a
    different dish or cuisine: "Little Festive Lobby Bar" is not LITTLE THAI RESTAURANT."""
    if len(theirs) != 1 or len(mine) < 2 or mine[0] != theirs[0]:
        return False
    return bool({w for w in full if not w.isdigit()} - FILLER - {theirs[0], *whole})


def name_score(name: str, official: str, city: str = "") -> float:
    """0-1 over the distinctive words. SAME and above stands alone; SIMILAR needs the address."""
    host = None if "@" in (name or "") else re.search(r"@\s*(.+)$", official or "")
    if host and name_score(name, official[: host.start()], city) < SIMILAR <= name_score(name, host.group(1), city):
        return 0.5  # "AFC SUSHI @ SAFEWAY" is a counter inside Safeway, not Safeway
    mine, theirs = distinctive(name, city), distinctive(official, city)
    whole, full = words(name), words(official)
    if whole and set(whole) <= set(full):
        # "The Kitchen" is inside too many names to stand alone.
        return 1.0 if len(whole) == len(full) else 0.98 if mine else 0.8
    if not mine or not theirs:
        # All generic ("The Kitchen"): only a near-identical name counts.
        return 1.0 if whole and "".join(whole) == "".join(full) else 0.0
    a, b = "".join(mine), "".join(theirs)
    if a == b:
        return 0.97
    short, long = sorted((mine, theirs), key=lambda w: len("".join(w)))
    head = "".join(short)
    if long[: len(short)] == short and len(head) >= 4 or len(head) >= 6 and "".join(long).startswith(head):
        # 0.8 is offered as a candidate, never taken for the same place on the name alone.
        return 0.8 if _other_dish(mine, theirs, whole, full) else 0.95
    # Long words may differ by a letter or two (THALAPPAKATTI / THALAPAKATTI).
    common = [w for w in mine if len(w) > 2 and any(
        w == t or (min(len(w), len(t)) >= 6 and SequenceMatcher(None, w, t).ratio() >= 0.85) for t in theirs)]
    ratio = SequenceMatcher(None, a, b).ratio()
    if common:
        return min(0.89, max(SIMILAR if len(common) * 2 >= min(len(mine), len(theirs)) else 0.4, ratio))
    return min(0.89, ratio) if ratio >= 0.8 else 0.0


def _query_word(word: str) -> str:
    if re.fullmatch(r"\d+[A-Z]", word):
        return word[:-1]  # 85°C
    # The county may write HUCKLEBERRY'S or MCDONALD'S; without the last S both spellings match.
    return word[:-1] if len(word) > 4 and word.endswith("S") else word


def name_queries(name: str, city: str = "") -> list[str]:
    """What to ask the county, precise first. Every word must occur in the registered name, so
    later queries use the start of one word and leave the judging to name_score."""
    own = distinctive(name, city) or [w for w in words(name) if w not in ("S", "N")]
    if not own:
        return []
    out = [" ".join(_query_word(w) for w in own[:2])]
    key = max(own, key=len)
    if len(own) > 1 or len(key) > 5:
        out.append(key[:5] if len(key) >= 7 else _query_word(key))
    if len("".join(own)) >= 6:
        out.append(own[0][:3])  # HAIDILAO / HAI DI LAO
    return list(dict.fromkeys(q for q in out if len(q.replace(" ", "")) >= 2))
