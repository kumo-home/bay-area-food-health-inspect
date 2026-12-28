"""Offline tests with synthetic rows. Run: python3 -m unittest discover -s tests"""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from bayarea_health.adapters.santa_clara import Adapter, address_tokens  # noqa: E402
from bayarea_health.common import CachedFetcher, Settings, SourceError  # noqa: E402

BUSINESSES = [
    {"business_id": "PR0001", "name": "DIN TAI FUNG", "address": "2855 STEVENS CREEK BL", "city": "SANTA CLARA"},
    {"business_id": "PR0002", "name": "DIN TAI FUNG", "address": "925 BLOSSOM HILL RD", "city": "SAN JOSE"},
]
INSPECTIONS = [
    {"business_id": "PR0001", "inpsection_id": "DA1", "date": "20261201", "score": "84", "result": "Y", "type": "ROUTINE"},
    {"business_id": "PR0001", "inpsection_id": "DA0", "date": "20260601", "score": "100", "result": "G", "type": "ROUTINE"},
]
VIOLATIONS = [
    {"inspection_id": "DA1", "code": "K07", "description": "Hot and cold holding", "critical": "true"},
    {"inspection_id": "DA1", "code": "K21", "description": "Food handler cards", "critical": "false"},
]


class FakeSource:
    def __init__(self, fail_violations=False):
        self.urls = []
        self.fail_violations = fail_violations

    def __call__(self, url):
        self.urls.append(url)
        dataset = urlparse(url).path.rsplit("/", 1)[-1].removesuffix(".json")
        where = parse_qs(urlparse(url).query).get("$where", [""])[0]
        if dataset == "vuw7-jmjk":
            rows = [b for b in BUSINESSES if b["business_id"] in where or b["name"] in where or "contains" in where]
            if "SAN JOSE" in where:
                rows = [b for b in rows if b["city"] == "SAN JOSE"]
            if "business_id=" in where:
                rows = [b for b in BUSINESSES if f"'{b['business_id']}'" in where]
            return rows
        if dataset == "2u2d-8jej":
            return [i for i in INSPECTIONS if f"'{i['business_id']}'" in where]
        if dataset == "wkaa-4ccv":
            if self.fail_violations:
                raise SourceError("down")
            return [v for v in VIOLATIONS if f"'{v['inspection_id']}'" in where]
        if dataset == "itys-r3sp":
            return [{"feed_date": "2026-12-16T00:00:00.000"}]
        raise AssertionError(url)


def adapter(source, tmp):
    settings = Settings()
    settings.cache_path = Path(tmp) / "c.sqlite3"
    return Adapter(CachedFetcher(settings, fetch=source))


class SantaClaraTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def test_address_tokens(self):
        self.assertEqual(address_tokens("898 S Bascom Ave, San Jose, CA 95128, USA"), ["898", "BASCOM"])
        self.assertEqual(address_tokens("855 Stevens Creek Blvd Ste 1096, Santa Clara"), ["855", "STEVENS"])
        self.assertEqual(address_tokens("46827 Warm Springs Blvd #101"), ["46827", "WARM"])

    def test_search_ambiguous_and_escaping(self):
        src = FakeSource()
        out = adapter(src, self.tmp.name).search("Din Tai Fung", None, None, 10)
        self.assertEqual(out["status"], "ambiguous")
        self.assertEqual(len(out["candidates"]), 2)
        adapter(src, self.tmp.name).search("Joe's", None, None, 10)
        self.assertIn("JOE''S", parse_qs(urlparse(src.urls[-1]).query)["$where"][0])

    def test_search_needs_name_or_address(self):
        out = adapter(FakeSource(), self.tmp.name).search(None, "San Jose", None, 10)
        self.assertEqual(out["status"], "invalid_argument")

    def test_health_joins_violations(self):
        out = adapter(FakeSource(), self.tmp.name).health("PR0001", 5)
        self.assertEqual(out["status"], "ok")
        first = out["inspections"][0]
        self.assertEqual((first["date"], first["result"], first["score"]), ("2026-12-01", "conditional_pass", 84.0))
        self.assertEqual(first["critical_violation_count"], 1)
        self.assertEqual(first["report_url"], "https://stgencep.sccgov.org/sccdineout/INSPECTIONREPORT_DA1.pdf")
        self.assertEqual(out["inspections"][1]["violations"], [])

    def test_report_downloads_pdf_once(self):
        calls = []

        def pdf(url):
            calls.append(url)
            return b"%PDF-1.4 fake"

        a = adapter(FakeSource(), self.tmp.name)
        out = a.report("PR0001", None, pdf_fetch=pdf)
        self.assertEqual(out["status"], "ok")
        r = out["reports"][0]
        self.assertEqual((r["date"], r["inspection_id"]), ("2026-12-01", "DA1"))
        self.assertTrue(Path(r["pdf_path"]).read_bytes().startswith(b"%PDF"))
        a.report("PR0001", None, pdf_fetch=pdf)
        self.assertEqual(len(calls), 1)  # cached
        self.assertEqual(a.report("PR0001", "2026-06-01", pdf_fetch=pdf)["reports"][0]["inspection_id"], "DA0")
        self.assertEqual(a.report("PR0001", "2020-01-01", pdf_fetch=pdf)["status"], "not_found")

    def test_report_rejects_non_pdf(self):
        out = adapter(FakeSource(), self.tmp.name).report("PR0001", None, pdf_fetch=lambda u: b"<html>")
        self.assertEqual(out["status"], "source_unavailable")
        self.assertIsNone(out["reports"][0]["pdf_path"])

    def test_health_partial_when_violations_down(self):
        out = adapter(FakeSource(fail_violations=True), self.tmp.name).health("PR0001", 5)
        self.assertEqual(out["status"], "partial")
        self.assertIsNone(out["inspections"][0]["violations"])
        self.assertIsNone(out["inspections"][0]["critical_violation_count"])

    def test_health_rejects_bad_id(self):
        out = adapter(FakeSource(), self.tmp.name).health("1 OR 1=1", 5)
        self.assertEqual(out["status"], "invalid_argument")

    def test_cache_then_stale_fallback(self):
        clock = [1000.0]
        settings = Settings()
        settings.cache_path = Path(self.tmp.name) / "c.sqlite3"
        calls = []

        def fetch(url):
            calls.append(url)
            if len(calls) > 1:
                raise SourceError("down")
            return [{"a": 1}]

        f = CachedFetcher(settings, fetch=fetch, clock=lambda: clock[0])
        self.assertEqual(f.get("u", "x")[1]["cache_status"], "live")
        self.assertEqual(f.get("u", "x")[1]["cache_status"], "cached")
        clock[0] += settings.cache_ttl + 1
        payload, source, warnings = f.get("u", "x")
        self.assertEqual((payload, source["cache_status"]), ([{"a": 1}], "stale"))
        clock[0] += settings.max_stale
        with self.assertRaises(SourceError):
            f.get("u", "x")

    def test_coverage(self):
        out = adapter(FakeSource(), self.tmp.name).coverage()
        self.assertEqual(out["feed_date"], "2026-12-16")


