# Contra Costa County (`contra_costa`, ids `cc:<encoded name/address/city>`)

Covers Walnut Creek, Concord, San Ramon, Danville, Pleasant Hill, Lafayette, Orinda, Moraga,
Martinez, Richmond, El Cerrito, San Pablo, Pinole, Hercules, Antioch, Pittsburg, Brentwood,
Oakley, Alamo… (Berkeley is not here: it's the City of Berkeley, unsupported.)

## Source and use limits

- County Environmental Health "Food Facility Inspection Search":
  https://hsdmobile.cchealth.org/ffinspectionsearch/InspectionSearch.aspx?AgencyID=2
  No open-data feed. The script fills in the same search form a person would (ASP.NET page,
  cookie + hidden form state), clicks the matching row and "show full reports".
- **robots.txt asks robots not to crawl the site.** The user agreed (2026-12-18) to on-demand
  use only: one restaurant per question, 2–4 page requests per lookup, cached 1 hour (stale
  copy up to a week). Never loop over a list of places or crawl the result grid.
- Five years of history. Live: same data as the county website.

## What the data looks like

- Search matches substrings of name / address / city. The script sends only the street
  number to the address box and filters on the street word itself.
- There is no stable per-facility URL, so `restaurant_id` encodes the county's exact
  name/address/city; `health` repeats the search and clicks the matching row.
- Details page: facility id (`facility_id`, FA…), **current placard only** (Green = at most one
  major violation at the most recent inspection, Yellow = two or more, Red = closed), phone.
- Each inspection: date, type (Routine Inspection, REINSPECTION, FOLLOW UP INSPECTION -
  CHARGEABLE, Change of Ownership…), and each violation's **category** labelled `MAJOR` or
  `Minor` (`critical`). `form_item` is matched from the category title. The site's
  "(more details)" text is generic, not what the inspector saw — the adapter skips it.
- Reports list: one public PDF per report, including re-inspections
  (`/WSFFISMobile/ViewOBDInspectionReport.aspx?IRG=<GUID>` → PDF). Matched to inspections by
  date (`report_url`, `report_urls`); reports with no matching row are in `other_reports`.
  Each also carries the program record (`permit_number`, PR…, e.g. "RESTAURANT 50-149").
- The PDF has the per-visit placard, the inspector's observations per violation, and a
  temperature / sanitizer table: read it with `report cc:<id> --date …` when asked for details.
- No score.
