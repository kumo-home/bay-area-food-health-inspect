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


class JudgeTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.cases = Path(temp.name) / "cases.json"
        self.pred = Path(temp.name) / "pred.json"
        ids = ["A", "B", "C"]
        self.cases.write_text(json.dumps({"cases": [
            {"eval_id": i, "prompt": "p", "hard_checks": {}, "rubric": "r"} for i in ids]}))
        self.pred.write_text(json.dumps({"results": [{"eval_id": i, "answer": "x"} for i in ids]}))

    def judge(self, *replies):
        side = [r if isinstance(r, Exception) else
                {"candidates": [{"content": {"parts": [{"text": json.dumps(r)}]}}]} for r in replies]
        with mock.patch.object(runner, "gemini_request", side_effect=side) as call, redirect_stdout(io.StringIO()):
            missing = runner.judge_predictions(self.pred, self.cases, "judge-x", "k", 0, batch_size=2)
        return missing, call.call_count, json.loads(self.pred.read_text())["results"]

    def test_batches_and_records_the_judge(self):
        missing, calls, rows = self.judge(
            [{"eval_id": "B", "judge_score": 3, "judge_reason": "b"}, {"eval_id": "A", "judge_score": 5}],
            [{"eval_id": "C", "judge_score": 4.5}])
        self.assertEqual((missing, calls), (0, 2))
        self.assertEqual([r["judge_score"] for r in rows], [5, 3, 4.5])
        self.assertEqual({r["judge_model"] for r in rows}, {"judge-x"})

    def test_invalid_scores_stay_missing_and_resume(self):
        missing, _, rows = self.judge(
            [{"eval_id": "A", "judge_score": 9}, {"eval_id": "B", "judge_score": 2}], RuntimeError("503"))
        self.assertEqual(missing, 2)
        self.assertNotIn("judge_model", rows[0])
        missing, calls, rows = self.judge([{"eval_id": "A", "judge_score": 4}], [{"eval_id": "C", "judge_score": 4}])
        self.assertEqual((missing, calls, rows[1]["judge_score"]), (0, 2, 2))

    def test_daily_quota_stops_instead_of_burning_requests(self):
        missing, calls, _ = self.judge(runner.DailyQuotaError("quota"))
        self.assertEqual((missing, calls), (3, 1))
