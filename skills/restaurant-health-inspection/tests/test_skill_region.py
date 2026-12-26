"""Exercise the actual CLI parser and routing with offline county responses."""

import io
import json
import sys
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import health_lookup  # noqa: E402
from bayarea_health import service  # noqa: E402


BAY = {"santa_clara", "san_francisco", "alameda", "san_mateo", "marin", "contra_costa"}
SEATTLE = {"king", "pierce", "kitsap", "snohomish"}


class EmptyCounty:
    def search(self, name, city, address, limit):
        return {"status": "not_found", "candidates": []}

    def recent(self, since, until, city, problems_only):
        return {"status": "ok", "items": []}

    def coverage(self):
        return {"status": "ok"}


class SkillRegionTests(unittest.TestCase):
    def cli(self, *args):
        output = io.StringIO()
        with patch.dict(service.EVERY, {c: EmptyCounty for c in service.EVERY}), redirect_stdout(output):
            health_lookup.main(list(args))
        return json.loads(output.getvalue())

    def test_no_scope_leaks_from_previous_turn(self):
        for command in ("lookup", "search"):
            args = (command, "--name", "Example Tea")
            metro = self.cli(*args, "--region", "seattle")
            self.assertEqual(set(metro["counties"]), SEATTLE)
            self.assertEqual(metro["status"], "not_found")
            default = self.cli(*args)
            self.assertEqual(set(default["counties"]), BAY)
            self.assertEqual(set(self.cli(*args, "--region", "bay_area")["counties"]), BAY)

    def test_specific_locations_and_conflicts(self):
        args = ("lookup", "--name", "Example Tea")
        self.assertEqual(self.cli(*args, "--city", "Seattle")["county"], "king")
        self.assertEqual(self.cli(*args, "--address", "1 Main St, Bellevue, WA 98004")["county"], "king")
        self.assertEqual(self.cli(*args, "--city", "San Jose")["county"], "santa_clara")
        self.assertEqual(self.cli(*args, "--region", "seattle", "--city", "San Jose")["status"],
                         "unsupported_county")

    def test_recent_and_coverage_respect_the_selected_region(self):
        self.assertEqual(set(self.cli("recent")["counties"]), BAY - {"contra_costa"})
        recent = self.cli("recent", "--region", "seattle")
        self.assertEqual(set(recent["counties"]), {"king"})
        self.assertTrue(any("Only King" in w for w in recent["warnings"]))
        self.assertEqual(set(self.cli("coverage", "--region", "seattle")["counties"]), SEATTLE)