ALA_ROWS = [
    {"OBJECTID": 3, "Facility_ID": "FA01", "Facility_Name": "PINEAPPLE KING BAKERY", "Address": "46827 WARM SPRINGS BLVD 101",
     "City": "FREMONT", "State": "CA", "Zip": "94539", "Activity_Date": "2026-06-03", "Service": "111",
     "Violation_Description": "Signs posted", "Grade": "G"},
    {"OBJECTID": 1, "Facility_ID": "FA01", "Facility_Name": "PINEAPPLE KING BAKERY", "Address": "46827 WARM SPRINGS BLVD 101",
     "City": "FREMONT", "State": "CA", "Zip": "94539", "Activity_Date": "2026-02-04", "Service": "111",
     "Violation_Description": "Food contact surfaces", "Grade": "Y"},
    {"OBJECTID": 2, "Facility_ID": "FA01", "Facility_Name": "PINEAPPLE KING BAKERY", "Address": "46827 WARM SPRINGS BLVD 101",
     "City": "FREMONT", "State": "CA", "Zip": "94539", "Activity_Date": "2026-02-04", "Service": "111",
     "Violation_Description": "Floors, walls", "Grade": "Y"},
]


class FakeArcGIS:
    def __init__(self):
        self.urls = []

    def __call__(self, url):
        self.urls.append(url)
        q = parse_qs(urlparse(url).query)
        where = q.get("where", [""])[0]
        if urlparse(url).path.endswith("/FeatureServer/0"):
            return {"editingInfo": {"lastEditDate": 1797259443705}}
        if "outStatistics" in q:
            return {"features": [{"attributes": {"lo": "2024-12-15", "hi": "2026-07-02", "n": 39210}}]}
        if "Facility_ID = 'FA01'" in where or "PINEAPPLE" in where or "46827" in where:
            rows = sorted(ALA_ROWS, key=lambda r: r["Activity_Date"], reverse=True)
            if q.get("returnDistinctValues") == ["true"]:
                rows = [rows[0]]
            return {"features": [{"attributes": r} for r in rows]}
        return {"features": []}


def ala(source, tmp):
    from bayarea_health.adapters.alameda import Adapter as Ala
    settings = Settings()
    settings.cache_path = Path(tmp) / "a.sqlite3"
    return Ala(CachedFetcher(settings, fetch=source))


class AlamedaTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def test_search_by_address(self):
        src = FakeArcGIS()
        out = ala(src, self.tmp.name).search(None, "Fremont", "46827 Warm Springs Blvd #101, Fremont, CA", 10)
        self.assertEqual(out["status"], "ok")
        self.assertEqual(out["candidates"][0]["restaurant_id"], "ala:FA01")
        where = parse_qs(urlparse(src.urls[-1]).query)["where"][0]
        self.assertIn("LIKE '%46827%'", where)
        self.assertIn("LIKE '%WARM%'", where)

    def test_like_escaping(self):
        src = FakeArcGIS()
        ala(src, self.tmp.name).search("Joe's 100%", None, None, 10)
        where = parse_qs(urlparse(src.urls[-1]).query)["where"][0]
        self.assertIn("JOE''S", where)
        self.assertNotIn("100%%", where)

    def test_health_groups_rows_into_inspections(self):
        out = ala(FakeArcGIS(), self.tmp.name).health("FA01", 5)
        self.assertEqual(out["status"], "ok")
        self.assertEqual([i["date"] for i in out["inspections"]], ["2026-06-03", "2026-02-04"])
        second = out["inspections"][1]
        self.assertEqual((second["result"], second["score"], len(second["violations"])), ("conditional_pass", None, 2))
        self.assertIsNone(second["critical_violation_count"])
        self.assertFalse(out["capabilities"]["has_score"])

    def test_health_rejects_bad_id(self):
        self.assertEqual(ala(FakeArcGIS(), self.tmp.name).health("FA1' OR 1=1", 5)["status"], "invalid_argument")

    def test_coverage_flags_lag(self):
        out = ala(FakeArcGIS(), self.tmp.name).coverage()
        self.assertEqual((out["latest_inspection_date"], out["feed_date"]), ("2026-07-02", "2026-12-14"))
        self.assertTrue(any("likely missing" in w for w in out["warnings"]))


SF_ROWS = [
    {"inspection_date": "2026-12-16T00:00:00.000", "permit_number": "52661", "dba": "PAGAN RESTAURANT LLC",
     "street_address": "3199   CLEMENT ST", "street_address_clean": "3199   CLEMENT ST",
     "facility_rating_status": "Conditional Pass", "violation_count": "2",
     "violation_codes": "SFHC 29.31(j) - Unapproved residential use, FHC 29.31(a) - Tables are not sanitary"},
    {"inspection_date": "2025-03-01T00:00:00.000", "permit_number": "52661", "dba": "PAGAN RESTAURANT LLC",
     "street_address_clean": "3199 CLEMENT ST", "facility_rating_status": "Pass"},
]


class FakeSF:
    def __init__(self):
        self.urls = []

    def __call__(self, url):
        self.urls.append(url)
        q = parse_qs(urlparse(url).query)
        if "$group" in q:
            base = {"permit_number": "52661", "street_address_clean": "3199   CLEMENT ST"}
            return [
                dict(base, dba="PAGAN RESTAURANT LLC", permit_type="H25R", last_inspection="2026-12-16T00:00:00.000"),
                dict(base, dba="PAGAN RESTAURANT LLC", permit_type="H25", last_inspection="2025-10-22T00:00:00.000"),
                dict(base, dba="OLD NAME CAFE", permit_type="H25", last_inspection="2024-05-01T00:00:00.000"),
            ]
        if "count(*)" in q.get("$select", [""])[0]:
            return [{"n": "100", "lo": "2024-01-02T00:00:00.000", "hi": "2026-12-16T00:00:00.000",
                     "loaded": "2026-12-17T02:36:20.515"}]
        return SF_ROWS if "'52661'" in q.get("$where", [""])[0] else []


def sf(source, tmp):
    from bayarea_health.adapters.san_francisco import Adapter as SF
    settings = Settings()
    settings.cache_path = Path(tmp) / "s.sqlite3"
    return SF(CachedFetcher(settings, fetch=source))


class SanFranciscoTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def test_split_violations(self):
        from bayarea_health.adapters.san_francisco import split_violations
        a = ("113996, 114429.5 - Keep PHF cold at 41°F or below. Discontinue storing PHF at room temperature.,  "
             "- Food, equipment, or utensils may be Voluntarily Condemned.")
        self.assertEqual([v["code"] for v in split_violations(a)], ["113996, 114429.5", None])
        self.assertTrue(split_violations(a)[1]["description"].startswith("Food, equipment"))
        b = "1114149-114149.3 - Provide adequate ventilation, 114130 - Clean walls"
        self.assertEqual([v["code"] for v in split_violations(b)], ["1114149-114149.3", "114130"])
        # Brackets, a stray ")", a named prefix and a missing comma must not glue two violations together.
        c = "114047 [d-e] - Store food off the floor, 113953) - Provide soap, SF Health Code Section 440.5 - Post the placard, 114259 114259.1 - Remove vermin"
        self.assertEqual([v["description"] for v in split_violations(c)], ["Store food off the floor", "Provide soap", "Post the placard", "Remove vermin"])
        self.assertEqual(split_violations("Just text"), [{"code": None, "description": "Just text", "critical": None, "comment": None}])
        self.assertEqual(split_violations(None), [])

    def test_split_real_samples(self):
        from bayarea_health.adapters.san_francisco import split_violations
        samples = json.loads((Path(__file__).parent / "sf_violation_samples.json").read_text(encoding="utf-8"))
        expected_counts = {"2026-12-16": 10, "2025-01-29": 5}  # the feed's violation_count
        for day, text in samples.items():
            items = split_violations(text)
            self.assertEqual(len(items), expected_counts[day], day)
            for v in items:
                # No code list may leak into a description.
                self.assertNotRegex(v["description"] or "", r"\d{5,7}(\.\d+)?,\s\d{5,7}", day)
        items = split_violations(samples["2026-12-16"])
        self.assertEqual(items[7]["code"], "114115 (b,c)")
        self.assertTrue(items[5]["code"].startswith("113980, 113984 (a, b, d, e, f)"))

    def test_search_and_health(self):
        src = FakeSF()
        out = sf(src, self.tmp.name).search(None, None, "3199 Clement St", 10)
        self.assertEqual((out["status"], out["candidates"][0]["restaurant_id"]), ("ok", "sf:52661"))
        self.assertEqual(len(out["candidates"]), 1)
        c = out["candidates"][0]
        self.assertEqual((c["address"], c["name"], c["permit_type"]), ("3199 CLEMENT ST", "PAGAN RESTAURANT LLC", "H25R"))
        self.assertEqual((c["last_inspection_date"], c["other_names"]), ("2026-12-16", ["OLD NAME CAFE"]))
        h = sf(src, self.tmp.name).health("52661", 5)
        first = h["inspections"][0]
        self.assertEqual((first["result"], first["score"], first["violation_count"]), ("conditional_pass", None, 2))
        self.assertEqual(first["violations"][0]["code"], "SFHC 29.31(j)")
        self.assertEqual(h["inspections"][1]["violations"], [])
        self.assertTrue(h["portal_search_url"].endswith("/search?searchStr=3199%20CLEMENT%20ST"))

    def test_coverage(self):
        out = sf(FakeSF(), self.tmp.name).coverage()
        self.assertEqual((out["latest_inspection_date"], out["feed_date"]), ("2026-12-16", "2026-12-17"))


SMC_ID = "0f08y0000000Qi2AAE"


class FakeAura:
    """Answers the San Mateo portal's Apex calls from canned data."""

    def __init__(self):
        self.calls = []

    def __call__(self, url, form):
        actions = json.loads(form["message"])["actions"]
        assert form["aura.token"] == "null"
        out = []
        for a in actions:
            method, params = a["params"]["method"], a["params"]["params"]
            self.calls.append(method)
            if method == "getBlaRecordList":
                rows = [
                    {"facilityAddress": "112 S B ST, SAN MATEO, CA 94401", "facilityName": "KAJIKEN USA",
                     "name": "BLA-1", "recordId": SMC_ID, "status": "Renewal Approved", "type": "BLA",
                     "visitResult": "Pass"},
                    {"facilityAddress": "1120 EL CAMINO REAL, SAN MATEO, CA 94402", "facilityName": "OLD KAJIKEN",
                     "name": "BLA-2", "recordId": "0f08y0000000Qi3AAE", "status": "Closed - Terminated",
                     "type": "BLA"},
                    {"facilityAddress": "1099 FOSTER SQUARE LN, FOSTER CITY, CA 94404", "facilityName": "MUMU HOT POT",
                     "name": "BLA-3", "recordId": "0f08y0000000Qi4AAE", "status": "Renewal Approved", "type": "BLA"},
                    {"facilityAddress": "135 EL CAMINO REAL, SAN CARLOS, CA 94070",
                     "facilityName": "KABUL AFGHAN CUISINE", "name": "BLA-4", "recordId": "0f08y0000000Qi5AAE",
                     "status": "Renewal Approved", "type": "BLA"},
                    {"facilityAddress": "1 MAIN ST, FOSTER CITY, CA 94404", "facilityName": "LUCKY HOT POT",
                     "name": "BLA-5", "recordId": "0f08y0000000Qi6AAE", "status": "Renewal Approved", "type": "BLA"},
                    {"facilityAddress": "1711 EL CAMINO REAL, MILLBRAE, CA 94030", "facilityName": "CHINOYANG'S HUNAN",
                     "name": "BLA-6", "recordId": "0f08y0000000Qi7AAE", "status": "Approved", "type": "BLA"},
                ]
                value = [r for r in rows if params["fN"].upper() in r["facilityName"]
                         and (not params["fC"] or ("," + params["fC"].upper() + ",") in r["facilityAddress"].replace(", ", ","))]
            elif method == "getFacilityDetailsFromBLA":
                value = {"Id": SMC_ID, "smcehs_Address__r": {
                    "smcehs_Location_Name__c": "KAJIKEN USA",
                    "smcehs_Formula_Address__c": "112 S B ST, SAN MATEO, CA 94401"}} if params["blaId"] == SMC_ID else None
            elif method == "getInspectionRecordList":
                value = [
                    {"visitId": "V1", "visitName": "001", "visitEndDateTime": "2025-05-05",
                     "visitResult": "Conditional Pass",
                     "visitComment": "<p>A critical risk inspection was conducted.</p><p>Re-inspections are billed.</p>"},
                    {"visitId": "V2", "visitName": "002", "visitEndDateTime": "2025-05-07", "visitResult": "Pass",
                     "visitComment": "<p>A reinspection was conducted.&nbsp;Green placard.</p>"},
                ] if params["blaId"] == SMC_ID else []
            elif method == "getViolationRecordList":
                value = [{"violationComment": "#7 Ramen probed at 55.5\u00b0F to 61.3\u00b0F.",
                          "violationRegCodeCitation": "Cooling (114002)",
                          "violationCompliedOnDate": None, "violationComplianceDueDate": "2025-06-04"}] \
                    if params["visitRecId"] == "V1" else []
            elif method == "getFieldReadingRecordList":
                value = [{"frDescription": "ramen / cooler", "frMeasurment": "55.5F"}, {}]
            else:
                raise AssertionError(method)
            out.append({"id": a["id"], "state": "SUCCESS", "returnValue": {"returnValue": value}})
        return {"actions": out}


