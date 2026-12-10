import "server-only";

import { PICKUP_TIMEOUT_S, jobState, type JobView } from "@/lib/job-state";
import type { Schedule, ValidationReport } from "@/lib/contracts";
import { putRequest, readJob, type JobObjects } from "./jobs";
import type { SignedIn } from "./session";

// Week builds that outlive the tab that started them.
//
// startBuild writes the S3 job, then records a 'running' row in public.builds. Whoever next reads
// the job (the page polling GET /api/jobs/<id>, or reconcileBuilds when a workspace loads) settles
// it: a finished schedule is saved to public.schedules (once: job_id is unique) and the row is
// marked 'done'; a failed job marks it 'failed' with the engine's plain-words error. Every call
// goes out with the caller's own token, so row-level security applies to all of it.

export type RunningBuild = { jobId: string; started_at: string };

type StartableStore = { id: string; config: unknown };

/** The store has hours and staff, so there is something to build. */
export function buildable(config: unknown): boolean {
  const c = config as { employees?: unknown[]; store?: unknown } | null;
  return Boolean(c?.store) && Array.isArray(c?.employees) && c.employees.length > 0;
}

/**
 * Start building the week for one of the caller's stores (already loaded through RLS). Writes
 * jobs/<uid>/<jobId>/request.json for the solver Lambda, then records the running build.
 * `recorded` is false when the job started but its builds row couldn't be written: the build
 * still runs and the polling page still saves it, but a reload won't find it.
 */
export async function startBuild(me: SignedIn, store: StartableStore) {
  const jobId = crypto.randomUUID();
  // time_limit_s null: let the engine run until it stops improving (up to 10 minutes by default).
  await putRequest(me.uid, jobId, { op: "solve", config: store.config, time_limit_s: null }, store.id);
  const { error } = await me.db.from("builds").insert({ store_id: store.id, job_id: jobId, state: "running" });
  if (error) console.error("record build", error);
  return { jobId, recorded: !error };
}

/** Save a finished week once. A repeat save of the same job is ignored (job_id is unique). */
export async function saveSchedule(
  me: SignedIn,
  storeId: string,
  jobId: string,
  schedule: Schedule,
  validation: ValidationReport,
): Promise<boolean> {
  const { error } = await me.db.from("schedules").upsert(
    { store_id: storeId, job_id: jobId, schedule, validation },
    { onConflict: "job_id", ignoreDuplicates: true },
  );
  if (error) console.error("save schedule", error);
  return !error;
}

/** When the engine finished, from result.json's finished_at (epoch s), else now. ISO string. */
export function finishedAt(result: unknown, nowS: number): string {
  const f = (result as { finished_at?: unknown } | null)?.finished_at;
  const s = typeof f === "number" && Number.isFinite(f) ? f : nowS;
  return new Date(s * 1000).toISOString();
}

async function markBuild(me: SignedIn, jobId: string, patch: { state: "done" | "failed"; error?: string; finished_at: string }) {
  // Only a running row changes, so a second settle of the same job does nothing.
  const { error } = await me.db.from("builds").update(patch).eq("job_id", jobId).eq("state", "running");
  if (error) console.error("mark build", error);
}

/**
 * Act on what a job's S3 files say. "done": save the schedule, then mark the build done (left
 * running if the save failed, so the next read tries again). "failed": mark the build failed.
 * Anything else changes nothing. `saved` is only meaningful for "done".
 */
export async function settleJob(
  me: SignedIn,
  jobId: string,
  storeId: string | null,
  view: JobView,
  result: unknown,
  nowS: number,
): Promise<{ saved: boolean }> {
  if (view.state === "failed") {
    await markBuild(me, jobId, { state: "failed", error: view.error, finished_at: finishedAt(result, nowS) });
    return { saved: false };
  }
  if (view.state !== "done") return { saved: false };
  if (!storeId) return { saved: false };
  const saved = await saveSchedule(me, storeId, jobId, view.schedule, view.validation);
  if (saved) await markBuild(me, jobId, { state: "done", finished_at: finishedAt(result, nowS) });
  return { saved };
}

/** Read a job and settle it: the one path both GET /api/jobs/<id> and reconcileBuilds use. */
export async function checkJob(me: SignedIn, jobId: string, storeId?: string) {
  const job: JobObjects | null = await readJob(me.uid, jobId);
  if (!job) return null;
  const now = Date.now() / 1000;
  const view = jobState({ ...job, now });
  const { saved } = await settleJob(me, jobId, storeId ?? job.storeId, view, job.result, now);
  return { view, saved };
}

const LOST = "We lost track of this build. Try building again.";

/**
 * Settle every 'running' build of one store from S3, then answer the newest one still running
 * (or null). Finished schedules are saved exactly as GET /api/jobs/<id> saves them. A build whose
 * job can't be found past the pickup timeout is marked failed. Throws JobsNotConnected when the
 * bucket isn't connected; the caller decides what to show.
 */
export async function reconcileBuilds(me: SignedIn, storeId: string): Promise<RunningBuild | null> {
  const { data, error } = await me.db
    .from("builds")
    .select("job_id, created_at")
    .eq("store_id", storeId)
    .eq("state", "running")
    .order("created_at", { ascending: false });
  if (error) {
    console.error("load running builds", error);
    return null;
  }
  const rows = (data ?? []) as { job_id: string; created_at: string }[];

  const still = await Promise.all(
    rows.map(async (row) => {
      const checked = await checkJob(me, row.job_id, storeId);
      if (!checked) {
        const ageS = (Date.now() - Date.parse(row.created_at)) / 1000;
        if (ageS > PICKUP_TIMEOUT_S) {
          await markBuild(me, row.job_id, { state: "failed", error: LOST, finished_at: new Date().toISOString() });
          return null;
        }
        return row;
      }
      // Done or failed: settled. (A done build whose save failed stays 'running' in the table so
      // the next load retries the save, but it isn't reported as running: the engine is finished.)
      return checked.view.state === "queued" || checked.view.state === "running" ? row : null;
    }),
  );

  const newest = still.find((r) => r !== null);
  return newest ? { jobId: newest.job_id, started_at: newest.created_at } : null;
}
