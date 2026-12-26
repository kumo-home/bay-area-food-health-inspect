# Counties: who inspects, and what this skill supports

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

## Washington (Seattle area)

| County | Main cities | Status | Data / where to look |
|---|---|---|---|
| **King** | Seattle, Bellevue, Redmond, Kirkland, Renton, Kent, Federal Way, Issaquah, Bothell | ✅ supported (`king`, ids `king:PFE-PR-…`), when selected by city, county, facility ID or `--region seattle` | Socrata data.kingcounty.gov `r878-4sxa` — see `counties/king.md` (penalty points instead of a score, no yellow placard, no inspector notes) |
| **Snohomish** | Everett, Lynnwood, Edmonds, Marysville, Mukilteo, north Bothell | ✅ supported (`snohomish`, ids `sno:FA…`), same condition | county website — see `counties/snohomish.md` (penalty points, full inspector text, no pass/closure published) |
| **Pierce** | Tacoma, Lakewood, Puyallup, Gig Harbor | ✅ supported (`pierce`, ids `pierce:PR…`), same condition | county website, slow — see `counties/pierce.md` (outcome per visit; violations only in the official PDF, use `report`) |
| **Kitsap** | Bremerton, Silverdale, Bainbridge Island, Poulsbo, Port Orchard | ✅ supported (`kitsap`, ids `kitsap:…`), same condition | county map layer + history page — see `counties/kitsap.md` (own 100-point scale, violation titles, closures) |

Notes
- Postal city names can mislead near borders (e.g. East Palo Alto is San Mateo County,
  Palo Alto is Santa Clara). If the address is near a border and the search fails, say so.
- City names repeat across states (Auburn, Pacific). A state in the address decides: "Auburn, CA" is not King.
- Bothell, Auburn, Pacific, Milton and Enumclaw cross a county line: the script asks both counties.
- A city missing from the routing table returns `unknown_city`; ask the user.
