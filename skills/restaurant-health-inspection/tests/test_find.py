"""Offline tests for choosing the right facility and reading its record. Synthetic rows."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from bayarea_health import match, service  # noqa: E402
from bayarea_health.adapters import marin, san_francisco, san_mateo  # noqa: E402
from bayarea_health.common import CachedFetcher, Settings, address_tokens  # noqa: E402


class County:
    """Answers like the real sources: every word must occur in the name / address."""

    def __init__(self, county, *rows, status=None, detail="ok"):
        self.county, self.rows, self.status, self.detail = county, rows, status, detail
        self.asked, self.opened = [], []

    def search(self, name, city, address, limit):
        self.asked.append((name, city, address))
        if self.status:
            return {"status": self.status, "message": "down", "sources": [], "warnings": []}
        hits = [{"restaurant_id": f"x:{n}", "name": r[0], "address": r[1], "city": r[2]} for n, r in enumerate(self.rows)
                if all(w.upper() in r[0] for w in (name or "").split())
                and all(w in r[1] for w in (address_tokens(address) if address else []))
                and (not city or r[2] == city.upper())]
        return {"status": "ok" if hits else "not_found", "candidates": hits[:limit], "sources": [], "warnings": []}

    def health(self, official_id, history):
        self.opened.append(official_id)
        return {"status": self.detail, "restaurant": {"name": self.rows[int(official_id)][0]}, "sources": [], "warnings": [],
                "inspections": [{"date": "2026-12-01", "result": "pass", "score": None}]}


def world(**counties):
    return {c: counties.get(c) or County(c) for c in service.ADAPTERS}


class TextTests(unittest.TestCase):
    def test_streets(self):
        def same(a, b):
            return match.same_street(match.street(a), match.street(b))

        for a, b in [("112 South B Street", "112 S B ST"), ("1 First St", "1 1ST ST"), ("5 Highway 1", "5 STATE ROUTE 1"),
                     ("De Anza Center, 1183 S De Anza Blvd", "1183 S DE ANZA BL"), ("9 O'Farrell St", "9 O FARRELL ST"),
                     ("2223 Business Cir #20", "2223 BUSINESS CL # 20"), ("1929 Broadway", "1929 BROADWAY A")]:
            self.assertTrue(same(a, b), (a, b))
        for a, b in [("112 S B St", "112 De Anza Blvd"), ("112 S B St", "112 N B ST"), ("112 S B St", "112 S BAYSHORE BL"),
                     ("12 1st St", "12 1ST AV"), ("112 S B St", "1112 S B ST")]:
            self.assertFalse(same(a, b), (a, b))

    def test_names(self):
        for sign, official in [("Haidilao", "HAI DI LAO"), ("L\u00e4derach", "LADERACH"), ("McDonald\u2019s", "MCDONALD'S RESTAURANT-898"),
                               ("Seapot Hot Pot & Bar", "SEAPOT"), ("Mrs. Fields Valley Fair", "MRS FIELDS"),
                               ("85\u00b0C Bakery", "85\u00b0C BAKERY CAFE")]:
            self.assertGreaterEqual(match.name_score(sign, official), match.SAME, sign)
        for sign, official in [("Rollati Ristorante", "ON A ROLL"), ("Safeway", "AFC SUSHI @ SAFEWAY #309"), ("SoHoMei", "PHOSURE"),
                               ("Onigilly - Valley Fair", "CAPITAL ONE WESTFIELD VALLEY FAIR"), ("Ume Tea", "PERFUME TEA")]:
            self.assertLess(match.name_score(sign, official), match.SIMILAR, sign)
        self.assertLess(match.name_score("The Kitchen", "THE BURGER KITCHEN"), match.SAME)

    def test_one_shared_word_is_only_a_candidate(self):
        for sign, official in [("Little Festive Lobby Bar", "THE LITTLE CHICKEN BURGERS LLC"),
                               ("Little Festive Lobby Bar", "LITTLE THAI RESTAURANT"),
                               ("Magnolia Rooftop Bar", "MAGNOLIA THAI")]:
            score = match.name_score(sign, official)
            self.assertTrue(match.CLOSE <= score < match.SAME, (sign, official, score))
        for sign, official in [("Floodcraft Taproom", "FLOODCRAFT LLC"), ("Home Coffee Roasters", "HOME CAFE"), ("Chipotle Mexican Grill", "CHIPOTLE DOWNTOWN"),
                               ("Little Sheep Hot Pot", "LITTLE SHEEP MONGOLIAN"), ("Panda Express", "PANDA EXPRESS 1234"),
                               ("La Palmera Family Mexican Restaurant - South Lake Union", "LA PALMERA #3")]:
            self.assertGreaterEqual(match.name_score(sign, official), match.SAME, (sign, official))

    def test_one_shared_word_gets_no_history(self):
        king = County("king", ("LITTLE THAI RESTAURANT", "4142 BROOKLYN AVE NE", "SEATTLE"))
        out = service.lookup_place("Little Festive Lobby Bar", "Seattle", instances={"king": king})
        self.assertEqual((out["status"], out["facilities"], king.opened), ("ambiguous", [], []))
        self.assertEqual([c["name"] for c in out["candidates"]], ["LITTLE THAI RESTAURANT"])

    def test_city_and_full_address(self):
        self.assertEqual(service.route_city("San Jos\u00e9, CA 95112")["county"], "santa_clara")
        self.assertEqual(service.route_city("South SF")["county"], "san_mateo")
        self.assertEqual(service.split_address("112 S B St, San Mateo, CA 94401")[1], "SAN MATEO")
        self.assertIsNone(service.split_address("200 Fremont St")[1])


class FindTests(unittest.TestCase):
    def test_address_decides_and_other_streets_are_dropped(self):
        smc = County("san_mateo", ("RAINBOW PIZZA", "112 DE ANZA BLVD", "SAN MATEO"), ("KAJIKEN USA", "112 S B ST", "SAN MATEO"))
        out = service.find("Kajiken", "San Mateo", "112 South B Street", instances=world(san_mateo=smc))
        self.assertEqual((out["status"], out["match_level"], [c["name"] for c in out["candidates"]]),
                         ("ok", "confirmed", ["KAJIKEN USA"]))
        out = service.find(None, "San Mateo", "112 S B St", instances=world(san_mateo=smc))
        self.assertEqual([c["name"] for c in out["candidates"]], ["KAJIKEN USA"])

    def test_every_county_gets_the_address(self):
        scc = County("santa_clara", ("UME TEA", "1 A ST", "SAN JOSE"), ("UME TEA", "2 B ST", "SAN JOSE"))
        inst = world(santa_clara=scc)
        out = service.lookup_place("Ume Tea", address="2 B St", instances=inst)
        self.assertEqual((out["match_level"], scc.opened), ("confirmed", ["1"]))
        self.assertTrue(all(c.asked[0][2] == "2 B St" for c in inst.values()))
        self.assertEqual(len(inst["contra_costa"].asked), 1)

    def test_unconfirmed_places_get_no_history(self):
        scc = County("santa_clara", ("STRATA", "181 E SANTA CLARA ST # 10", "SAN JOSE"), ("ROLLATI", "9 ELM ST", "SAN JOSE"))
        out = service.lookup_place("Rollati Ristorante", "San Jose", "181 E Santa Clara St", instances=world(santa_clara=scc))
        self.assertEqual((out["status"], out["facilities"], scc.opened), ("ambiguous", [], []))
        self.assertEqual({(c["name"], c["match"]["name"], c["match"]["address"]) for c in out["candidates"]},
                         {("STRATA", "different", "same"), ("ROLLATI", "same", "different")})

    def test_unit_and_city_differences(self):
        scc = County("santa_clara", ("EXAMPLE TEA", "5 MAIN ST # 10", "SAN JOSE"), ("EXAMPLE TEA", "5 MAIN ST # 20", "SAN JOSE"),
                     ("MRS FIELDS", "2855 STEVENS CREEK BL # 1096", "SANTA CLARA"))
        inst = world(santa_clara=scc)
        out = service.find("Example Tea", "San Jose", "5 Main St Ste 20", instances=inst)
        self.assertEqual([c["address"] for c in out["candidates"]], ["5 MAIN ST # 20"])
        out = service.find("Mrs. Fields", "San Jose", "2855 Stevens Creek Blvd", instances=inst)
        self.assertEqual(out["match_level"], "confirmed")
        self.assertIn("SANTA CLARA", " ".join(out["warnings"]))
        out = service.find("Mrs. Fields", "Santa Clara", "855 Stevens Creek Blvd Ste 1096", instances=inst)
        self.assertEqual(out["match_level"], "confirmed")
        # Same name only in another city: offered, not assumed.
        self.assertEqual(service.find("Mrs. Fields", "Cupertino", instances=inst)["match_level"], "candidates")

    def test_cross_county_match_and_missing_source(self):
        for query in (service.find, service.lookup_place):
            inst = {"king": County("king"), "snohomish": County("snohomish", ("TEA", "1 MAIN ST", "BOTHELL"))}
            self.assertEqual(query("Tea", "Bothell", instances=inst)["county"], "snohomish")
            inst["snohomish"] = County("snohomish", status="source_unavailable")
            self.assertEqual(query("Tea", "Bothell", instances=inst)["status"], "partial")

    def test_truncated_search_is_incomplete_even_without_hits(self):
        class Limited(County):
            def search(self, *args):
                return {"status": "not_found", "has_more": True, "warnings": ["Limit reached."]}

        for query, key in [(service.find, "has_more"), (service.lookup_place, "has_more_facilities")]:
            out = query("Tea", "Everett", instances={"snohomish": Limited("snohomish")})
            self.assertTrue(out[key])
            self.assertEqual(out["status"], "partial")
            self.assertIn("Limit reached.", out["warnings"])

    def test_partial_and_failed_counties_are_visible(self):
        scc = County("santa_clara", ("UME TEA", "1 A ST", "SAN JOSE"), detail="partial")
        out = service.lookup_place("Ume Tea", instances=world(santa_clara=scc))
        self.assertEqual((out["status"], out["counties"]["santa_clara"]["status"]), ("partial", "partial"))
        out = service.lookup_place("Ume Tea", instances=world(marin=County("marin", status="source_unavailable")))
        self.assertEqual((out["status"], out["facilities"]), ("partial", []))
        self.assertIn("marin", " ".join(out["warnings"]))

    def test_chinese_only_name_says_what_is_needed(self):
        out = service.find("\u9ca4\u9c7c\u95e8", "Milpitas", instances=world())
        self.assertEqual(out["status"], "not_found")
        self.assertIn("English", out["message"])


class RecordTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def fetcher(self, **kw):
        settings = Settings()
        settings.cache_path = Path(self.tmp.name) / "c.sqlite3"
        return CachedFetcher(settings, **kw)

    def sf(self, *rows):
        base = {"permit_number": "P1", "dba": "A CAFE", "street_address": "1 X ST"}
        return san_francisco.Adapter(self.fetcher(fetch=lambda u: [
            {**base, "inspection_date": f"{d}T00:00:00.000", "facility_rating_status": s, **more} for d, s, more in rows]))

    def test_sf_future_record_is_not_the_latest(self):
        a = self.sf(("2031-05-16", "Closure", {}), ("2026-06-24", "Pass", {}))
        out = service.health("sf:P1", 5, {"san_francisco": a})
        self.assertEqual([i["date"] for i in out["inspections"]], ["2026-06-24"])
        self.assertEqual(out["latest"]["placard"]["result"], "pass")
        self.assertIn("2031-05-16", " ".join(out["warnings"]))

    def test_sf_same_day_conflict_has_no_single_latest_result(self):
        a = self.sf(("2026-12-09", "Pass", {}), ("2026-12-09", "Conditional Pass", {"violation_count": "2", "violation_codes": "113996 - Cold food"}))
        out = service.health("sf:P1", 5, {"san_francisco": a})
        self.assertEqual(len({i["inspection_id"] for i in out["inspections"]}), 2)
        self.assertEqual((out["latest"]["placard"]["result"], out["latest"]["placard"]["same_day_results"]),
                         (None, ["conditional_pass", "pass"]))
        # A pass with nothing listed is clean; two counted but one readable is incomplete.
        self.assertEqual([(i["violations_complete"], i["violation_count"], i["violations_parsed"]) for i in out["inspections"]],
                         [(True, None, 0), (False, 2, 1)])

    def test_marin_reused_number_is_two_visits(self):
        row = {"business_id": "5", "business_name": "A", "formatted_address": "1 A St, Novato, CA 94945", "inspection_id": "9",
               "violation_id": "1", "placard": "GREEN"}
        a = marin.Adapter(self.fetcher(fetch=lambda u: [{**row, "inspection_date": "2026-04-01T11:15:00.000"},
                                                        {**row, "inspection_date": "2026-03-19T16:15:00.000"}]))
        out = a.health("5", 5)
        self.assertEqual([(i["date"], len(i["violations"])) for i in out["inspections"]], [("2026-04-01", 1), ("2026-03-19", 1)])

    def test_san_mateo_keeps_what_arrived(self):
        import json

        def post(url, form):
            out = []
            for act in json.loads(form["message"])["actions"]:
                method, value = act["params"]["method"], []
                if method == "getFacilityDetailsFromBLA":
                    value = {"smcehs_Address__r": {"smcehs_Location_Name__c": "A", "smcehs_Formula_Address__c": "1 A ST, COLMA, CA 94014"}}
                elif method == "getInspectionRecordList":
                    value = [{"visitId": "V1", "visitEndDateTime": "2026-05-07T10:00:00.000Z", "visitResult": "Pass"}]
                elif method == "getViolationRecordList":
                    value = [{"violationComment": "#23 mice"}]
                bad = method == "getFieldReadingRecordList"
                out.append({"id": act["id"], "state": "ERROR" if bad else "SUCCESS", "returnValue": {"returnValue": value}})
            return {"actions": out}

        out = san_mateo.Adapter(self.fetcher(post=post)).health("0f08y0000000Qi2AAE", 5)
        self.assertEqual(out["status"], "partial")
        self.assertEqual((len(out["inspections"][0]["violations"]), out["inspections"][0]["measurements"]), (1, None))
        self.assertIn("2026-05-07", " ".join(out["warnings"]))


if __name__ == "__main__":
    unittest.main()
