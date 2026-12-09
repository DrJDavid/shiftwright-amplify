// Turns what the solver Lambda has written to S3 for one job into the state the page shows.
// Pure (no AWS, no clock of its own) so it can be unit-tested with plain objects.
//
// The Lambda's protocol (solver/src/shiftwright_solver/handler.py):
//   status.json  {"state": "running", "started_at": epoch s, "deadline_at": epoch s}  when it starts
//   result.json  {"ok": true, "op": "solve", "result": {...}, ...}      when it finishes
//             or {"ok": false, "error": "plain sentence"}

import type { Schedule, ValidationReport } from "./schedule-types";

/** Past status.deadline_at (when Lambda stops the run) plus this, no result.json is coming. */
export const DEADLINE_GRACE_S = 30;
/** For a status.json without deadline_at: the Lambda's 15 min timeout plus the grace. */
export const ENGINE_TIMEOUT_S = 15 * 60 + DEADLINE_GRACE_S;
/** After this long without a status.json, the Lambda never picked the request up. */
export const PICKUP_TIMEOUT_S = 60;

export type JobView =
  | { state: "queued"; requested_at: number | null }
  | { state: "running"; started_at: number }
  | { state: "done"; schedule: Schedule; validation: ValidationReport; elapsed_s: number | null }
  | { state: "failed"; error: string };

export type JobFiles = {
  /** When request.json was written, epoch seconds (S3 LastModified), if known. */
  requestedAt: number | null;
  /** Parsed status.json, or null if it isn't there yet. */
  status: unknown;
  /** Parsed result.json, or null if it isn't there yet. */
  result: unknown;
  /** The current time, epoch seconds. */
  now: number;
};

const ENGINE_FAILED = "The schedule engine hit a problem and didn't finish this week. Try building again.";

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function jobState({ requestedAt, status, result, now }: JobFiles): JobView {
  if (result !== null && result !== undefined) {
    if (!isObject(result)) return { state: "failed", error: ENGINE_FAILED };
    if (result.ok === true) {
      const body = result.result;
      if (isObject(body) && isObject(body.schedule) && isObject(body.validation)) {
        return {
          state: "done",
          schedule: body.schedule as unknown as Schedule,
          validation: body.validation as unknown as ValidationReport,
          elapsed_s: num(result.elapsed_s),
        };
      }
      return { state: "failed", error: ENGINE_FAILED };
    }
    const error = typeof result.error === "string" && result.error.trim() ? result.error.trim() : ENGINE_FAILED;
    return { state: "failed", error };
  }

  const startedAt = isObject(status) ? num(status.started_at) : null;
  if (startedAt !== null) {
    const deadlineAt = isObject(status) ? num(status.deadline_at) : null;
    const giveUpAt = deadlineAt !== null ? deadlineAt + DEADLINE_GRACE_S : startedAt + ENGINE_TIMEOUT_S;
    if (now > giveUpAt) {
      return {
        state: "failed",
        error: "The schedule engine ran out of time before it finished this week. Try building again.",
      };
    }
    return { state: "running", started_at: startedAt };
  }

  if (requestedAt !== null && now - requestedAt > PICKUP_TIMEOUT_S) {
    return {
      state: "failed",
      error: "The schedule engine never started this build. It may not be connected yet. Try again in a few minutes.",
    };
  }
  return { state: "queued", requested_at: requestedAt };
}
