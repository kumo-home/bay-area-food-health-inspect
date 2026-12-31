"""Offline tests for Snohomish, Pierce and Kitsap counties. Synthetic data in each county's shape."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from bayarea_health import service  # noqa: E402
from bayarea_health.adapters import kitsap, pierce, snohomish  # noqa: E402
from bayarea_health.common import CachedFetcher, Settings  # noqa: E402


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def fetcher(self, fetch=None):
        settings = Settings()
        settings.cache_path = Path(self.tmp.name) / "c.sqlite3"
        return CachedFetcher(settings, fetch=fetch)


# ---------- Snohomish ----------


def facility(n, name, address, city="LYNNWOOD"):
    return {"FacilityId": f"FA{n:07}", "FacilityName": name, "Address": address, "CityStateZip": f"{city} WA 98036-1111 "}


class SnohomishTests(Base):
    def adapter(self, rows, programs=(), inspections=None):
        self.posted = []

        def post(url, body):
            self.posted.append(body)
            return rows(body) if callable(rows) else rows

        def fetch(url):
            if "/facilityDetail?" in url:
                return [facility(1, "EXAMPLE MARKET", "100 MAIN ST ")]
            return list(programs) if "/programs?" in url else inspections[url.rsplit("=", 1)[1]]

        return snohomish.Adapter(self.fetcher(fetch), post=post)

    def test_unit_after_the_number_is_put_right(self):
        for raw, want in (("4615 196TH ST #124 STE ", "4615 196TH ST #124"), ("9605 EVERGREEN WAY E STE ", "9605 EVERGREEN WAY #E"),
                          ("10430 19TH AVE 1 # ", "10430 19TH AVE #1"), ("100 MAIN ST ", "100 MAIN ST"), ("100 MAIN ST STE", "100 MAIN ST")):
            self.assertEqual(snohomish.clean_address(raw), want)

    def test_missing_direction_still_confirms_and_other_numbers_are_dropped(self):
        a = self.adapter([facility(1, "EXAMPLE TERIYAKI", "4615 196TH ST #124 STE "), facility(2, "EXAMPLE DELI", "4700 196TH ST ")])
        out = service.find("Example Teriyaki", address="4615 196th St SW #124, Lynnwood, WA 98036", instances={"snohomish": a})
        self.assertEqual((out["match_level"], out["candidates"][0]["restaurant_id"]), ("confirmed", "sno:FA0000001"))
        self.assertEqual(self.posted[0], {"StreetName": "%196TH%", "City": "LYNNWOOD"})

    def test_lettered_street_can_be_searched(self):
        a = self.adapter([facility(1, "EXAMPLE SUBS", "1001 AVENUE D ", "SNOHOMISH")])
        self.assertEqual(a.search(None, "Snohomish", "1001 Ave D", 5)["status"], "ok")
        self.assertEqual(self.posted[0]["StreetName"], "%AV%D%")

    def test_full_page_is_split_by_first_letter(self):
        page = [facility(n, f"SHOP {n}", "9 HIGHWAY 99 ") for n in range(50)]
        a = self.adapter(lambda b: [facility(99, "ZED CAFE", "14608 HIGHWAY 99 ")] if b.get("FacilityName") == "[T-Z]%"
                         else [] if b.get("FacilityName") else page)
        out = a.search(None, "Lynnwood", "14608 Highway 99", 5)
        self.assertEqual([c["name"] for c in out["candidates"]], ["ZED CAFE"])
        self.assertFalse(out["has_more"])

    def test_history_merges_departments_and_claims_no_result(self):
        bad = {"violation_code": "04", "violation_description": "04 - Hands washed as required", "v_memo": "Raw beef, then lettuce."}
        low = {"violation_code": "34", "violation_description": "34 - Wiping cloths", "v_memo": "No sanitizer."}
        a = self.adapter([], [{"ProgramId": "PR1", "ProgramIdentifier": "Deli"}, {"ProgramId": "PR2", "ProgramIdentifier": "Bakery"}], {
            "PR1": [{"activity_date": "2026-10-01T00:00:00", "service": "ROUTINE INSPECTION", "score": 30, "violations": [bad, low]}],
            "PR2": [{"activity_date": "2026-11-01T00:00:00", "service": "ROUTINE INSPECTION", "score": 0, "violations": []}]})
        out = service.health("sno:FA0000001", 5, {"snohomish": a})
        self.assertEqual(out["restaurant"]["name"], "EXAMPLE MARKET")
        first, second = out["inspections"]
        self.assertEqual((first["program"], first["penalty_points"], first["violations"]), ("Bakery", 0, []))
        self.assertEqual((second["program"], second["score"], second["penalty_points"], second["result"]), ("Deli", None, 30, "unknown"))
        self.assertEqual([(v["code"], v["critical"], v["comment"]) for v in second["violations"]],
                         [("04", True, "Raw beef, then lettuce."), ("34", False, "No sanitizer.")])
        self.assertNotIn("placard", out["latest"])
        self.assertEqual(out["latest"]["inspection"]["penalty_points"], 0)


# ---------- Kitsap ----------


KITSAP_PAGE = """<h1>Food establishment scores</h1><table class="kph-grid" id="GridViewAppStatus">
<tr class="kph-head"><th scope="col">Date</th><th>Score</th><th>City</th><th>Description</th></tr>
<tr><td class="c-title c-nowrap">10/29/2026</td><td class="c-score">81.25</td><td>SILVERDALE</td><td>ROUTINE INSPECTION. ESTABLISHMENT CLOSURE: closed during
 inspection. <span style="color:Red">Inadequate handwashing.</span> PIC certified, code compliant. </td></tr>
