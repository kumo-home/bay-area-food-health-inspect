"""Offline checks for run isolation; no real predictions, keys or API calls."""

import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

import run_gemini_eval as runner


class RunIsolationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.cases = self.root / "cases.json"
        self.cases.write_text(json.dumps({"cases": [
            {"eval_id": "A", "hard_checks": {"expected_county": "santa_clara"}},
            {"eval_id": "B", "hard_checks": {"expected_county": "marin"}},
        ]}))

    def dry_run(self, *args):
        argv = ["eval", "--mode", "skill", "--cases", str(self.cases), "--dry-run", *args]
        output = io.StringIO()
        with mock.patch.object(runner, "ROOT", self.root), mock.patch.object(sys, "argv", argv), \
                mock.patch.object(runner, "load_dotenv"), mock.patch.dict(os.environ, {}, clear=True), \
                mock.patch.object(runner, "gemini_request", side_effect=AssertionError("unexpected API call")), \
                redirect_stdout(output), redirect_stderr(output):
            runner.main()
        return output.getvalue()

    def test_historical_full_and_subset_runs_have_separate_paths(self):
        results = self.root / "data" / "benchmark" / "results"
        results.mkdir(parents=True)
        prefix = "pred_skill_gemini-3.5-flash-lite"
        historical = results / f"{prefix}.json"
        historical.write_text('{"results":[{"eval_id":"A"},{"eval_id":"B"}]}')
        self.assertIn(f"{prefix}_local.json", self.dry_run())
        self.assertIn(f"{prefix}_v2.json", self.dry_run("--tag", "v2"))
        self.assertIn(f"{prefix}_v2_scc.json", self.dry_run("--tag", "v2", "--only-scc"))
        smoke = self.dry_run("--tag", "v2", "--limit", "1")
        self.assertIn(f"{prefix}_v2_limit1.json", smoke)
        self.assertIn("Cases=1 | Done=0 | Todo=1", smoke)
        self.assertEqual(list(results.iterdir()), [historical])
        with self.assertRaises(SystemExit):
            self.dry_run("--limit", "1", "--out", str(historical))

    def test_resume_only_the_selected_file(self):
        out = self.root / "resume.json"
        out.write_text('{"results":[{"eval_id":"A"}]}')
        self.assertIn("Cases=2 | Done=1 | Todo=1", self.dry_run("--out", str(out)))