def smc(source, tmp):
    from bayarea_health.adapters.san_mateo import Adapter as Smc
    settings = Settings()
    settings.cache_path = Path(tmp) / "m.sqlite3"
    return Smc(CachedFetcher(settings, fetch=lambda u: (_ for _ in ()).throw(AssertionError(u)), post=source))


class SanMateoTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def test_search_puts_open_permits_first(self):
        out = smc(FakeAura(), self.tmp.name).search("kajiken", None, None, 5)
        self.assertEqual(out["status"], "ambiguous")
        self.assertEqual([c["name"] for c in out["candidates"]], ["KAJIKEN USA", "OLD KAJIKEN"])
        self.assertEqual(out["candidates"][0]["city"], "SAN MATEO")
        self.assertIn("applicationId=" + SMC_ID, out["candidates"][0]["facility_url"])

    def test_address_filter_needs_exact_street_number(self):
        out = smc(FakeAura(), self.tmp.name).search("kajiken", None, "112 S B St", 5)
        self.assertEqual([c["name"] for c in out["candidates"]], ["KAJIKEN USA"])

    def test_name_spelled_differently_retries_one_word_and_keeps_close_names(self):
        # "Mumu Hotpot" vs the county's "MUMU HOT POT": HOTPOT finds nothing, MUMU does.
        out = smc(FakeAura(), self.tmp.name).search("Mumu Hotpot", "Foster City", None, 5)
        self.assertEqual([c["name"] for c in out["candidates"]], ["MUMU HOT POT"])
        self.assertIn("'Mumu'", out["warnings"][0])

    def test_one_word_retry_drops_unrelated_names(self):
        # "HOT" also matches LUCKY HOT POT; only names close to the query are kept.
        out = smc(FakeAura(), self.tmp.name).search("Mumu Hot", "Foster City", None, 5)
        self.assertEqual([c["name"] for c in out["candidates"]], ["MUMU HOT POT"])

    def test_one_english_word_plus_chinese_retries_the_english_word(self):
        out = smc(FakeAura(), self.tmp.name).search("ChinoYang \u5bb6\u6e58\u83dc", "Millbrae", None, 5)
        self.assertEqual(out["status"], "ok")
        self.assertEqual([c["name"] for c in out["candidates"]], ["CHINOYANG'S HUNAN"])
        self.assertIn("'ChinoYang'", out["warnings"][0])

    def test_single_word_name_is_not_searched_twice(self):
        fake = FakeAura()
        out = smc(fake, self.tmp.name).search("Nowhere", "Millbrae", None, 5)
        self.assertEqual(out["status"], "not_found")
        self.assertEqual(len(fake.calls), 2)  # with the city, then county-wide

    def test_postal_city_differs_retries_county_wide(self):
        out = smc(FakeAura(), self.tmp.name).search("Kabul Afghan Cuisine", "Belmont", None, 5)
        self.assertEqual(out["status"], "ok")
        self.assertEqual(out["candidates"][0]["city"], "SAN CARLOS")
        self.assertIn("Not found in Belmont", out["warnings"][0])

    def test_health_newest_first_with_comments_and_readings(self):
        fake = FakeAura()
        out = smc(fake, self.tmp.name).health(SMC_ID, 10)
        self.assertEqual(out["status"], "ok")
        self.assertEqual(out["restaurant"]["name"], "KAJIKEN USA")
        first, second = out["inspections"]
        self.assertEqual((first["date"], first["type"], first["result"]), ("2025-05-07", "REINSPECTION", "pass"))
        self.assertEqual((second["type"], second["placard_code"]), ("CRITICAL RISK INSPECTION", "Y"))
        self.assertEqual(second["violations"][0]["code"], "7")
        self.assertEqual(second["violations"][0]["form_item"]["item"], 7)
        self.assertIn("61.3", second["violations"][0]["comment"])
        self.assertEqual(second["measurements"][0]["value"], "55.5F")
        self.assertNotIn("<p>", second["comment"])
        # one request for the visits, one batched request for all violation/reading lists
        smc(fake, self.tmp.name).health(SMC_ID, 10)
        self.assertEqual(fake.calls.count("getInspectionRecordList"), 1)

    def test_unknown_and_bad_ids(self):
        a = smc(FakeAura(), self.tmp.name)
        self.assertEqual(a.health("0f08y0000000ZZZZZZ", 5)["status"], "not_found")
        self.assertEqual(a.health("x';--", 5)["status"], "invalid_argument")

    def test_lookup_links_facility_page(self):
        import health_lookup
        out = health_lookup.lookup(smc(FakeAura(), self.tmp.name), "kajiken", None, "112 S B St", 5, 5)
        self.assertEqual(out["facilities"][0]["source_links"][0]["kind"], "facility_page")
        self.assertEqual(out["facilities"][0]["restaurant"]["permit_status"], "Renewal Approved")
        self.assertEqual(len(out["facilities"][0]["inspections"][1]["measurements"]), 1)


class FakeMarin:
    def __init__(self):
        self.urls = []

    def __call__(self, url):
        self.urls.append(url)
        q = parse_qs(urlparse(url).query)
        if "$group" in q:
            return [
                {"business_id": "5856", "business_name": "BOCA PIZZERIA", "formatted_address":
                 "454 IGNACIO BLVD, NOVATO, CA 94949", "business_city": "NOVATO", "last_inspection": "2026-12-16T12:16:00.000"},
                {"business_id": "5856", "business_name": "BOCA PIZZERIA NOVATO", "formatted_address":
                 "454 IGNACIO BLVD, NOVATO, CA 94949", "business_city": "NOVATO", "last_inspection": "2019-01-01T00:00:00.000"},
                {"business_id": "77", "business_name": "BOCA OLD", "formatted_address":
                 "1 MAIN ST, NOVATO, CA 94947", "business_city": "NOVATO", "last_inspection": "2015-01-01T00:00:00.000"},
            ]
        if "$where" in q and "business_id='5856'" in q["$where"][0]:
            base = {"business_id": "5856", "business_name": '"BOCA PIZZERIA"', "formatted_address":
                    '"454 IGNACIO BLVD, NOVATO, CA 94949"', "business_city": '"NOVATO"',
                    "businessaddress": {"latitude": "38.06", "longitude": "-122.54"}}
            return [
                {**base, "inspection_id": "76001", "inspection_date": "2026-12-20T09:00:00.000",
                 "inspection_type": "Follow-up", "placard": "GREEN", "inspection_result": "NOVIOL",
                 "corrected_on_site": "No"},
                {**base, "inspection_id": "75954", "inspection_date": "2026-12-16T12:16:00.000",
                 "inspection_type": "Routine", "placard": "YELLOW", "inspection_result": "VIOLFOUND",
                 "inspector_comments": "<div>Minor violations were also found.</div>",
                 "violation_id": "1", "violation_code": "CHSC 113996", "is_major_violation": "yes",
                 "corrected_on_site": "No"},
                {**base, "inspection_id": "75954", "inspection_date": "2026-12-16T12:16:00.000",
                 "inspection_type": "Routine", "placard": "YELLOW", "inspection_result": "VIOLFOUND",
                 "violation_id": "2", "violation_code": "CHSC 114113",
                 "violation_description": "Soda gun growing slime mold.", "corrected_on_site": "Yes"},
            ]
        if "$select" in q and "count(*)" in q["$select"][0]:
            return [{"n": "10", "i": "4", "lo": "2014-01-02T13:00:00.000", "hi": "2026-12-17T10:45:00.000"}]
        return []


