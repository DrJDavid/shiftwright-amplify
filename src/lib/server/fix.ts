import "server-only";

import type { LawPack, Schedule, StoreConfig, ValidationReport } from "@/lib/contracts";
import {
  daySteps,
  engineCallouts,
  fixJobState,
  type CalloutRow,
  type FixInput,
  type FixJobView,
  type PlanSummary,
} from "@/lib/workspace/repair";
import { JobsNotConnected, putRequest, readJob } from "./jobs";
import { NotConfigured, type SignedIn } from "./session";

// Call-out repair on the server. A fix runs as an S3 job like a week build (the solver Lambda's
// `fix` op, about 8 s on the engine), recorded in public.callouts so a reload finds it. Reads and
// writes go out with the caller's own token, so row-level security applies to all of it.

const COLUMNS =
  "id, store_id, schedule_id, day, now_minute, people, declined_employee_ids, job_id, state, plan, error, applied_schedule_id, created_at, planned_at, applied_at";

/** Something the leader can act on, said plainly (the route answers it with `status`). */
export class FixProblem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

type NewestWeek = { id: string; schedule: Schedule; validation: ValidationReport };

/** The store's newest saved week: the one the workspace shows and a fix repairs. */
export async function newestWeek(me: SignedIn, storeId: string): Promise<NewestWeek | null> {
  const { data, error } = await me.db
    .from("schedules")
    .select("id, schedule, validation")
    .eq("store_id", storeId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`load schedule: ${error.message ?? String(error)}`);
  return (data as NewestWeek | null) ?? null;
}

function fixJob(config: unknown, schedule: Schedule, input: FixInput, declined: string[]) {
  return {
    op: "fix",
    config,
    schedule,
    callouts: engineCallouts(input),
    day: input.day,
    now: input.now,
    declined_employee_ids: declined,
    // null: the engine prices call-ins with the cheaper legal way to send offers and says which.
    outreach_mode: null,
  };
}

/** Write the fix job for the solver Lambda, then record the call-out. */
export async function startFix(
  me: SignedIn,
  store: { id: string; config: unknown },
  week: NewestWeek,
  input: FixInput,
): Promise<{ calloutId: string; jobId: string }> {
  const jobId = crypto.randomUUID();
  await putRequest(me.uid, jobId, fixJob(store.config, week.schedule, input, []), store.id);
  const { data, error } = await me.db
    .from("callouts")
    .insert({
      store_id: store.id,
      schedule_id: week.id,
      day: input.day,
      now_minute: input.now,
      people: input.people,
      job_id: jobId,
      state: "planning",
    })
    .select("id")
    .single();
  if (error || !data) {
    console.error("record callout", error);
    throw new Error("record callout");
  }
  return { calloutId: data.id as string, jobId };
}

export async function loadCallout(me: SignedIn, storeId: string, calloutId: string): Promise<CalloutRow | null> {
  const { data, error } = await me.db
    .from("callouts")
    .select(COLUMNS)
    .eq("id", calloutId)
    .eq("store_id", storeId)
    .maybeSingle();
  if (error) throw new Error(`load callout: ${error.message ?? String(error)}`);
  return (data as CalloutRow | null) ?? null;
}

export async function recentCallouts(me: SignedIn, storeId: string, limit = 10): Promise<CalloutRow[]> {
  const { data, error } = await me.db
    .from("callouts")
    .select(COLUMNS)
    .eq("store_id", storeId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`load callouts: ${error.message ?? String(error)}`);
  return (data ?? []) as CalloutRow[];
}

/** Plan again with some call-in candidates marked as having said no. Replaces the row's job. */
export async function rerunFix(
  me: SignedIn,
  store: { id: string; config: unknown },
  row: CalloutRow,
  declined: string[],
): Promise<{ jobId: string }> {
  if (row.state === "applied") throw new FixProblem(409, "This plan is already on the schedule. Report new call-outs to plan again.");
  const week = await newestWeek(me, store.id);
  if (!week || week.id !== row.schedule_id) {
    throw new FixProblem(409, "The week changed since these call-outs were reported. Report them again.");
  }
  const jobId = crypto.randomUUID();
  const input: FixInput = { day: row.day, now: row.now_minute, people: row.people };
  await putRequest(me.uid, jobId, fixJob(store.config, week.schedule, input, declined), store.id);
  const { error } = await me.db
    .from("callouts")
    .update({ job_id: jobId, declined_employee_ids: declined, state: "planning", plan: null, error: null, planned_at: null })
    .eq("id", row.id);
  if (error) {
    console.error("rerun callout", error);
    throw new Error("rerun callout");
  }
  return { jobId };
}

/**
 * Settle a planning row from S3: a finished plan is saved on the row, a failed job marks it failed.
 * Answers the row as it is now and, while planning, the job's state.
 */
export async function settleCallout(me: SignedIn, row: CalloutRow): Promise<{ row: CalloutRow; job: FixJobView | null }> {
  if (row.state !== "planning") return { row, job: null };
  const files = await readJob(me.uid, row.job_id);
  const now = Date.now() / 1000;
  const job: FixJobView = files
    ? fixJobState({ ...files, now })
    : (now - Date.parse(row.created_at) / 1000 > 15 * 60
        ? { state: "failed", error: "We lost track of this plan. Try again." }
        : { state: "queued" });
  if (job.state !== "done" && job.state !== "failed") return { row, job };

  const patch =
    job.state === "done"
      ? { state: "planned" as const, plan: job.plan, planned_at: new Date().toISOString() }
      : { state: "failed" as const, error: job.error };
  // Only while this job is still the row's job and planning, so a stale read changes nothing.
  const { error } = await me.db
    .from("callouts")
    .update(patch)
    .eq("id", row.id)
    .eq("job_id", row.job_id)
    .eq("state", "planning");
  if (error) console.error("settle callout", error);
  return { row: { ...row, ...patch }, job };
}

