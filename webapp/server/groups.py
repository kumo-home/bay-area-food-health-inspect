"""Which King County permits belong to one place.

A supermarket holds a permit for each department, a company for each cafeteria and vending room, a stadium
for each stand. The map shows such a place once and lists its permits inside. Two permits belong together
when they share the point on the map AND something in their names says that one owner runs both: the same
registered name, the same host after an @, or the same chain. Neighbors in a mall share only the address.

The county inspects and rates every permit separately, so nothing here merges ratings or points.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from os.path import commonprefix

import kinds


def _word(pattern: str) -> re.Pattern:
    return re.compile(rf"(?<![A-Z0-9])(?:{pattern})(?![A-Z0-9])")


# Chains whose counters are registered under many names, such as SNOWFOX - FM608 inside a Fred Meyer.
STORES = {name: _word(p) for name, p in {
    "Safeway": "SAFEWAY", "Haggen": "HAGGEN", "QFC": "QFC", "Fred Meyer": r"FRED MEYERS?|FM ?#?\d+", "Costco": r"COSTCO|CLUB DEMONSTRATION\w*",
    "Whole Foods Market": "WHOLE FOODS?", "PCC": "PCC", "Metropolitan Market": r"METROPOLITAN(?: MARKET| #)", "H Mart": "H ?MART",
    "Albertsons": "ALBERTSON'?S?", "Uwajimaya": "UWAJIMAYA", "Town & Country Market": "TOWN (?:&|AND) COUNTRY", "Thriftway": "THRIFTWAY",
    "Walmart": "WAL-?MART", "Target": "TARGET", "WinCo": "WINCO", "99 Ranch Market": "99 RANCH|RANCH 99"}.items()}
COMPANIES = {name: _word(p) for name, p in {
    "Amazon": "AMAZON", "Microsoft": r"MICROSOFT|MS \d+|MSFT", "Google": "GOOGLE", "Meta": "META|FACEBOOK", "Boeing": "BOEING",
    "Expedia": "EXPEDIA", "Alaska Airlines": "ALASKA(?: AIRLINES)?", "T-Mobile": "T-?MOBILE(?! PARK)"}.items()}
# Contractors with stands in many places: their own name does not tell whose place it is.
CONTRACTORS = {"CANTEEN VENDING", "CANTEEN", "AFC SUSHI", "AFC ZENSHI", "SNOWFOX", "AVANTI MARKETS NW"}

# Departments, first match wins. The page translates the codes, see unitName() in src/lib/groups.ts.
DEPARTMENTS = [(code, _word(p)) for code, p in [
    ("fuel", r"FUEL\w*|GAS(?: STATION)?"), ("starbucks", "STARBUCKS"), ("sushi", "SUSHI|ZENSHI|SNOWFOX|KIKKA|HISSHO"), ("cutfruit", "SUPREME PRODUCE"),
    ("samples", r"CLUB DEMONSTRATION\w*"), ("meatfish", r"MEAT.*(?:SEA ?FOOD|FISH)|(?:SEA ?FOOD|FISH).*MEAT"), ("deli", r"DELI\w*|ROTISS\w*|PREP\w*"),
    ("bakery", r"BAKERY|BAKE ?SHOP"), ("meat", r"MEATS?|BUTCHER\w*"), ("fish", "SEA ?FOOD|FISH"), ("grocery", r"GROCERY|GROCERIES"), ("produce", "PRODUCE"),
    ("cheese", r"CHEESE|SPECIALTY"), ("coffee", r"COFFEE|ESPRESSO|EXPRESSO|TULLY'?S?"), ("court", r"FOOD COURT|PIZZA|FOOD SERVICE")]]
# Vending rooms are named after the contractor; the page has a word for them.
VENDING = _word(r"CANTEEN VENDING(?: SERVICES?)?|AVANTI MARKETS?(?: NW)?|VENN?DING(?: MACHINES?)?")
ENDING = re.compile(r"(?<!&) (?:INC|LLC|CO|CORP)$")
# Microsoft registers its cafeterias by building, with or without the MS.
BUILDING = re.compile(r"^(?:MS )?(BUILDING \d+)\b")
HOST = re.compile(r"(?:@| AT (?!THE\b)| INSIDE )\s*(.+)")
GUEST = re.compile(r"@\s*(.+)")  # ARENA AT SEATTLE CENTER is a name, CAFE MARIO @ NINTENDO is a guest.


def _clean(text: str) -> str:
    return " ".join(re.sub(r"[^A-Z0-9#&' ]", " ", text.upper().replace("’", "'")).split())


def _head(text: str) -> str:
    """The part before a separator: QFC #838 - DELI"""
    return ENDING.sub("", _clean(re.split(r"\s+-\s*|\s*-\s+|/|\(", text)[0]))


def _host(name: str, rule: re.Pattern = HOST) -> str:
    """Whose place it is: AVANTI MARKETS NW @ AMAZON BFI4, CANTEEN VENDING - KENWORTH"""
    m = rule.search(name) or re.match(r"CANTEEN VENDING\s*-\s*(.+)", name)
    return _clean(re.split(r"\s+-\s*|\(", m[1])[0]) if m else ""


def _keys(p: dict, large: set[str]) -> set[str]:
    """large: names that several counters at this address share"""
    name = p["name"].upper().replace("’", "'")
    host = _host(name)
    if p["mobile"]:
        # A food truck registered at its owner's restaurant is a place of its own. Carts of a stadium are not.
        return ({host} if host and not host[0].isdigit() and "COMMISSARY" not in host else set()) | ({_head(name)} & large)
    out = {ENDING.sub("", _clean(name)), host}
    if len(head := _head(name)) >= 4:
        out.add(head)
    if m := BUILDING.match(_clean(name)):
        out.add(m[1])
    full = p["title"].upper().replace("’", "'")
    out |= {f"chain {b}" for b, rule in (STORES | COMPANIES).items() if rule.search(full)}
    return out - CONTRACTORS - {""}


