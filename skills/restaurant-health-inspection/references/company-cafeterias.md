# Company cafeterias (公司食堂)

Corporate cafeterias, coffee bars and micro kitchens are permitted food facilities like any
restaurant, so they are in the same county data. Find them **by campus address, not by
contractor name**: the operator (Bon Appétit, Sodexo, Canteen, Compass, Guckenheimer…) changes
and is often not in the registered name at all.

## Steps

1. **Find the campuses.** Which Bay Area city / street addresses does the company use for the
   site the user means (HQ, a named building)? Use what the user said, or a web search for the
   company's campus addresses. Ask only if the company has several campuses and the user's
   question doesn't pick one — otherwise cover the main campus and say which.
2. **List every food permit at each address**, no name:
   `lookup --city "Santa Clara" --address "2888 San Tomas Expy" --max-facilities 20 --history 3`
   Every cafe, coffee bar, catering kitchen and breakroom at that number comes back.
   Also try `search --city ... --name "<COMPANY>"` once: buildings on other streets often carry
   the company name (Nvidia "BUILDING R CAFE" on Scott Blvd).
3. **Read the operator from the names** when present: "SODEXO @ META 11", "CANTEEN @ META MPK24",
   "Yoshka's Cafe @ Google", "BON APPETIT @ …". If names only say the company ("NVIDIA
   CORPORATION - VOYAGER CAFE"), say the operator isn't shown in the records; don't guess.
4. **Answer** grouped by building: the main cafes (full meals) first with latest score/placard
   and any yellow/red with concrete findings (same detail level as answer-style.md), then
   one line summarizing coffee bars / micro kitchens / breakrooms (count, all green?, scores).
   Overall verdict for the campus, and note these are employee-only facilities.

## County notes

- Santa Clara: one permit per cafe *and* per breakroom; names like "GOOGLE - 1098 ALTA - MK,
  1ST FLOOR". Scores available.
- San Mateo: names usually lead with the operator ("SODEXO @ META 15"); several permits share
  one street address (1 Hacker Way).
- SF / Alameda / Marin / Contra Costa: same approach; no score.
