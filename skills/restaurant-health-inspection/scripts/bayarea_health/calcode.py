"""California Retail Food Code (CalCode, Health & Safety Code) sections -> the numbered item
on California's standard food inspection report (CCDEH format, items 1-49, used by most
counties; San Mateo writes "#23", Santa Clara uses K01-K58 with similar topics).

Items 1-23 are "risk factors / public health interventions" (the kind that can be marked
major); 24-49 are "good retail practices". Source: the code summary printed on the back of
the standard report form (e.g. Sonoma County "Food Facility Inspection Report" form A),
checked 2026-12-18. Mapping a code to an item is a lookup aid, not the inspector's wording.
"""

from __future__ import annotations

import re

# (item, title, sections). A section is "113996", "114067(f)", "113973(b-f)" or a range
# "114130-114182".
ITEMS = [
    ("1", "Food safety knowledge / certification / food handler cards", "113947 113947.1 113948"),
    ("2", "Communicable disease: reporting, restriction, exclusion",
     "113949.2 113949.5 113950 113950.5 113973(a)"),
    ("3", "No discharge from eyes, nose or mouth", "113974"),
    ("4", "Proper eating, tasting, drinking or tobacco use", "113977"),
    ("5", "Hands clean and properly washed; gloves / bare-hand contact",
     "113952 113953.3 113953.4 113961 113968 113973(b-f)"),
    ("6", "Handwashing facilities supplied and accessible", "113953 113953.1 113953.2 114067(f)"),
    ("7", "Hot and cold holding temperatures", "113996 113998 114037 114343(a)"),
    ("8", "Time as a public health control", "114000"),
    ("9", "Proper cooling methods", "114002 114002.1"),
    ("10", "Proper cooking time and temperatures", "114004 114008 114010"),
    ("11", "Proper reheating for hot holding", "114014 114016"),
    ("12", "Returned and reservice of food", "114079"),
    ("13", "Food in good condition, safe and unadulterated",
     "113967 113976 113980 113988 113990 114035 114254(c) 114254.3"),
    ("14", "Food-contact surfaces clean and sanitized",
     "113984(e) 114097 114099 114099.1 114099.4 114099.6 114101 114105 114109 114111 114113 "
     "114115(a) 114117 114125(b) 114141"),
    ("15", "Food obtained from approved source", "113982 114021-114031 114041"),
    ("16", "Shellstock tags, condition, display", "114039-114039.5"),
    ("17", "Gulf oysters (raw, Apr-Oct)", "113707"),
    ("18", "HACCP plan / variance compliance", "114057 114057.1 114419"),
    ("19", "Consumer advisory for raw or undercooked food", "114012 114093"),
    ("20", "Licensed health care / school: prohibited foods not offered", "114091"),
    ("21", "Hot and cold water available",
     "113953(c) 114099.2(b) 114101(a) 114189 114192 114192.1 114195"),
    ("22", "Sewage and wastewater properly disposed", "114197"),
    ("23", "No rodents, insects, birds or animals", "114259.1 114259.4 114259.5"),
    ("24", "Person in charge present and performs duties", "113945-113945.1 113984.1 114075"),
    ("25", "Personal cleanliness and hair restraints", "113969 113971"),
    ("26", "Approved thawing methods", "114018 114020 114020.1"),
    ("27", "Food separated and protected",
     "113984 113986 114060 114067 114069 114077 114089.1(c) 114143(c)"),
    ("28", "Washing fruits and vegetables", "113992"),
    ("29", "Toxic substances properly identified, stored, used", "114254 114254.1 114254.2"),
    ("30", "Food storage: 6 in. off the floor, approved containers, labeling",
     "114047 114049 114051 114053 114055 114067(h) 114069(b)"),
    ("31", "Consumer self-service", "114063 114065"),
    ("32", "Food properly labeled and honestly presented",
     "114087 114089 114089.1 114090 114093.1 114094 114377"),
    ("33", "Nonfood-contact surfaces clean", "114115(c)"),
    ("34", "Warewashing facilities installed / maintained; test strips",
     "114099.3 114099.5 114101.1 114101.2 114103 114107 114125"),
    ("35", "Equipment / utensils approved, installed, in good repair", "114130-114182"),
    ("36", "Equipment, utensils and linens: storage and use",
     "114074 114081 114083 114119 114121 114161 114178 114179 114185 114185.2 114185.3-114185.5"),
    ("37", "Vending machines", "114145"),
    ("38", "Adequate ventilation and lighting",
     "114149 114149.1 114149.2 114149.3 114252 114252.1"),
    ("39", "Thermometers provided and accurate", "114157 114159"),
    ("40", "Wiping cloths properly used and stored", "114135 114185.1 114185.3(d-e)"),
    ("41", "Plumbing: proper backflow devices",
     "114171 114189.1 114190 114193 114193.1 114199 114201 114269"),
    ("42", "Garbage and refuse properly disposed", "114244-114245.8"),
    ("43", "Toilet facilities: properly constructed, supplied, cleaned", "114250 114250.1 114276"),
    ("44", "Premises clean, in good repair; personal / chemical storage; vermin-proofing",
     "114067(j) 114123 114143(a-b) 114256-114259.3 114279 114281 114282"),
    ("45", "Floors, walls and ceilings: built, maintained, clean",
     "114143(d) 114266 114268 114268.1 114271 114272"),
    ("46", "No unapproved private homes / living or sleeping quarters", "114285 114286"),
    ("47", "Signs posted; last inspection report available", "113725.1 113953.5 113978 114381(e)"),
    ("48", "Plan review", "114380"),
    ("49", "Permits available", "114381 114387"),
    ("50", "Impoundment of unsanitary food or equipment", "114393"),
    ("51", "Permit suspension / closure for imminent health hazard", "114405 114409"),
]
RISK_FACTOR_MAX = 23

