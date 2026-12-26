import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))

import server  # noqa: E402,F401 - Configure the query module path before importing.
import matching  # noqa: E402


class County:
    """Query by real API rules: each term must appear in the restaurant name or address."""

    def __init__(self, *rows, status=None):
        self.rows, self.status = rows, status

    def search(self, name, city, address, limit):
        if self.status:
            return {"status": self.status, "candidates": []}
        from bayarea_health.common import address_tokens
        hits = [{"restaurant_id": f"scc:{n}", "name": r[0], "address": r[1]} for n, r in enumerate(self.rows)
                if all(w.upper() in r[0] for w in (name or "").split())
                and all(w in r[1] for w in (address_tokens(address) if address else []))]
        return {"status": "ok" if hits else "not_found", "candidates": hits[:limit]}


def find(name, street, *rows, **kw):
    return matching.find(name, "San Jose", street, {"santa_clara": County(*rows, **kw)})


class NameTests(unittest.TestCase):
    def test_same_place_under_a_different_spelling(self):
        for google, official in [("Seapot Hot Pot & Bar", "SEAPOT"), ("Starbucks Coffee Company", "STARBUCKS COFFEE #20170"),
                                 ("Dunkin'", "DUNKIN DONUTS"), ("Lẩu Hải Sản", "LAU HAI SAN"), ("Maison Alyzée", "MAISON ALYZEE"),
                                 ("Home Eat汉家宴 - San Jose", "HOME EAT"), ("Huckleberry's Breakfast & Lunch", "HUCKLEBERRY'S"),
                                 ("Dindigul Thalappakatti Restaurant", "THALAPAKATTI RESTAURANT")]:
            self.assertGreaterEqual(matching.name_score(google, official, "San Jose"), 0.6, google)

    def test_generic_words_are_not_a_match(self):
        for google, official in [("Rollati Ristorante", "STRATA"), ("SoHoMei", "PHOSURE"), ("Golden Cafe", "SILVER CAFE"),
                                 ("Home Coffee", "STARBUCKS COFFEE"), ("The Kitchen", "NOODLE KITCHEN")]:
            self.assertLess(matching.name_score(google, official, "San Jose"), 0.6, google)


class FindTests(unittest.TestCase):
    def test_address_then_name(self):
        out = find("Seapot Hot Pot & Bar", "740 E El Camino Real", ("OTHER", "740 E EL CAMINO REAL"), ("SEAPOT", "740 E EL CAMINO REAL"))
        self.assertEqual((out["status"], out["restaurant_id"]), ("ok", "scc:1"))

    def test_unit_breaks_ties(self):
        out = find("Example Tea", "5 Main St Ste 20", ("EXAMPLE TEA", "5 MAIN ST # 10"), ("EXAMPLE TEA", "5 MAIN ST # 20"))
        self.assertEqual(out["restaurant_id"], "scc:1")
        self.assertIn("2 个", out["note"])

    def test_other_name_at_the_address_is_only_offered(self):
        out = find("Rollati Ristorante", "181 E Santa Clara St", ("STRATA", "181 E SANTA CLARA ST # 10"))
        self.assertEqual((out["status"], out["candidates"][0]["name"]), ("ambiguous", "STRATA"))

    def test_moved_or_mistyped_address(self):
        out = find("Huckleberry's Breakfast", "9 Wrong Rd", ("HUCKLEBERRY'S", "2071 CAMDEN AV"))
        self.assertEqual(out["status"], "ok")
        self.assertIn("2071 CAMDEN AV", out["note"])

    def test_chain_elsewhere_is_not_guessed(self):
        out = find("Starbucks", "9 Wrong Rd", ("STARBUCKS #1", "1 A ST"), ("STARBUCKS #2", "2 B ST"))
        self.assertEqual((out["status"], len(out["candidates"])), ("ambiguous", 2))

    def test_loosely_similar_name_elsewhere_is_not_a_match(self):
        self.assertEqual(find("Golden Dragon Palace", "9 Wrong Rd", ("GOLDEN GATE", "1 A ST"))["status"], "not_found")

    def test_outage_is_not_reported_as_missing(self):
        self.assertEqual(find("X Place", "1 A St", status="source_unavailable")["status"], "source_unavailable")


if __name__ == "__main__":
    unittest.main()