def marin(source, tmp):
    from bayarea_health.adapters.marin import Adapter as Marin
    settings = Settings()
    settings.cache_path = Path(tmp) / "mr.sqlite3"
    return Marin(CachedFetcher(settings, fetch=source))


class MarinTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def test_search_merges_names_and_puts_recent_first(self):
        fake = FakeMarin()
        out = marin(fake, self.tmp.name).search("Boca", "Novato", None, 5)
        self.assertEqual([c["official_id"] for c in out["candidates"]], ["5856", "77"])
        self.assertEqual(out["candidates"][0]["name"], "BOCA PIZZERIA")
        self.assertEqual(out["candidates"][0]["other_names"], ["BOCA PIZZERIA NOVATO"])
        where = parse_qs(urlparse(fake.urls[0]).query)["$where"][0]
        self.assertIn("contains(upper(business_city),'NOVATO')", where)

    def test_health_groups_rows_and_strips_quotes(self):
        out = marin(FakeMarin(), self.tmp.name).health("5856", 10)
        self.assertEqual(out["restaurant"]["name"], "BOCA PIZZERIA")
        self.assertEqual(out["restaurant"]["city"], "NOVATO")
        self.assertAlmostEqual(out["restaurant"]["latitude"], 38.06)
        first, second = out["inspections"]
        self.assertEqual((first["result"], first["violations"], first["type"]), ("pass", [], "Follow-up"))
        self.assertEqual(second["inspection_id"], "75954")
        self.assertEqual(second["result"], "conditional_pass")
        self.assertEqual(len(second["violations"]), 2)
        temp, slime = second["violations"]
        self.assertEqual((temp["critical"], temp["description"]), (True, "Hot and cold holding temperatures"))
        self.assertEqual(temp["form_item"]["item"], 7)
        self.assertEqual(slime["form_item"]["item"], 14)
        self.assertIsNone(slime["critical"])
        self.assertEqual(slime["comment"], "Soda gun growing slime mold.")
        self.assertTrue(slime["corrected_on_site"])
        self.assertTrue(second["major_violation_found"])
        self.assertEqual(second["critical_violation_count"], 1)
        self.assertEqual(second["comment"], "Minor violations were also found.")
        self.assertIn("%60business_id%60%20%3D%20%225856%22", out["records_url"])
        import health_lookup
        self.assertEqual(health_lookup.source_links(out), [{"date": None, "kind": "records_table", "url": out["records_url"]}])

    def test_bad_id_and_coverage(self):
        a = marin(FakeMarin(), self.tmp.name)
        self.assertEqual(a.health("x'1", 5)["status"], "invalid_argument")
        self.assertEqual(a.health("999", 5)["status"], "not_found")
        self.assertEqual(a.coverage()["inspection_count"], 4)


class CalCodeTests(unittest.TestCase):
    def test_classify_common_codes(self):
        from bayarea_health.calcode import classify

        cases = {
            "CHSC 113996": 7,
            "CHSC 113973.b-c": 5,
            "CHSC 114259": 23,
            "113984(d), 114097, 114099.1, 114141": 14,
            "114185.3 [d-e]": 40,
            "114067(h), 114123, 114143(a, b), 114256-114256.2, 114259": 44,
            "114115 (b,c)": 33,
            "CHSC 114143(d)": 45,
            "114067(f)": 6,
            "114175": 35,
        }
        for code, item in cases.items():
            self.assertEqual(classify(code)["item"], item, code)
        self.assertEqual(classify("CHSC 113996")["category"], "risk_factor")
        self.assertEqual(classify("114143(d)")["category"], "good_retail_practice")
        self.assertIsNone(classify("no code here"))

    def test_sf_real_sample_items(self):
        from bayarea_health.adapters.san_francisco import split_violations

        samples = json.loads((Path(__file__).parent / "sf_violation_samples.json").read_text())
        text = next(iter(samples.values())) if isinstance(samples, dict) else samples[0]
        text = text if isinstance(text, str) else text.get("violation_codes") or json.dumps(text)
        items = split_violations(text)
        self.assertTrue(items)
        self.assertTrue(all(i["form_item"] for i in items if i["code"]))


CC_HIDDEN = ('<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="vs" />'
             '<input type="hidden" name="__EVENTVALIDATION" id="__EVENTVALIDATION" value="ev" />')
CC_GREEN = "Green: Pass - no more than one major violation was observed during the facility&#39;s most recent inspection"


def cc_grid(rows):
    out = [CC_HIDDEN, '<table id="MainContent_CCCHSDSearchCtl_ResultsGridView">']
    for n, (name, addr, city) in enumerate(rows):
        out.append(
            f'<tr bgcolor="#E1E1E1"><td valign="top"><font color="Black"><a id="x_{n}" href="javascript:__doPostBack('
            f'&#39;ctl00$MainContent$CCCHSDSearchCtl$ResultsGridView$ctl0{n + 2}$FacilityNameLBTN&#39;,&#39;&#39;)">{name}</a>'
            f'</font></td><td valign="top"><font color="Black"><span id="MainContent_CCCHSDSearchCtl_ResultsGridView_AddressLBL_{n}">{addr},</span>'
            f'<span id="MainContent_CCCHSDSearchCtl_ResultsGridView_Label5a_{n}">{city}</span></font></td>'
            f'<td><img id="MainContent_CCCHSDSearchCtl_ResultsGridView_GradeIMG_{n}" title="{CC_GREEN}" /></td></tr>'
        )
    return "".join(out) + "</table>"