_SECTION = re.compile(r"(\d{6}(?:\.\d+)?)\s*(?:[(\[]([a-zA-Z](?:\s*-\s*[a-zA-Z])?(?:\s*,\s*[a-zA-Z](?:\s*-\s*[a-zA-Z])?)*)[)\]])?")


def _num(value: str) -> tuple:
    base, _, frac = value.partition(".")
    return (int(base), int(frac) if frac else -1)


def _letters(spec: str | None) -> set[str]:
    if not spec:
        return set()
    out: set[str] = set()
    for part in spec.lower().replace(" ", "").split(","):
        if "-" in part:
            a, b = part.split("-", 1)
            out |= {chr(c) for c in range(ord(a), ord(b) + 1)}
        elif part:
            out.add(part)
    return out


def _parse_item_sections(spec: str) -> list[tuple]:
    entries = []
    for token in spec.split():
        if re.fullmatch(r"\d{6}(\.\d+)?-\d{6}(\.\d+)?", token):
            lo, hi = token.split("-")
            entries.append(("range", _num(lo), _num(hi), set()))
            continue
        m = _SECTION.fullmatch(token)
        if m:
            entries.append(("exact", _num(m.group(1)), None, _letters(m.group(2))))
    return entries


_TABLE = [(item, title, _parse_item_sections(spec)) for item, title, spec in ITEMS]


def _score(entries: list[tuple], num: tuple, letters: set[str]) -> int:
    best = 0
    for kind, a, b, subs in entries:
        if kind == "range":
            # a range like 114130-114182 covers every subsection number in it
            if (a[0], max(a[1], -1)) <= (num[0], max(num[1], -1)) <= (b[0], b[1] if b[1] >= 0 else 10**6):
                best = max(best, 1)
            continue
        if a == num or (a[1] == -1 and a[0] == num[0]):
            exact_num = a == num
            if subs and letters and subs & letters:
                best = max(best, 5 if exact_num else 4)
            elif not subs:
                best = max(best, 3 if exact_num else 2)
            elif not letters:
                best = max(best, 1)
        elif num[1] == -1 and a[0] == num[0]:
            # bare "114259" vs an item listing only "114259.1": weak match
            best = max(best, 1)
    return best


def classify(code: str | None) -> dict | None:
    """'CHSC 113996' / '114143(d)' / '113984(d), 114097, 114141' -> the best-matching form item.

    Returns {"item", "title", "category"} or None when no section matches.
    """
    if not code:
        return None
    # A field can list several sections ("113984(d), 114097, 114141"): add up each item's
    # match strength over all of them and take the strongest item.
    totals: dict = {}
    for m in _SECTION.finditer(code):
        num, letters = _num(m.group(1)), _letters(m.group(2))
        # "113973.b-c" (Marin) means subsection letters, not a decimal
        tail = code[m.end(1):m.end(1) + 6]
        dotted = re.match(r"\.([a-zA-Z](?:-[a-zA-Z])?)", tail)
        if dotted and not letters:
            letters = _letters(dotted.group(1))
        for item, title, entries in _TABLE:
            s = _score(entries, num, letters)
            if s:
                totals[item] = totals.get(item, 0) + s
    if not totals:
        return None
    item = max(totals, key=lambda i: (totals[i], -int(i)))
    title = next(t for i, t, _ in _TABLE if i == item)
    return {
        "item": int(item),
        "title": title,
        "category": "risk_factor" if int(item) <= RISK_FACTOR_MAX else "good_retail_practice",
    }


# ---------- matching a violation *title* (counties that print the category, not the code) ----------

_STOP = {"and", "or", "the", "of", "a", "e", "g", "etc", "proper", "properly", "in", "for", "to",
         "not", "no", "present", "available", "use", "used", "using"}
_COMPOUNDS = [("hand washing", "handwash"), ("handwashing", "handwash"), ("hand wash", "handwash"),
              ("ware washing", "warewash"), ("ware wash", "warewash"), ("warewashing", "warewash"),
              ("non food contact", "nonfoodcontact"), ("nonfood contact", "nonfoodcontact"),
              ("food contact", "foodcontact")]


def _title_words(text: str) -> set[str]:
    text = re.sub(r"[^a-z0-9 ]", " ", text.lower().replace("-", " ").replace("/", " "))
    text = " ".join(text.split())
    for a, b in _COMPOUNDS:
        text = text.replace(a, b)
    words = set()
    for w in text.split():
        if w in _STOP or len(w) < 2:
            continue
        if len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
            w = w[:-1]
        words.add(w)
    return words


def classify_title(title: str | None) -> dict | None:
    """'Proper hot and cold holding temperatures' (Contra Costa's wording) -> form item 7.

    Word-overlap match against the standard form titles; None unless one item clearly wins.
    """
    words = _title_words(title or "")
    if not words:
        return None
    scored = []
    for item, name, _ in ITEMS:
        other = _title_words(name)
        if other:
            scored.append((len(words & other) / len(words | other), item, name))
    scored.sort(reverse=True)
    best, runner = scored[0], scored[1]
    if best[0] < 0.35 or best[0] - runner[0] < 0.15:
        return None
    n = int(best[1])
    return {"item": n, "title": best[2],
            "category": "risk_factor" if n <= RISK_FACTOR_MAX else "good_retail_practice"}
