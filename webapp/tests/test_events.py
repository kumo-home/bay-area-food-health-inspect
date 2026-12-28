"""Offline testing; notes follow official wording. python3 -m unittest discover -s webapp/tests"""

import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))

import server  # noqa: E402
import events  # noqa: E402
from bayarea_health.common import SourceError  # noqa: E402


def scc(code, critical=True, comment=""):
    return {"code": code, "critical": critical, "comment": comment}


class TypeTests(unittest.TestCase):
    def test_only_major_ones_count_where_the_county_marks_them(self):
        found = [scc("K07"), scc("K23", False, "One dead fly."), scc("K14", False)]
        self.assertEqual(events.types("santa_clara", "conditional_pass", found), ["temp"])
        self.assertEqual(events.types("santa_clara", "conditional_pass", [scc("K14", False), scc("K06", False)]), ["sanitize", "hands"])

    def test_worst_comes_first(self):
        found = [scc("K06"), scc("K07"), scc("K23", True, "Live cockroaches and rodent droppings."), scc("K22")]
        self.assertEqual(events.types("santa_clara", "closure", found), ["sewage", "roach", "rodent", "temp", "hands"])

    def test_unmarked_county_uses_everything_and_does_not_guess_the_pest(self):
        found = [{"form_item": {"item": n}, "comment": None} for n in (23, 45, 14)]
        self.assertEqual(events.types("san_francisco", "conditional_pass", found), ["pest", "sanitize"])

    def test_san_mateo_reads_the_item_and_major_mark_from_the_text(self):
        found = [{"comment": "14M / Observed soiled slicer"}, {"comment": "6m / No soap"}]
        self.assertEqual(events.types("san_mateo", "conditional_pass", found), ["sanitize"])
        self.assertEqual(events.types("san_mateo", "conditional_pass", found[1:]), ["hands"])

    def test_permit_is_only_for_closures(self):
        permit = scc("K49", False)
        self.assertEqual(events.types("santa_clara", "closure", [permit]), ["permit"])
        self.assertEqual(events.types("santa_clara", "conditional_pass", [permit, scc("K06", False)]), ["hands"])

    def test_follow_up_without_violations_uses_the_general_comment(self):
        self.assertEqual(events.types("santa_clara", "closure", [], "Observed 4 dead cockroaches. Remain closed."), ["roach"])
        self.assertEqual(events.types("santa_clara", "closure", [], "Placard was covered."), [])


class SpeciesTests(unittest.TestCase):
    def test_words(self):
        for text, want in [
            ("Live roaches under sink", ["roach"]), ("cockraoches near the oven", ["roach"]), ("Fresh mouse droppings", ["rodent"]),
            ("cockroach droppings on shelf", ["roach"]), ("Several drain flies", ["fly"]),
            ("No live cockroaches observed", []), ("Approach the counter", []), ("Glue on fly strips and rodent traps", []),
            ("Dead rat. [CA] Eliminate cockroaches and flies.", ["rodent"]),
            ("1. Gnats at bar\n2. [COS] Removed dead mouse", ["fly"]),
        ]:
            self.assertEqual(events.species(text), want, text)

    def test_said_to_be_absent(self):
        for text, want in [
            ("No evidence of rodents, cockroaches, or flies observed", []), ("Cockroaches were not observed today", []),
            ("Rodent activity no longer exists", []), ("Treated for cockroaches 12/1 but no activity seen", []),
            ("If there is any cockroach activity, close the facility", []),
            ("No soap, dead cockroaches on floor", ["roach"]), ("Rodent droppings were not cleaned", ["rodent"]),
            ("Dead roaches but no live activity", ["roach"]), ("No rodents observed. Live cockroach at sink", ["roach"]),
        ]:
            self.assertEqual(events.species(text), want, text)