<tr><td>03/03/2026</td><td>100</td><td>SILVERDALE</td><td>ROUTINE INSPECTION. No violations present at time of inspection.</td></tr>
<tr><td>01/05/2026</td><td>N/A</td><td>SILVERDALE</td><td>Inspection attempted.</td></tr></table>"""


class KitsapTests(Base):
    def adapter(self, page=KITSAP_PAGE):
        row = {"EstID": "KC1    ", "EstName": "EXAMPLE BUFFET", "Street": "9960 SILVERDALE WAY NW", "Address2": None,
               "City": "SILVERDALE", "Zipcode": "98383", "Type": "RESTAURANT", "SafetyCategory": "NEEDS IMPROVEMENT"}
        other = {**row, "EstID": "KC10   ", "EstName": "EXAMPLE CAFE"}
        return kitsap.Adapter(self.fetcher(lambda url: {"features": [
            {"attributes": other, "geometry": None}, {"attributes": row, "geometry": {"x": -122.6, "y": 47.6}}]}), get_page=lambda url: page)

    def test_history_keeps_closure_score_and_violations(self):
        out = service.health("kitsap:KC1", 5, {"kitsap": self.adapter()})
        self.assertEqual((out["restaurant"]["name"], out["restaurant"]["rating"]), ("EXAMPLE BUFFET", "NEEDS IMPROVEMENT"))
        worst, clean, none = out["inspections"]
        self.assertEqual((worst["date"], worst["result"], worst["score"]), ("2026-10-29", "closure", 81.25))
        self.assertEqual([v["description"] for v in worst["violations"]], ["Inadequate handwashing", "PIC certified, code compliant"])
        self.assertEqual((clean["result"], clean["score"], clean["violations"]), ("unknown", 100, []))
        self.assertEqual((none["type"], none["score"]), ("Inspection attempted", None))
        self.assertNotIn("placard", out["latest"])
        self.assertIn("EstID=KC1", out["source_links"][0]["url"])

    def test_changed_page_is_an_error_not_a_clean_record(self):
        self.assertEqual(self.adapter("<html>Maintenance</html>").health("KC1", 5)["status"], "source_unavailable")
        self.assertEqual(self.adapter("<h1>Food establishment scores</h1>").health("KC1", 5)["status"], "source_unavailable")
        self.assertEqual(self.adapter("For the establishment selected, there are no inspection scores available at this time.")
                         .health("KC1", 5)["status"], "no_inspections")

    def test_a_few_ids_are_lower_case(self):
        row = {"EstID": "kc0652 ", "EstName": "EXAMPLE DELI"}
        fetcher = self.fetcher(lambda url: {"features": [{"attributes": row}] if "KC0652" in url else []})
        out = kitsap.Adapter(fetcher, get_page=lambda url: KITSAP_PAGE).health("kc0652", 5)
        self.assertEqual((out["status"], out["restaurant"]["official_id"]), ("ok", "kc0652"))


# ---------- Pierce ----------


FORM = '<input type="hidden" name="__VIEWSTATE" value="s1" /><input name="ctl00$PlaceHolderMain$refFoodFacilitySearchForm$txtZipCode" type="text" />'


def grid(*rows, pages=""):
    out = FORM
    for n, (permit, name, street) in enumerate(rows, 2):
        p = f"ctl00_PlaceHolderMain_gdvRefLicenseeList_ctl{n:02}_"
        out += (f'<a id="{p}lnkBusinessName" href="x"><span>{name}</span></a><span id="{p}lblBusiName2">Restaurant</span>'
                f'<a id="{p}lnkLicenseRefNumber" href="x">{permit}</a>'
                f'<span id="{p}lblAddress">{street}<br/> Tacoma&nbsp;WA&nbsp;98409<br/></span><span id="{p}lblCity">Tacoma</span>'
                f'<span id="{p}lblZip">98409</span>')
    return out + pages


def detail(visits, last, points):
    p = "ctl00_PlaceHolderMain_"
    out = (f'<span id="{p}lblPropertyInfo">EXAMPLE PHO</span><span id="{p}foodFacilityGeneralInfo_lblLicenseeNumberValue">PR0000001</span>'
           f'<span id="{p}foodFacilityGeneralInfo_lblAddressValue">12 S 38th ST<br/> Tacoma&nbsp;WA&nbsp;98409<br/> United States</span>'
           f'<span id="{p}lblLastInspectionDateValue">{last}</span><span id="{p}lblScoreValue">{points}</span>'
           f'<span id="{p}lblGradeValue">Great</span>')
    for n, (day, result, visit) in enumerate(visits, 2):
        q = f"{p}gdvPreviousInspectionList_ctl{n:02}_"
        out += (f'<span id="{q}lblInspectionDate">{day}</span><span id="{q}lblInspectionTypeText">Routine Inspection</span>'
                f'<span id="{q}lblInspectionResult">{result}</span><span id="{q}lblInspectionID">{visit}</span>')
    return out + f"<span>Showing 1-{len(visits)} of 14</span>"


MEETS, AGAIN = "Meets TPCHD Minimum Health Standards", "A Reinspection is Required"
CLOSED = "FSE is Closed Until Approved to Reopen by TPCHD"


class PierceTests(Base):
    def adapter(self, *pages):
        self.sent, queue = [], list(pages)

        class Fake:
            def open(_, url, form=None):
                self.sent.append((url, form))
                return queue.pop(0)

        return pierce.Adapter(self.fetcher(), session_factory=Fake)

    def test_search_reads_every_page(self):
        link = '<a href="javascript:__doPostBack(&#39;ctl00$gdvRefLicenseeList$ctl13$ctl03&#39;,&#39;&#39;)">2</a>'
        a = self.adapter(FORM, grid(("PR0000001", "EXAMPLE PHO", "12 S 38th ST"), pages=link), grid(("FEP2025-00001", "EXAMPLE PHO", "9 Elm ST")))
        out = a.search("Example Pho", "Tacoma", None, 10)
        self.assertEqual([c["official_id"] for c in out["candidates"]], ["PR0000001", "FEP2025-00001"])
        self.assertEqual((out["candidates"][0]["address"], out["candidates"][0]["postal_code"]), ("12 S 38th ST", "98409"))
        first = self.sent[1][1]
        self.assertEqual((first[pierce.FORM + "txtBusiName"], first["__VIEWSTATE"]), ("%EXAMPLE%PHO%", "s1"))
        self.assertEqual(self.sent[2][1]["__EVENTTARGET"], "ctl00$gdvRefLicenseeList$ctl13$ctl03")

    def test_single_hit_opens_the_page_once(self):
        a = self.adapter(FORM, detail([("07/01/2026", MEETS, "11")], "07/01/2026", "5"))
        out = service.lookup_place("Example Pho", "Tacoma", "12 S 38th St", instances={"pierce": a})
        self.assertEqual((out["match_level"], len(self.sent)), ("confirmed", 2))
        self.assertEqual(out["facilities"][0]["inspections"][0]["red_points"], 5)

    def test_single_hit_respects_detail_expiry(self):
        a = self.adapter(FORM, detail([("07/01/2026", MEETS, "11")], "07/01/2026", "5"),
                         detail([("07/10/2026", CLOSED, "12")], "07/10/2026", "0"))
        a.fetcher.clock = lambda: 1000
        a.search(None, "Tacoma", "12", 5)
        self.assertEqual(self.sent[1][1][pierce.FORM + "txtAddress1"], "12")
        self.assertEqual(a.health("PR0000001", 5)["inspections"][0]["result"], "pass")
        self.assertEqual(len(self.sent), 2)
        a.fetcher.clock = lambda: 1000 + 14 * 86400
        current = a.health("PR0000001", 5)
        self.assertEqual(current["inspections"][0]["result"], "closure")
        self.assertEqual(len(self.sent), 3)

    def test_results_points_and_missing_violations(self):
        a = self.adapter(detail([("12/18/2026", "Scheduled", "15"), ("07/01/2026", MEETS, "14"), ("01/22/2026", CLOSED, "13"),
                                 ("01/12/2026", AGAIN, "12"), ("01/02/2026", "NOT APPLICABLE", "11")], "07/01/2026", "5"))
        out = service.health("pierce:PR0000001", 10, {"pierce": a})
        self.assertEqual([i["result"] for i in out["inspections"]], ["pass", "closure", "unsatisfactory", "unknown"])
        self.assertEqual([i["red_points"] for i in out["inspections"]], [5, None, None, None])
        self.assertTrue(all(i["violations"] is None and i["score"] is None for i in out["inspections"]))
        self.assertTrue(out["has_more_history"])
        self.assertTrue(any("2026-12-18" in w for w in out["warnings"]))
        self.assertIn("InspId=14", out["source_links"][0]["url"])

    def test_two_visits_on_the_newest_day_leave_the_points_out(self):
        a = self.adapter(detail([("07/01/2026", MEETS, "14"), ("07/01/2026", AGAIN, "13")], "07/01/2026", "5"))
        self.assertEqual([i["red_points"] for i in a.health("PR0000001", 5)["inspections"]], [None, None])

    def test_report_downloads_the_chosen_day(self):
        a = self.adapter(detail([("07/01/2026", MEETS, "14"), ("01/12/2026", AGAIN, "12")], "07/01/2026", "5"))
        out = a.report("PR0000001", "2026-01-12", pdf_fetch=lambda url: b"%PDF-1.4 " + url.encode())
        self.assertEqual((out["status"], len(out["reports"]), out["reports"][0]["inspection_id"]), ("ok", 1, "12"))
        self.assertTrue(Path(out["reports"][0]["pdf_path"]).read_bytes().startswith(b"%PDF"))

    def test_error_page_is_not_an_empty_result(self):
        self.assertEqual(self.adapter(FORM, "<html>Error</html>").search("X Cafe", None, None, 5)["status"], "source_unavailable")
        none = self.adapter(FORM, "Your search returned no results")
        self.assertEqual(none.search("X Cafe", None, None, 5)["status"], "not_found")


# ---------- shared ----------


class RoutingTests(Base):
    def test_cities_and_towns_on_the_line(self):
        for city, county in (("Everett", "snohomish"), ("Tacoma, WA", "pierce"), ("Bainbridge Island", "kitsap"), ("Bothell", "king")):
            self.assertEqual(service.route_city(city)["county"], county)
        self.assertEqual(service._question("X", "Bothell", None, None)[1]["counties"], ["king", "snohomish"])
        self.assertEqual(service._question("X", "Bothell", None, "king")[1]["counties"], ["king"])
        self.assertEqual(service._question("X", "Auburn, WA", None, None)[1]["counties"], ["king", "pierce"])

    def test_state_conflicts_stop_before_search(self):
        for city, address, county in [
            ("Auburn", "123 Main St, Auburn, CA 95603", None),
            (None, "123 Main St, Auburn, CA 95603", None),
            (None, "123 Main St, Redmond, OR 97756", None),
            ("San Jose, CA", None, "king"),
            ("Auburn, WA", "123 Main St, Auburn, CA 95603", "king"),
        ]:
            with self.subTest(city=city, address=address, county=county):
                err, q = service._question("Example", city, address, county, "seattle")
                self.assertFalse(q)
                self.assertIn(err["status"], ("invalid_argument", "unknown_city", "unsupported_county"))

    def test_street_words_are_not_states(self):
        for city, address, county, expected in [
            ("Seattle", "5508 35th Ave NE 98105", None, "king"),
            ("Seattle", "5508 35th Ave NE, 98105-1234", None, "king"),
            ("Seattle", "5508 35th Ave, NE", None, "king"),
            (None, "5508 35th Ave NE 98105", "king", "king"),
            ("Seattle", "600 Main St, Unit IN", None, "king"),
            ("Cupertino", "10100 Oak Ct 95014", None, "santa_clara"),
            ("Cupertino", "Oak Plaza, 10100 Oak Ct", None, "santa_clara"),
        ]:
            with self.subTest(city=city, address=address):
                err, q = service._question("Example", city, address, county)
                self.assertIsNone(err)
                self.assertEqual(q["counties"], [expected])

    def test_other_states_are_still_refused(self):
        for address in ("1 Main St, Omaha, NE 68102", "1 Main St, Omaha, NE", "1 Main St, Hartford CT", "1 Main St, Austin, TX 78701"):
            for county in (None, "king"):
                with self.subTest(address=address, county=county):
                    err, _ = service._question("Example", None, address, county)
                    self.assertEqual(err["status"], "unsupported_county")

    def test_given_county_covers_an_unlisted_place(self):
        address = "12609 Renton Ave S, Skyway, WA 98178"
        self.assertEqual(service._question("X", None, address, "king")[1]["counties"], ["king"])
        self.assertEqual(service._question("X", None, address, None)[0]["status"], "unknown_city")
        self.assertEqual(service._question("X", None, address, "santa_clara")[0]["status"], "unsupported_county")

    def test_washington_is_not_part_of_all(self):
        counties = service._question("X", None, None, "all")[1]["counties"]
        self.assertFalse({"king", "snohomish", "pierce", "kitsap"} & set(counties))

    def test_no_list_by_date(self):
        a = snohomish.Adapter(self.fetcher())
        out = service.recent_window("snohomish", instances={"snohomish": a})
        self.assertEqual(out["counties"]["snohomish"]["status"], "not_supported")


if __name__ == "__main__":
    unittest.main()