def cc_details(full_reports, downlevel=True):
    def head(d):
        return (f'<td valign="top"><font face="Verdana" color="Black"><b>{d}</b></font></td>' if downlevel
                else f'<td valign="top" style="font-weight:bold;">{d}</td>')

    def viol(n, text):
        return f'<span id="MainContent_X_ViolationsGridView_0_ViolationDescriptionLBL_{n}">{text}<br /></span>'

    page = [
        CC_HIDDEN,
        '<span id="MainContent_CCCHSDSearchCtl_CCCHSDFacilityCtl_NameLBL" title="FA0043098">PHO HOA NOODLE SOUP &amp; JAZEN TEA</span>',
        f'<img id="MainContent_CCCHSDSearchCtl_CCCHSDFacilityCtl_GradeIMG" title="{CC_GREEN}" />',
        '<a id="MainContent_CCCHSDSearchCtl_CCCHSDFacilityCtl_AddressHL" href="https://maps">3205 CROW CANYON PL<br />SAN RAMON, CA 94583</a>',
        '<span id="MainContent_CCCHSDSearchCtl_CCCHSDFacilityCtl_PhoneLBL">(925) 555-0100</span>',
        "javascript:__doPostBack(&#39;ctl00$MainContent$CCCHSDSearchCtl$CCCHSDFacilityInspectionReportsCtl$ShowFullReportsLBTN&#39;,&#39;&#39;)",
    ]
    if full_reports:
        page.append('<table id="MainContent_CCCHSDSearchCtl_CCCHSDFacilityInspectionReportsCtl_ReportsGridView">')
        for n, (title, guid) in enumerate([("11/19/2026 Routine Inspection", "AAA"), ("03/30/2026 Routine Inspection", "BBB"),
                                            ("05/04/2023 Re-Inspection Report", "CCC")]):
            page.append(
                f'<tr><td><a id="MainContent_R_ReportsGridView_DocumentTitleHL_{n}" title="dl" '
                f'href="https://hsdmobile.cchealth.org/WSFFISMobile/ViewOBDInspectionReport.aspx?IRG={guid}" target="_blank">{title}</a></td>'
                f'<td><span id="MainContent_R_ReportsGridView_Label3_{n}" title="PR0071977">RESTAURANT 50-149</span></td></tr>'
            )
        page.append("</table>")
    page += [
        '<table id="MainContent_CCCHSDSearchCtl_CCCHSDFacilityInspectionsCtl_InspectionsGridView"><tr><th>Inspection</th></tr>',
        "<tr>", head("11/19/2026"),
        '<td valign="top"><span id="MainContent_X_InspectionsGridView_Label1_0"><b>Routine Inspection</b></span>',
        '<span id="MainContent_X_InspectionsGridView_FacilityDescriptionLBL_0"><br />RESTAURANT</span>',
        viol(0, "Minor violation - Time as a public health control; procedures &amp; records"), "</td></tr>",
        "<tr>", head("03/30/2026"),
        '<td valign="top"><span id="MainContent_X_InspectionsGridView_Label1_1"><b>Routine Inspection</b></span>',
        viol(0, "MAJOR violation - Food contact surfaces: clean and sanitized"),
        viol(1, "Minor violation - No insects, rodents, birds or animals present"), "</td></tr>",
        "<tr>", head("05/12/2021"),
        '<td valign="top"><span id="MainContent_X_InspectionsGridView_Label1_2"><b>Change of Ownership</b></span></td></tr>',
        "</table>",
    ]
    return "".join(page)


class FakeCCSite:
    """Plays the county's ASP.NET pages: search form, result grid, details, full reports."""

    def __init__(self, downlevel=True):
        self.requests = []
        self.downlevel = downlevel

    def __call__(self):
        site = self

        class S:
            state = None

            def open(self, url, form=None):
                site.requests.append(form)
                if form is None:
                    return CC_HIDDEN + "<form>search</form>"
                assert form["__VIEWSTATE"] == "vs"
                target = form.get("__EVENTTARGET", "")
                if form.get("ctl00$MainContent$CCCHSDSearchCtl$SearchBTN"):
                    name = form["ctl00$MainContent$CCCHSDSearchCtl$FacilityNameTB"].upper()
                    if "SAFEWAY" in name:
                        return cc_grid([("SAFEWAY STORE 982", "2505 SAN RAMON VALLEY BLVD", "SAN RAMON"),
                                        ("SAFEWAY STORE 2712", "11050 BOLLINGER CANYON RD", "SAN RAMON")])
                    if "PHO" in name or form["ctl00$MainContent$CCCHSDSearchCtl$AddressTB"] == "3205":
                        return cc_details(False, site.downlevel)
                    return CC_HIDDEN + "No facilities were found that match your search criteria."
                if target.endswith("ShowFullReportsLBTN"):
                    return cc_details(True, site.downlevel)
                if target.endswith("FacilityNameLBTN"):
                    return cc_details(False, site.downlevel).replace("PHO HOA NOODLE SOUP &amp; JAZEN TEA", "SAFEWAY STORE 2712") \
                        if "ctl03" in target else cc_details(False, site.downlevel).replace("PHO HOA NOODLE SOUP &amp; JAZEN TEA", "SAFEWAY STORE 982")
                raise AssertionError(form)

        return S()


def cc(site, tmp):
    from bayarea_health.adapters.contra_costa import Adapter as CC
    settings = Settings()
    settings.cache_path = Path(tmp) / "cc.sqlite3"
    boom = lambda *a: (_ for _ in ()).throw(AssertionError(a))  # noqa: E731
    return CC(CachedFetcher(settings, fetch=boom, post=boom), session_factory=site)


class ContraCostaTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def test_single_match_search_and_id_round_trip(self):
        out = cc(FakeCCSite(), self.tmp.name).search("pho hoa", "San Ramon", None, 5)
        self.assertEqual(out["status"], "ok")
        c = out["candidates"][0]
        self.assertEqual((c["name"], c["address"], c["city"], c["latest_result"]),
                         ("PHO HOA NOODLE SOUP & JAZEN TEA", "3205 CROW CANYON PL", "SAN RAMON", "pass"))
        from bayarea_health.adapters.contra_costa import decode_id
        self.assertEqual(decode_id(c["official_id"])[1], "3205 CROW CANYON PL")

    def test_grid_search_filters_by_address_number(self):
        site = FakeCCSite()
        out = cc(site, self.tmp.name).search("safeway", "San Ramon", "11050 Bollinger Canyon Rd", 5)
        self.assertEqual([c["name"] for c in out["candidates"]], ["SAFEWAY STORE 2712"])
        # only the street number goes to the site's substring address box
        self.assertEqual(site.requests[1]["ctl00$MainContent$CCCHSDSearchCtl$AddressTB"], "11050")

    def test_health_parses_both_markups_and_links_reports(self):
        for downlevel in (True, False):
            with self.subTest(downlevel=downlevel), tempfile.TemporaryDirectory() as tmp:
                a = cc(FakeCCSite(downlevel), tmp)
                cid = a.search("pho hoa", "San Ramon", None, 5)["candidates"][0]["official_id"]
                out = a.health(cid, 10)
                self.assertEqual(out["status"], "ok")
                self.assertEqual(out["restaurant"]["facility_id"], "FA0043098")
                self.assertEqual(out["restaurant"]["permit_number"], "PR0071977")
                first, second, third = out["inspections"]
                self.assertEqual((first["date"], first["type"], first["result"]), ("2026-11-19", "Routine Inspection", "pass"))
                self.assertTrue(first["report_url"].endswith("IRG=AAA"))
                self.assertEqual(second["result"], "unknown")
                self.assertEqual(second["critical_violation_count"], 1)
                v = second["violations"][0]
                self.assertEqual((v["critical"], v["form_item"]["item"]), (True, 14))
                self.assertEqual(second["violations"][1]["form_item"]["item"], 23)
                self.assertEqual(first["violations"][0]["form_item"]["item"], 8)
                self.assertEqual((third["type"], third["violations"], third["report_url"]), ("Change of Ownership", [], None))
                self.assertEqual([r["date"] for r in out["other_reports"]], ["2023-05-04"])

    def test_health_clicks_the_matching_grid_row_and_caches(self):
        site = FakeCCSite()
        a = cc(site, self.tmp.name)
        cands = a.search("safeway", "San Ramon", None, 5)["candidates"]
        target = next(c for c in cands if c["name"] == "SAFEWAY STORE 2712")
        out = a.health(target["official_id"], 5)
        self.assertEqual(out["restaurant"]["name"], "SAFEWAY STORE 2712")
        clicked = [r.get("__EVENTTARGET") for r in site.requests if r]
        self.assertTrue(any("ctl03$FacilityNameLBTN" in (t or "") for t in clicked))
        n = len(site.requests)
        a.health(target["official_id"], 5)
        self.assertEqual(len(site.requests), n)  # second call served from cache

    def test_not_found_and_bad_ids(self):
        a = cc(FakeCCSite(), self.tmp.name)
        self.assertEqual(a.search("nowhere cafe", "Concord", None, 5)["status"], "not_found")
        from bayarea_health.adapters.contra_costa import encode_id
        self.assertEqual(a.health(encode_id("GONE", "1 MAIN ST", "CONCORD"), 5)["status"], "not_found")
        self.assertEqual(a.health("!!!", 5)["status"], "invalid_argument")

    def test_report_downloads_each_pdf_for_the_day(self):
        a = cc(FakeCCSite(), self.tmp.name)
        cid = a.search("pho hoa", None, None, 5)["candidates"][0]["official_id"]
        out = a.report(cid, "2026-03-30", pdf_fetch=lambda url: b"%PDF-1.4 fake")
        self.assertEqual(out["status"], "ok")
        self.assertTrue(out["reports"][0]["pdf_path"].endswith("cc_BBB.pdf"))

    def test_title_classifier(self):
        from bayarea_health.calcode import classify_title
        self.assertEqual(classify_title("Proper hot and cold holding temperatures")["item"], 7)
        self.assertEqual(classify_title("Hot and cold water available")["item"], 21)
        self.assertEqual(classify_title("Ware wash facilities: installed, maintained, used; test strips")["item"], 34)
        self.assertEqual(classify_title("Adequate hand washing facilities:  supplied and accessible")["item"], 6)
        self.assertIsNone(classify_title("Change of ownership"))


class RecentTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def fetcher(self, fetch=None, post=None):
        settings = Settings()
        settings.cache_path = Path(self.tmp.name) / "r.sqlite3"
        boom = lambda *a: (_ for _ in ()).throw(AssertionError(a))  # noqa: E731
        return CachedFetcher(settings, fetch=fetch or boom, post=post or boom)

    def test_santa_clara_joins_business_and_filters_city(self):
        urls = []

        def fetch(url):
            urls.append(url)
            if "2u2d-8jej" in url:
                return [{"business_id": "PR1", "inpsection_id": "DA1", "date": "20261218", "result": "Y",
                         "score": "69", "type": "ROUTINE INSPECTION"},
                        {"business_id": "PR2", "inpsection_id": "DA2", "date": "20261217", "result": "R",
                         "type": "ROUTINE INSPECTION"}]
            return [{"business_id": "PR1", "name": "A CAFE", "address": "1 MAIN", "city": "SAN JOSE"},
                    {"business_id": "PR2", "name": "B GRILL", "address": "2 MAIN", "city": "SUNNYVALE"}]

        out = Adapter(self.fetcher(fetch)).recent("2026-12-12", "2026-12-18", "san jose", True)
        self.assertIn("result+in%28%27Y%27%2C%27R%27%29", urls[0])
        self.assertEqual([(i["name"], i["result"], i["score"]) for i in out["items"]],
                         [("A CAFE", "conditional_pass", 69.0)])
        self.assertEqual(out["items"][0]["key"], "scc:PR1|DA1")

    def test_marin_and_sf_rows(self):
        from bayarea_health.adapters.marin import Adapter as Marin
        from bayarea_health.adapters.san_francisco import Adapter as SF
        marin = Marin(self.fetcher(lambda u: [{"inspection_id": "9", "business_id": "5", "business_name": '"BOCA"',
                                               "formatted_address": "1 A St, Novato, CA 94945", "business_city": '"NOVATO"',
                                               "inspection_date": "2026-12-16T10:00:00.000", "placard": '"YELLOW"',
                                               "inspection_result": "VIOLFOUND"}]))
        item = marin.recent("2026-12-12", "2026-12-18", None, True)["items"][0]
        self.assertEqual((item["name"], item["result"], item["major_violation_found"]), ("BOCA", "conditional_pass", True))
        self.assertEqual(item["postal_code"], "94945")
        sf = SF(self.fetcher(lambda u: [{"permit_number": "P1", "dba": "V & J CAFE", "street_address": "1 X ST",
                                         "inspection_date": "2026-12-10T00:00:00.000", "facility_rating_status": "Closure"}]))
        self.assertEqual(sf.recent("2026-12-01", "2026-12-18", None, True)["items"][0]["result"], "closure")
        self.assertIsNone(sf.recent("2026-12-01", "2026-12-18", None, True)["items"][0]["postal_code"])  # not published
        self.assertEqual(sf.recent("2026-12-01", "2026-12-18", "Oakland", True)["items"], [])

    def test_san_mateo_keeps_latest_visit_in_window(self):
        fake = FakeAura()
        out = smc(fake, self.tmp.name).recent("2025-05-01", "2025-05-31", None, True)
        # FakeAura returns KAJIKEN for any name filter; its latest visit (05-07, Pass) is the result shown
        self.assertEqual(out["status"], "ok")
        self.assertTrue(all("2025-05-01" <= i["date"] <= "2025-05-31" for i in out["items"]))
        self.assertIn("getInspectionRecordList", fake.calls)

    def test_cli_merges_drops_future_and_remembers_seen(self):
        import health_lookup

        class Fake:
            def __init__(self, items):
                self.items = items

            def recent(self, since, until, city, problems_only):
                return {"status": "ok", "items": list(self.items), "sources": [], "warnings": []}

        a = {"key": "scc:1|A", "restaurant_id": "scc:1", "date": "2026-12-17", "result": "closure"}
        b = {"key": "sf:2|B", "restaurant_id": "sf:2", "date": "2026-12-18", "result": "conditional_pass"}
        bad = {"key": "sf:3|C", "restaurant_id": "sf:3", "date": "2031-05-16", "result": "closure"}
        inst = {"santa_clara": Fake([a]), "san_francisco": Fake([b, bad])}
        state = Path(self.tmp.name) / "seen.json"
        out = health_lookup.recent(["santa_clara", "san_francisco", "contra_costa"], "2026-12-12", "2026-12-19",
                                   None, True, True, state, inst)
        self.assertEqual([i["key"] for i in out["items"]], ["sf:2|B", "scc:1|A"])
        self.assertEqual(out["counties"]["contra_costa"]["status"], "not_supported")
        self.assertEqual(out["status"], "partial")
        again = health_lookup.recent(["santa_clara", "san_francisco"], "2026-12-12", "2026-12-19",
                                     None, True, True, state, inst)
        self.assertEqual((again["items"], again["already_reported"]), ([], 2))