class ListTests(unittest.TestCase):
    ROW = {"restaurant_id": "scc:PR1", "date": "2026-12-01", "result": "closure"}

    def test_santa_clara_asks_in_one_go(self):
        asked = []

        class Fake:
            def _query(self, table, params, *_):
                asked.append(table)
                return ([{"inspection_id": "I1", "code": "K22", "critical": True}] if table == "violations"
                        else [{"inpsection_id": "I2", "inspection_comment": "Dead mouse found"}])
        rows = [{**self.ROW, "key": "scc:PR1|I1"}, {**self.ROW, "key": "scc:PR1|I2"}]
        self.assertTrue(events.annotate("santa_clara", rows, Fake()))
        self.assertEqual(([r["types"] for r in rows], asked), ([["sewage"], ["rodent"]], ["violations", "inspections"]))

    def test_same_day_visits_are_told_apart_by_result(self):
        class Fake:
            def _query(self, *_):
                return [{"permit_number": "1", "inspection_date": "2026-12-01T00:00:00", "facility_rating_status": s, "violation_codes": v}
                        for s, v in (("Closure", "114197 - Sewage"), ("Conditional Pass", "113996 - Cold"))]
        rows = [{"restaurant_id": "sf:1", "key": "sf:1|1:2026-12-01", "date": "2026-12-01", "result": r} for r in ("conditional_pass", "closure")]
        events.annotate("san_francisco", rows, Fake())
        self.assertEqual([r["types"] for r in rows], [["temp"], ["sewage"]])

    def test_outage_leaves_types_out_and_the_list_is_fetched_again_soon(self):
        class Fake:
            def _query(self, *_):
                raise SourceError("x")
        rows = [{**self.ROW, "key": "scc:PR1|I1", "county": "santa_clara"}]
        self.assertFalse(events.annotate("santa_clara", rows, Fake()))
        self.assertNotIn("types", server.group_recent(rows)[0]["events"][0])
        self.assertTrue(server.incomplete({"types_checked": False}))
        self.assertFalse(server.incomplete({"later_checked": True, "types_checked": True}))

    def test_a_source_that_cannot_be_asked_is_left_alone(self):
        self.assertTrue(events.annotate("alameda", [dict(self.ROW)], object()))

    def test_alameda_reads_every_page_and_goes_by_the_cut_titles(self):
        pages = [([{"Facility_ID": "FA1", "Activity_Date": "2026-06-01", "Service": 10, "Violation_Description": "Proper hot and cold holding temperatures"}], True),
                 ([{"Facility_ID": "FA1", "Activity_Date": "2026-06-01", "Service": 10, "Violation_Description": "No rodents, insects, birds, or animals"}], False)]

        class Fake:
            def _features(self, *_):
                return pages.pop(0)
        rows = [{"restaurant_id": "ala:FA1", "key": "ala:FA1|FA1:2026-06-01:10", "date": "2026-06-01", "result": "conditional_pass"}]
        self.assertTrue(events.annotate("alameda", rows, Fake()))
        self.assertEqual(rows[0]["types"], ["pest", "temp"])

    def test_big_lists_are_asked_in_parts_and_keep_their_order(self):
        class Fake:
            def _query(self, table, params, *_):
                return [{"inspection_id": i, "code": "K22" if i == "I0" else "K07", "critical": True} for i in re.findall(r"I\d+", params["$where"])]
        rows = [{**self.ROW, "key": f"scc:PR1|I{n}"} for n in range(300)]
        events.annotate("santa_clara", rows, Fake())
        self.assertEqual([r["types"] for r in rows], [["sewage"]] + [["temp"]] * 299)

    def test_single_place_records_are_typed_too(self):
        bad = {"result": "closure", "violations": [scc("K22")]}
        rows = [bad, {"result": "pass", "violations": [scc("K06")]}, {"result": "closure", "violations": None}]
        events.mark("santa_clara", rows)
        self.assertEqual([r.get("types") for r in rows], [["sewage"], None, None])

    def test_page_lists_the_same_types_in_the_same_order(self):
        source = (Path(server.__file__).parents[1] / "src/lib/events.ts").read_text(encoding="utf-8")
        king, bay = re.search(r"EVENT_TYPES: EventType\[\] = region\.rated\s*\? \[(.*?)\]\s*: \[(.*?)\]", source, re.S).groups()
        self.assertEqual(tuple(re.findall(r"'(\w+)'", bay)), (*events.ORDER, "other"))
        self.assertEqual(tuple(re.findall(r"'(\w+)'", king)), events.KING_ORDER)
        light = re.search(r"LIGHT: EventType\[\] = region\.rated \? \[(.*?)\]", source)[1]
        self.assertEqual(set(re.findall(r"'(\w+)'", light)), events.LIGHT)
