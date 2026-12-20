# Bay Area counties: who inspects, and what this skill supports

California food inspections are run by the county (Berkeley runs its own). There is no
Bay Area–wide feed. `health_lookup.py route --city` uses the same table as below.

| County | Main cities | Status | Data / where to look |
|---|---|---|---|
| **Santa Clara** | San Jose, Santa Clara, Sunnyvale, Cupertino, Mountain View, Palo Alto, Milpitas, Campbell, Los Gatos, Saratoga, Los Altos, Morgan Hill, Gilroy | ✅ supported (`santa_clara`, ids `scc:PR…`) | Socrata data.sccgov.org — see `counties/santa-clara.md` |
| **Alameda** | Fremont, Newark, Union City, Hayward, Oakland, Pleasanton, Dublin, Livermore | ✅ supported (`alameda`, ids `ala:FA…`) | ArcGIS layer — see `counties/alameda.md` (no score, violation-only rows, lags months) |
| City of Berkeley | Berkeley | web/phone only | City environmental health, (510) 981-5310 |
| **San Francisco** | San Francisco | ✅ supported (`san_francisco`, ids `sf:<permit>`) | DataSF `tvy3-wexg` — see `counties/san-francisco.md` (no score, recent months incomplete) |
| **San Mateo** | Daly City, South SF, San Bruno, Millbrae, Burlingame, San Mateo, Foster City, Redwood City, Menlo Park | ✅ supported (`san_mateo`, ids `smc:0f0…`) | county portal smcehs.my.site.com — see `counties/san-mateo.md` (no score, full inspector text + temperatures) |
| **Contra Costa** | San Ramon, Walnut Creek, Concord, Danville, Pleasant Hill, Lafayette, Richmond, Antioch | ✅ supported, **one restaurant at a time** (`contra_costa`, ids `cc:<encoded name/address>`) | county website hsdmobile.cchealth.org — see `counties/contra-costa.md` (no score; MAJOR/Minor per violation; official PDF per inspection) |
| **Marin** | San Rafael, Novato, Mill Valley, Sausalito, Tiburon, Larkspur | ✅ supported (`marin`, ids `marin:<business_id>`) | Socrata data.marincounty.gov `73zb-z5me` — see `counties/marin.md` (no score; major flag; text often only a code) |

Notes
- Postal city names can mislead near borders (e.g. East Palo Alto is San Mateo County,
  Palo Alto is Santa Clara). If the address is near a border and the search fails, say so.
- A city missing from the routing table returns `unknown_city`; ask the user.