class LookupTests(unittest.TestCase):
    def test_lookup_returns_every_branch_with_history(self):
        import health_lookup
        with tempfile.TemporaryDirectory() as tmp:
            out = health_lookup.lookup(adapter(FakeSource(), tmp), "Din Tai Fung", None, None, 5, 10)
        self.assertEqual((out["status"], out["facility_count"]), ("ok", 2))
        first = out["facilities"][0]
        self.assertEqual(first["restaurant"]["restaurant_id"], "scc:PR0001")
        self.assertEqual(len(first["inspections"]), 2)
        self.assertEqual(out["facilities"][1]["status"], "no_inspections")
        links = first["source_links"]
        self.assertEqual([l["kind"] for l in links], ["official_pdf", "official_pdf"])
        self.assertTrue(links[0]["url"].endswith(".pdf"))

    def test_lookup_all_counties_for_chains(self):
        import health_lookup

        class Empty:
            county = "x"

            def search(self, *a):
                return {"status": "not_found", "message": "No match.", "sources": [], "warnings": []}

        class Down(Empty):
            def search(self, *a):
                return {"status": "source_unavailable", "message": "down", "sources": [], "warnings": []}

        with tempfile.TemporaryDirectory() as tmp:
            fakes = {c: Empty() for c in health_lookup.ADAPTERS}
            fakes["santa_clara"] = adapter(FakeSource(), tmp)
            fakes["marin"] = Down()
            out = health_lookup.lookup_all("Din Tai Fung", 15, 5, fakes)
        self.assertEqual((out["status"], out["facility_count"]), ("partial", 2))
        self.assertEqual({f["county"] for f in out["facilities"]}, {"santa_clara"})
        self.assertEqual(out["counties"]["marin"]["status"], "source_unavailable")
        self.assertEqual(out["counties"]["san_mateo"]["status"], "not_found")

    def test_source_links_fall_back_to_portal(self):
        import health_lookup

        sf = {"inspections": [{"date": "2026-01-02"}], "portal_search_url": "https://x/search?searchStr=1",
              "portal_url": "https://x"}
        self.assertEqual(health_lookup.source_links(sf)[0]["kind"], "portal_search")
        ala = {"inspections": [{"date": "2026-01-02"}], "portal_url": "https://ala"}
        self.assertEqual(health_lookup.source_links(ala), [{"date": None, "kind": "portal", "url": "https://ala"}])


class CliTests(unittest.TestCase):
    def test_route(self):
        import health_lookup

        self.assertEqual(health_lookup.route_city("san jose")["county"], "santa_clara")
        self.assertEqual(health_lookup.route_city("Fremont")["county"], "alameda")
        self.assertEqual(health_lookup.route_city("Berkeley")["status"], "unsupported_county")
        self.assertEqual(health_lookup.route_city("San Francisco")["county"], "san_francisco")
        self.assertEqual(health_lookup.route_city("Nowhere")["status"], "unknown_city")
        self.assertEqual(health_lookup.route_city("Millbrae")["county"], "san_mateo")
        self.assertEqual(health_lookup.route_city("Mill Valley")["county"], "marin")
        self.assertEqual(health_lookup.route_city("Walnut Creek")["county"], "contra_costa")


class ServiceTests(unittest.TestCase):
    """bayarea_health.service: the API shared by this CLI and the MCP server."""

    def setUp(self):
        from bayarea_health import service
        self.service = service
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

        class Empty:
            def __init__(self, county):
                self.county = county
                self.calls = 0

            def search(self, *a):
                self.calls += 1
                return {"status": "not_found", "candidates": [], "message": "No match.", "sources": [], "warnings": []}

        self.empties = {c: Empty(c) for c in service.ADAPTERS if c != "santa_clara"}
        self.inst = {"santa_clara": adapter(FakeSource(), self.tmp.name), **self.empties}

    def test_out_of_area_cities_are_unsupported_not_unknown(self):
        for city in ("Napa", "Capitola", "Berkeley", "Santa Rosa"):
            self.assertEqual(self.service.route_city(city)["status"], "unsupported_county", city)
        out = self.service.lookup_place("Boon Fly Cafe", "Napa", instances=self.inst)
        self.assertEqual(out["status"], "unsupported_county")
        self.assertIn("Napa", out["where_to_look"])

    def test_search_all_merges_counties(self):
        out = self.service.search("Din Tai Fung", county="all", instances=self.inst)
        self.assertEqual((out["status"], out["county"], len(out["candidates"])), ("ambiguous", "all", 2))
        self.assertTrue(all(e.calls == 1 for e in self.empties.values()))
        self.assertEqual(self.service.search(None, county="all")["status"], "invalid_argument")

    def test_lookup_place_routes_by_city(self):
        out = self.service.lookup_place("Din Tai Fung", "San Jose", instances=self.inst)
        self.assertEqual((out["status"], out["county"]), ("ok", "santa_clara"))
        self.assertTrue(all(e.calls == 0 for e in self.empties.values()))

    def test_health_dispatches_by_id_prefix(self):
        out = self.service.health("scc:PR0001", 5, instances=self.inst)
        self.assertEqual(out["status"], "ok")
        self.assertEqual(out["source_links"][0]["kind"], "official_pdf")
        self.assertEqual(self.service.health("zz:1")["status"], "invalid_argument")
        self.assertEqual(self.service.health("scc:PR0001", 21)["status"], "invalid_argument")


if __name__ == "__main__":
    unittest.main()