/** The day's coverage at each step and the repaired week's wage cost. Null until there's a plan. */
export async function planSummary(me: SignedIn, config: unknown, row: CalloutRow): Promise<PlanSummary | null> {
  if (!row.plan) return null;
  let base: Schedule | null = null;
  if (row.schedule_id) {
    const { data, error } = await me.db.from("schedules").select("schedule").eq("id", row.schedule_id).maybeSingle();
    if (error) console.error("load repaired week", error);
    base = (data?.schedule as Schedule | undefined) ?? null;
  }
  const demand = (config as Partial<StoreConfig> | null)?.demand ?? [];
  const input: FixInput = { day: row.day, now: row.now_minute, people: row.people };
  return { day: daySteps({ demand }, base, row.plan, input), wage_before: base?.metrics?.total_wage_cost ?? null };
}

/** Ask the solver Lambda for something quick (validate, law) and wait for its answer. */
export async function quickJob(me: SignedIn, storeId: string, job: Record<string, unknown>, waitS = 25): Promise<unknown> {
  const jobId = crypto.randomUUID();
  await putRequest(me.uid, jobId, job, storeId);
  const until = Date.now() + waitS * 1000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 700));
    const files = await readJob(me.uid, jobId);
    const result = files?.result as { ok?: boolean; result?: unknown; error?: string } | null;
    if (result) {
      if (!result.ok) throw new FixProblem(502, result.error ?? "The engine couldn't answer that.");
      return result.result;
    }
  }
  throw new FixProblem(504, "The engine didn't answer in time. Try again in a moment.");
}

/** The store's labor-law pack, from the engine's cited dataset. */
export async function lawPack(me: SignedIn, storeId: string, config: StoreConfig): Promise<LawPack> {
  return (await quickJob(me, storeId, { op: "law", jurisdiction: config.store.jurisdiction })) as LawPack;
}

/**
 * Apply a plan: check the repaired week (schedule_if_none_accept: the call-outs removed and the
 * changes that need nobody's yes made) with the independent validator, save it as the store's
 * newest week, and mark the call-out applied. Applying twice saves once (the job id is unique).
 */
export async function applyFix(
  me: SignedIn,
  store: { id: string; config: unknown },
  row: CalloutRow,
): Promise<{ scheduleId: string }> {
  if (row.state === "applied" && row.applied_schedule_id) return { scheduleId: row.applied_schedule_id };
  if (row.state !== "planned" || !row.plan) throw new FixProblem(409, "There's no finished plan to apply yet.");
  const week = await newestWeek(me, store.id);
  if (!week || week.id !== row.schedule_id) {
    throw new FixProblem(409, "The week changed since this plan was made. Report the call-outs again to plan against it.");
  }

  const schedule = row.plan.schedule_if_none_accept;
  const validation = (await quickJob(me, store.id, { op: "validate", config: store.config, schedule }, 40)) as ValidationReport;

  const jobId = `fix-${row.job_id}`;
  const { error: saveError } = await me.db
    .from("schedules")
    .upsert({ store_id: store.id, job_id: jobId, schedule, validation }, { onConflict: "job_id", ignoreDuplicates: true });
  if (saveError) {
    console.error("save repaired week", saveError);
    throw new Error("save repaired week");
  }
  const { data: saved, error: readError } = await me.db.from("schedules").select("id").eq("job_id", jobId).maybeSingle();
  if (readError || !saved) {
    console.error("read repaired week", readError);
    throw new Error("read repaired week");
  }
  const scheduleId = saved.id as string;
  const { error } = await me.db
    .from("callouts")
    .update({ state: "applied", applied_schedule_id: scheduleId, applied_at: new Date().toISOString() })
    .eq("id", row.id);
  if (error) console.error("mark callout applied", error);
  return { scheduleId };
}

// ---------------------------------------------------------------- shared by the fix routes

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const noStore = { "cache-control": "no-store" };
export const answer = (body: unknown) => Response.json(body, { headers: noStore });
export const fail = (status: number, error: string) => Response.json({ error }, { status, headers: noStore });

/** One of the caller's stores, through RLS (another user's store reads as missing). */
export async function callerStore(me: SignedIn, storeId: string): Promise<{ id: string; config: unknown } | null> {
  const { data, error } = await me.db.from("stores").select("id, config").eq("id", storeId).maybeSingle();
  if (error) throw new Error(`load store: ${error.message ?? String(error)}`);
  return (data as { id: string; config: unknown } | null) ?? null;
}

/** The plain-words answer for an error a fix route didn't expect to handle itself. */
export function fixFailure(e: unknown, what: string) {
  if (e instanceof FixProblem) return fail(e.status, e.message);
  if (e instanceof JobsNotConnected) {
    console.error(e.message);
    return fail(503, "The schedule engine isn't connected to this app yet, so call-outs can't be planned right now.");
  }
  if (e instanceof NotConfigured) {
    console.error(e.message);
    return fail(503, "The app isn't connected to its backend yet. Try again later.");
  }
  console.error(what, e);
  return fail(500, "Something went wrong on our side. Try again.");
}