def _together(permits: list[dict]) -> list[list[dict]]:
    """Join permits that share any key, also through a third one."""
    parent = list(range(len(permits)))

    def root(i: int) -> int:
        while parent[i] != i:
            i = parent[i]
        return i

    heads = Counter(_head(p["name"].upper().replace("’", "'")) for p in permits if not p["mobile"])
    large = {name for name, n in heads.items() if n > 2}
    first: dict[str, int] = {}
    for i, p in enumerate(permits):
        for key in sorted(_keys(p, large)):
            parent[root(i)] = root(first.setdefault(key, i))
    out = defaultdict(list)
    for i, p in enumerate(permits):
        out[root(i)].append(p)
    return [g for g in out.values() if len(g) > 1]


def _spelled(name: str) -> str:
    """Finds the words of a cleaned name in what the county wrote, whatever stands between them."""
    return r"(?<![A-Z0-9])" + r"[^A-Z0-9#&'’]*".join(re.escape(w).replace("'", "['’]") for w in name.split()) + r"(?![A-Z0-9])"


def _name(group: list[dict], store: str | None) -> str:
    if store:
        numbers = Counter(n for p in group for n in re.findall(r"# ?0*(\d+)", p["title"]))
        return f"{store} #{numbers.most_common(1)[0][0]}" if numbers else store
    # The name most permits agree on. Not always the shortest: the county also writes BFI4 as BF14.
    names = [_host(p["name"].upper(), GUEST) or _head(p["name"]) or _clean(p["name"]) for p in group]
    top, times = Counter(names).most_common(1)[0]
    shared = " ".join(commonprefix([n.split() for n in names]))
    shared = re.sub(r" \d+$", "", shared)  # BOEING 4 out of BOEING 4-82 and BOEING 4-21
    return top if times * 2 > len(names) or len(shared) < 4 else shared


def _written(group: list[dict], name: str) -> str:
    """The name with the county's own punctuation: CO-OP, not CO OP"""
    return next((m[0] for p in group if (m := re.search(_spelled(name), p["name"], re.I))), name)


def _unit(p: dict, name: str, store: str | None, kind: str) -> str:
    """@code for a known department of a store or @vending and the rest, otherwise what the county wrote apart from the place's name."""
    if kind == kinds.MARKET:
        own = f"{p['unit']} {p['title']}".upper().replace("HOMER", "")
        if code := next((code for code, rule in DEPARTMENTS if rule.search(own if store else re.sub(_spelled(name), " ", own))), None):
            return f"@{code}"
    vending = VENDING.search(p["title"].upper())
    if store:
        return "@vending" if vending else ""
    rest = p["title"][: vending.start()] + p["title"][vending.end():] if vending else p["title"]
    rest = re.sub(_spelled(name), " ", rest, flags=re.I).replace("@", " ")
    rest = re.sub(r"^[\s\W]*(?:(?:INC|LLC|CORP|CO|MS(?=\s+-))\b[\s\W]*)+", "", rest)
    rest = re.sub(r"\(\s*\)", " ", rest)
    rest = re.sub(r"\s+", " ", rest)
    rest = re.sub(r"\s-(?:[\s,]+-)+\s", " - ", rest)
    rest = re.sub(r"^\((.*)\)$", r"\1", re.sub(r"^[^\w(#]+|(?:\bAT)?[\s\-,/@(:]+$", "", rest + " "))
    if rest.count("(") != rest.count(")"):
        rest = rest.replace("(", "").replace(")", "").strip()
    if vending:
        return f"@vending {rest}".strip()
    return rest if len(rest) > 1 else ""


def _shorter(units: list[str]) -> list[str]:
    """Drop what most of them start with: LEVY RESTAURANTS - 240 STAND"""
    heads = Counter(u.split(" - ")[0].upper() for u in units if " - " in u)
    top, times = heads.most_common(1)[0] if heads else ("", 0)
    return [u.split(" - ", 1)[1] if times > 2 and times * 2 > len(units) and u.upper().startswith(f"{top} - ") else u for u in units]


def _type(group: list[dict], store: str | None) -> str:
    if store:
        return kinds.MARKET
    # On a tie, a hotel with a shelf of groceries is still a hotel.
    order = [kinds.CANTEEN, kinds.LOUNGE, kinds.EAT, kinds.MARKET, kinds.CORNER, kinds.OTHER]
    n = Counter(p["type"] for p in group)
    return min(n, key=lambda k: (-n[k], order.index(k)))


def find(permits: list[dict]) -> tuple[list[list], dict[str, tuple[int, str]]]:
    """permits: id, spot (what they must share), name, unit (the permit's own label), title, type, mobile.

    Returns the places as [name, type] and, for each permit in one, its place and what to call it there.
    """
    spots = defaultdict(list)
    for p in sorted(permits, key=lambda p: p["id"]):
        if p["spot"]:
            spots[p["spot"]].append(p)
    places, member = [], {}
    found = [g for spot in spots.values() if len(spot) > 1 for g in _together(spot)]
    for group in sorted(found, key=lambda g: g[0]["id"]):  # Same order every time, so the list keeps its tag
        stores = Counter(b for p in group for b, rule in STORES.items() if rule.search(p["title"].upper()))
        store = stores.most_common(1)[0][0] if stores else None
        name = _name(group, store)
        kind = _type(group, store)
        for p, unit in zip(group, _shorter([_unit(p, name, store, kind) for p in group])):
            member[p["id"]] = (len(places), unit)
        places.append([name if store else _written(group, name), kind])
    return places, member
