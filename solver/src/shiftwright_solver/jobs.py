"""One job in, one result out. No AWS here, so tests run it directly.

A job is a dict {"op": ..., ...}. The result is always a dict: {"ok": True, "op": ..., "result": ...}
or {"ok": False, "op": ..., "error": "plain sentence"}. Nothing in here touches the database:
the web app owns the store, sends its whole config, and decides what to save.

Ops:
    solve     {config, time_limit_s?, max_s?, plateau_s?, previous?} -> {schedule, validation}
              time_limit_s null (the default) = run until the week stops improving, within max_s
              (default SOLVE_MAX_S); a number = a fixed budget.
    validate  {config, schedule}                  -> validation
    fix       {config, schedule, callouts, day, now, outreach_mode?, declined_employee_ids?} -> fix plan
    explain   {config, schedule, gap}             -> [gap reason]
    conflicts {config}                            -> infeasibility | None
    law       {jurisdiction}                      -> law pack
"""
from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Any, Callable, Optional

# The cited law files ship next to the packages (solver/src/laws, /var/task/laws on Lambda).
os.environ.setdefault("SHIFTWRIGHT_LAWS_DIR", str(Path(__file__).resolve().parents[1] / "laws"))

from pydantic import ValidationError  # noqa: E402

from shiftwright_contracts.models import (  # noqa: E402
    CallOut,
    FixRequest,
    Gap,
    Jurisdiction,
    Schedule,
    StoreConfig,
)
from shiftwright_engine import explain_gap, find_conflicts, fix_day, solve_week  # noqa: E402
from shiftwright_laws import resolve as resolve_law  # noqa: E402
from shiftwright_validator import validate  # noqa: E402

from .rules import usable  # noqa: E402

# How long "until it stops improving" may run. The engine usually stops sooner, when a better week
# hasn't turned up for a while; this cap only bites while it is still improving. A store leader would
# rather wait a few minutes than get a worse week. A job may ask for more with max_s, up to what the
# Lambda has left (15 min timeout).
SOLVE_MAX_S = 600.0
# How long the day-by-day search keeps trying after its last better week before it calls the week done.
PLATEAU_S = 60.0
# Measured on the Austin demo store (Lambda, 3008 MB): patience 8 s stopped at ~50 s with an engine score of
# ~43,000; patience 60 s reached 39,774 (-8%) by 5 min and 37,876 (-12%, 9 fewer gaps) by 10 min.
FIX_LIMIT_S = 8.0


class JobError(Exception):
    """A job we can't run as sent. The message is shown to the store leader."""


def _config(job: dict) -> StoreConfig:
    """The store as sent, with its labor-law pack attached from data/laws (never from the request)."""
    cfg = StoreConfig.model_validate(job["config"])
    cfg = cfg.model_copy(deep=True)
    cfg.law_pack = resolve_law(cfg.store.jurisdiction)
    return cfg


def _dump(model: Any) -> Any:
    if model is None:
        return None
    if isinstance(model, list):
        return [_dump(m) for m in model]
    return model.model_dump(mode="json")


def _solve(job: dict, max_s: float) -> dict:
    cfg, notes = usable(_config(job))  # an incomplete rule is set aside with a note, never a failed build
    previous = Schedule.model_validate(job["previous"]) if job.get("previous") else None
    limit = job.get("time_limit_s")
    max_s = min(float(job.get("max_s") or SOLVE_MAX_S), max_s)
    if limit is None:
        patience = min(max(float(job.get("plateau_s") or PLATEAU_S), 2.0), 120.0)
        sched = solve_week(cfg, time_limit_s=None, previous=previous, plateau_s=patience, max_s=max_s)
    else:
        sched = solve_week(cfg, time_limit_s=min(float(limit), max_s), previous=previous)
    if notes:
        stats = dict(sched.solver_stats or {})
        stats["notes"] = list(stats.get("notes") or []) + notes
        sched = sched.model_copy(update={"solver_stats": stats})
    return {"schedule": _dump(sched), "validation": _dump(validate(cfg, sched))}


def _validate(job: dict, _max_s: float) -> dict:
    cfg = _config(job)
    return _dump(validate(cfg, Schedule.model_validate(job["schedule"])))


def _fix(job: dict, max_s: float) -> dict:
    req = FixRequest(
        config=_config(job),
        schedule=Schedule.model_validate(job["schedule"]),
        callouts=[CallOut.model_validate(c) for c in job.get("callouts", [])],
        day=int(job["day"]),
        now=int(job["now"]),
        declined_employee_ids=list(job.get("declined_employee_ids") or []),
        outreach_mode=job.get("outreach_mode"),
    )
    return _dump(fix_day(req, time_limit_s=min(FIX_LIMIT_S, max_s)))


def _explain(job: dict, _max_s: float) -> list:
    return _dump(explain_gap(_config(job), Schedule.model_validate(job["schedule"]), Gap.model_validate(job["gap"])))


def _conflicts(job: dict, max_s: float) -> Optional[dict]:
    return _dump(find_conflicts(_config(job), time_limit_s=min(10.0, max_s)))


def _law(job: dict, _max_s: float) -> dict:
    return _dump(resolve_law(Jurisdiction.model_validate(job["jurisdiction"])))


OPS: dict[str, Callable[[dict, float], Any]] = {
    "solve": _solve,
    "validate": _validate,
    "fix": _fix,
    "explain": _explain,
    "conflicts": _conflicts,
    "law": _law,
}


def run(job: dict, max_s: float = SOLVE_MAX_S) -> dict:
    """Run one job. Never raises: a bad request or an engine crash becomes {"ok": False, "error": ...}.

    `max_s` is the most any op may spend; the Lambda passes what is left of its own timeout."""
    op = job.get("op") if isinstance(job, dict) else None
    started = time.monotonic()
    out: dict[str, Any] = {"op": op}
    try:
        if op not in OPS:
            raise JobError(f"Unknown job {op!r}. Expected one of: {', '.join(OPS)}.")
        out["result"] = OPS[op](job, max(1.0, max_s))
        out["ok"] = True
    except JobError as e:
        out.update(ok=False, error=str(e))
    except KeyError as e:
        out.update(ok=False, error=f"The {op} job is missing {e.args[0]!r}.")
    except ValidationError as e:
        first = e.errors(include_url=False)[0]
        where = ".".join(str(p) for p in first["loc"])
        out.update(ok=False, error=f"The {op} job has a bad value at {where}: {first['msg']}.")
    except Exception as e:  # noqa: BLE001 - engine crash / MemoryError: say so plainly, nothing is saved
        out.update(ok=False, error=f"The schedule engine failed ({type(e).__name__}: {e}). Nothing was saved.")
    out["elapsed_s"] = round(time.monotonic() - started, 2)
    return out
