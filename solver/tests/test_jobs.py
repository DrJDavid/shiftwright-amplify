"""The job runner, end to end on the demo store (Austin TX, the original repo's fixture)."""
import json
from pathlib import Path

import pytest

from shiftwright_solver import run

STORE = json.loads((Path(__file__).parent / "fixtures" / "demo_store.json").read_text())


@pytest.fixture(scope="module")
def built():
    out = run({"op": "solve", "config": STORE, "time_limit_s": 10})
    assert out["ok"], out.get("error")
    return out["result"]


def test_solve_returns_a_schedule_the_checker_passes(built):
    assert built["schedule"]["shifts"], "a staffed store gets shifts"
    assert built["validation"]["hard_count"] == 0
    assert built["validation"]["passed"] is True


def test_law_comes_from_the_data_not_the_request():
    cfg = dict(STORE, law_pack={"jurisdiction": {"state": "TX"}, "rules": [], "notes": []})
    out = run({"op": "law", "jurisdiction": cfg["store"]["jurisdiction"]})
    assert out["ok"], out.get("error")
    assert out["result"]["rules"], "Texas has federal rules at least"


def test_validate_round_trip(built):
    out = run({"op": "validate", "config": STORE, "schedule": built["schedule"]})
    assert out["ok"] and out["result"]["hard_count"] == 0


def test_fix_a_call_out(built):
    shift = next(s for s in built["schedule"]["shifts"] if s["day"] == 2)
    now = max(0, shift["start"] - 120)
    out = run({"op": "fix", "config": STORE, "schedule": built["schedule"], "day": 2, "now": now,
               "callouts": [{"employee_id": shift["employee_id"], "day": 2, "reported_at": now}]})
    assert out["ok"], out.get("error")
    assert "actions" in out["result"]


@pytest.mark.parametrize("job, words", [
    ({"op": "nope"}, "Unknown job"),
    ({"op": "solve"}, "missing 'config'"),
    ({"op": "solve", "config": {"store": 3}}, "bad value"),
    ("not a dict", "Unknown job"),
])
def test_bad_jobs_say_what_is_wrong(job, words):
    out = run(job)
    assert out["ok"] is False and words in out["error"]
