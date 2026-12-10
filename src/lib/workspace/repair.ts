// Call-out repair: reading the engine's fix job and its FixPlan for the Fix tab. Every number here
// is the engine's own (FixPlan, its schedules' metrics) or plain arithmetic on its schedules'
// shifts; nothing is estimated. Pure, type-only imports, so it runs under plain Node for checks
// (src/lib/workspace/repair.test.mjs).

import type {
  FixAction,
  FixPlan,
  OutreachCandidate,
  RoleSegment,
  Schedule,
  Shift,
  StoreConfig,
} from "../contracts";

// ---------------------------------------------------------------- what the leader reports

/** One person who called out: from when (minute of the day) and the reason the leader gave. */
export type CalloutPerson = { employee_id: string; from_minute: number; reason: string };

/** A public.callouts row (migrations/20261210180000_create_callouts.sql) as the Fix tab sees it. */
export type CalloutRow = {
  id: string;
  store_id: string;
  schedule_id: string | null;
  day: number;
  now_minute: number;
  people: CalloutPerson[];
  declined_employee_ids: string[];
  job_id: string;
  state: "planning" | "planned" | "failed" | "applied";
  plan: FixPlan | null;
  error: string | null;
  applied_schedule_id: string | null;
  created_at: string;
  planned_at: string | null;
  applied_at: string | null;
};

/** What GET /api/stores/<id>/fix/<calloutId> adds once there's a plan. */
export type PlanSummary = { day: DaySteps; wage_before: number | null };

/** What POST /api/stores/<id>/fix takes. */
export type FixInput = { day: number; now: number; people: CalloutPerson[] };

export const REASONS = ["Sick", "Family", "No ride", "No call, no show", "Other"] as const;

const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : null);

/**
 * Check a reported call-out against the store and the week it repairs. Answers the cleaned input,
 * or a plain sentence saying what's wrong. Only people with a shift that day that hasn't ended by
 * `now` can call out (the engine ignores anyone else). A "from" later than `now` is taken as `now`,
 * as the engine does.
 */
export function checkFixInput(
  body: unknown,
  config: Pick<StoreConfig, "employees">,
  schedule: Pick<Schedule, "shifts">,
): { ok: true; input: FixInput } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const day = int(b.day);
  const now = int(b.now);
  if (day === null || day < 0 || day > 6) return { ok: false, error: "Pick the day of the call-outs." };
  if (now === null || now < 0 || now > 2880) return { ok: false, error: "Set the time now." };
  if (!Array.isArray(b.people) || b.people.length === 0) return { ok: false, error: "Pick who called out." };
  if (b.people.length > 50) return { ok: false, error: "That's more call-outs than one fix can plan." };

  const names = new Map(config.employees.map((e) => [e.id, e.name]));
  const seen = new Set<string>();
  const people: CalloutPerson[] = [];
  for (const raw of b.people as unknown[]) {
    const p = (raw ?? {}) as Record<string, unknown>;
    const id = typeof p.employee_id === "string" ? p.employee_id : "";
    if (!names.has(id)) return { ok: false, error: "Someone on that list isn't on this store's team." };
    if (seen.has(id)) continue;
    seen.add(id);
    const left = shiftsLeft(schedule.shifts, id, day, now);
    if (left.length === 0) {
      return { ok: false, error: `${names.get(id)} has no shift left that day, so there's nothing to cover.` };
    }
    const from = int(p.from_minute);
    const reason = typeof p.reason === "string" ? p.reason.trim().slice(0, 200) : "";
    people.push({ employee_id: id, from_minute: from === null ? now : Math.max(0, Math.min(from, now)), reason });
  }
  return { ok: true, input: { day, now, people } };
}

/** A person's shifts on `day` that haven't ended by `now`, in start order. */
export function shiftsLeft(shifts: Shift[], employeeId: string, day: number, now: number): Shift[] {
  return shifts
    .filter((s) => s.employee_id === employeeId && s.day === day && s.end > now)
    .sort((a, b) => a.start - b.start);
}

/** Everyone with a shift on `day` that hasn't ended by `now`: who can call out. */
export function workingAt(shifts: Shift[], day: number, now: number): Shift[] {
  return shifts.filter((s) => s.day === day && s.end > now).sort((a, b) => a.start - b.start || a.end - b.end);
}

/** The engine's CallOut list (reported_at = from when they're out). */
export const engineCallouts = (input: FixInput) =>
  input.people.map((p) => ({ employee_id: p.employee_id, day: input.day, reported_at: p.from_minute }));

// ---------------------------------------------------------------- the fix job

export type FixJobView =
  | { state: "queued" }
  | { state: "running" }
  | { state: "done"; plan: FixPlan; elapsed_s: number | null }
  | { state: "failed"; error: string };

/** Without a status.json this long after the request, the Lambda never picked it up. */
export const FIX_PICKUP_TIMEOUT_S = 60;
/** A fix runs about 8 s on the engine; past this since it started with no result, it's lost. */
export const FIX_RUN_TIMEOUT_S = 120;

const FIX_FAILED = "The engine hit a problem and didn't finish this plan. Try again.";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** What the solver Lambda's S3 files say about one fix job (same protocol as week builds). */
export function fixJobState(f: { requestedAt: number | null; status: unknown; result: unknown; now: number }): FixJobView {
  if (f.result !== null && f.result !== undefined) {
    if (!isObject(f.result)) return { state: "failed", error: FIX_FAILED };
    if (f.result.ok === true) {
      const plan = f.result.result;
      if (isObject(plan) && Array.isArray(plan.actions) && Array.isArray(plan.outreach_queue) && isObject(plan.schedule_if_none_accept)) {
        return { state: "done", plan: plan as unknown as FixPlan, elapsed_s: num(f.result.elapsed_s) };
      }
      return { state: "failed", error: FIX_FAILED };
    }
    const e = typeof f.result.error === "string" && f.result.error.trim() ? f.result.error.trim() : FIX_FAILED;
    return { state: "failed", error: e };
  }
  const started = isObject(f.status) ? num(f.status.started_at) : null;
  if (started !== null) {
    if (f.now - started > FIX_RUN_TIMEOUT_S) return { state: "failed", error: "The engine ran out of time on this plan. Try again." };
    return { state: "running" };
  }
  if (f.requestedAt !== null && f.now - f.requestedAt > FIX_PICKUP_TIMEOUT_S) {
    return { state: "failed", error: "The engine never started this plan. It may not be connected yet. Try again in a few minutes." };
  }
  return { state: "queued" };
}

// ---------------------------------------------------------------- reading the plan

export type PlanParts = {
  /** The called-out people's shifts the plan removes or cuts short (drop_coverage with a person). */
  calledOut: FixAction[];
  /** Shifts made longer (extend), and any direct call-ins. */
  changes: FixAction[];
  /** Role moves for people already on shift (reassign). */
  moves: FixAction[];
  /** Stretches left open unless a call-in says yes (drop_coverage without a person). */
  uncovered: FixAction[];
};

export function planParts(plan: Pick<FixPlan, "actions">): PlanParts {
  const out: PlanParts = { calledOut: [], changes: [], moves: [], uncovered: [] };
  for (const a of plan.actions) {
    if (a.lever === "drop_coverage") (a.employee_id ? out.calledOut : out.uncovered).push(a);
    else if (a.lever === "reassign") out.moves.push(a);
    else out.changes.push(a);
  }
  out.uncovered.sort((a, b) => a.start - b.start || String(a.role_id).localeCompare(String(b.role_id)));
  return out;
}

export type PlanMoney = {
  /** Added pay for the changes that need nobody's yes (extensions, moves), from each action. */
  rightAway: number;
  /** Predictive-scheduling premium inside rightAway, from each action. */
  premiumRightAway: number;
  /** The week's wage cost before the call-outs, and with the plan applied (no call-ins). */
  wageBefore: number | null;
  wageAfter: number | null;
  /** The week's wage cost if the first call-in choices all say yes. */
  wageIfAllAccept: number | null;
};

export function planMoney(plan: FixPlan, wageBefore: number | null): PlanMoney {
  const paid = plan.actions.filter((a) => a.lever !== "drop_coverage");
  return {
    rightAway: round2(paid.reduce((s, a) => s + (a.added_cost_dollars || 0), 0)),
    premiumRightAway: round2(paid.reduce((s, a) => s + (a.premium_pay_dollars || 0), 0)),
    wageBefore,
    wageAfter: plan.schedule_if_none_accept.metrics?.total_wage_cost ?? null,
    wageIfAllAccept: plan.schedule_if_all_accept.metrics?.total_wage_cost ?? null,
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * One ranked call-in, shaped for the shift-offers API (another branch): who, their rank, the shift
 * the offer would be, and the engine's reason for the rank. Straight from FixPlan.outreach_queue.
 */
export type CallInOffer = {
  rank: number;
  employee_id: string;
  name: string;
  shift: { day: number; start: number; end: number; role_ids: string[]; segments: RoleSegment[] };
  why: string;
  added_cost_dollars: number;
  est_accept_prob: number;
  premium_pay_dollars: number;
  law_rule_ids: string[];
  premium_note: string;
  declined: boolean;
};

export function callInList(
  queue: OutreachCandidate[],
  config: Pick<StoreConfig, "employees">,
  declined: Iterable<string> = [],
): CallInOffer[] {
  const names = new Map(config.employees.map((e) => [e.id, e.name]));
  const no = new Set(declined);
  return [...queue]
    .sort((a, b) => a.rank - b.rank)
    .map((c) => ({
      rank: c.rank,
      employee_id: c.employee_id,
      name: names.get(c.employee_id) ?? c.employee_id,
      shift: {
        day: c.proposed_shift.day,
        start: c.proposed_shift.start,
        end: c.proposed_shift.end,
        role_ids: [...new Set(c.proposed_shift.segments.map((g) => g.role_id))],
        segments: c.proposed_shift.segments,
      },
      why: c.why,
      added_cost_dollars: c.added_cost_dollars,
      est_accept_prob: c.est_accept_prob,
      premium_pay_dollars: c.premium_pay_dollars ?? 0,
      law_rule_ids: c.law_rule_ids ?? [],
      premium_note: c.premium_note ?? "",
      declined: no.has(c.employee_id),
    }));
}

// ---------------------------------------------------------------- day coverage

const STEP = 5; // every boundary (slots, 5-minute breaks) is a multiple of 5 minutes

/**
 * One day's coverage, the engine's definition restricted to a day: per minute, covered = the
 * lesser of the demand and the people working that role; coverage = covered / required
 * headcount-minutes, in percent. `exclude` leaves people out (the called-out, before the plan).
 * Null when there's no schedule or no demand that day.
 */
export function dayCoveragePct(
  config: Pick<StoreConfig, "demand">,
  schedule: Pick<Schedule, "shifts"> | null | undefined,
  day: number,
  exclude: string[] = [],
): number | null {
  if (!schedule) return null;
  const demand = config.demand.filter((d) => d.day === day && d.headcount > 0);
  if (demand.length === 0) return null;
  const out = new Set(exclude);
  const shifts = schedule.shifts.filter((s) => s.day === day && !out.has(s.employee_id));
  let required = 0;
  let covered = 0;
  for (const role of new Set(demand.map((d) => d.role_id))) {
    const rd = demand.filter((d) => d.role_id === role);
    const lo = Math.min(...rd.map((d) => d.start));
    const hi = Math.max(...rd.map((d) => d.end));
    const segs = shifts.flatMap((s) => s.segments.filter((g) => g.role_id === role));
    for (let t = lo - (lo % STEP); t < hi; t += STEP) {
      const need = rd.reduce((n, d) => (d.start <= t && t < d.end ? n + d.headcount : n), 0);
      if (!need) continue;
      const have = segs.reduce((n, g) => (g.start <= t && t < g.end ? n + 1 : n), 0);
      required += need;
      covered += Math.min(need, have);
    }
  }
  return required ? (covered / required) * 100 : null;
}

// ---------------------------------------------------------------- engine prose

function clock12(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""}${h < 12 ? "a" : "p"}`;
}

/**
 * The engine's sentences name people and roles by id ("e034", "fitting_room") and use 24-hour
 * times ("06:04"). For display only: ids become names, times become "6:04a". Nothing else changes.
 */
export function humanizer(
  config: Pick<StoreConfig, "employees" | "roles">,
  /** More ids to swap, e.g. store rule ids for their words. */
  extra: Map<string, string> = new Map(),
): (text: string) => string {
  const names = new Map<string, string>(extra);
  for (const e of config.employees) names.set(e.id, e.name);
  for (const r of config.roles) names.set(r.id, r.name);
  const keys = [...names.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const idRx = keys.length ? new RegExp(`\\b(${keys.join("|")})\\b`, "g") : null;
  return (text: string) => {
    let t = text.replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g, (_, h: string, m: string) => clock12(Number(h) * 60 + Number(m)));
    if (idRx) t = t.replace(idRx, (id) => names.get(id) ?? id);
    return t;
  };
}

/**
 * The day's shifts once the call-outs happened, before any fix: each called-out person's shifts
 * that day stop when they're out (the earlier of their "from" and `now`); the rest stay.
 */
export function afterCallouts(shifts: Shift[], input: FixInput): Shift[] {
  const out = new Map(input.people.map((p) => [p.employee_id, Math.min(p.from_minute, input.now)]));
  const kept: Shift[] = [];
  for (const s of shifts) {
    const at = s.day === input.day ? out.get(s.employee_id) : undefined;
    if (at === undefined || s.end <= at) {
      kept.push(s);
      continue;
    }
    if (s.start >= at) continue;
    kept.push({
      ...s,
      end: at,
      segments: s.segments.filter((g) => g.start < at).map((g) => ({ ...g, end: Math.min(g.end, at) })),
      breaks: (s.breaks ?? []).filter((b) => b.end <= at),
    });
  }
  return kept;
}

/** The day's coverage at each step of a repair, in percent (null when the day has no demand). */
export type DaySteps = { before: number | null; afterCallouts: number | null; withPlan: number | null; ifAllAccept: number | null };

export function daySteps(
  config: Pick<StoreConfig, "demand">,
  base: Pick<Schedule, "shifts"> | null,
  plan: Pick<FixPlan, "schedule_if_none_accept" | "schedule_if_all_accept">,
  input: FixInput,
): DaySteps {
  return {
    before: dayCoveragePct(config, base, input.day),
    afterCallouts: base ? dayCoveragePct(config, { shifts: afterCallouts(base.shifts, input) }, input.day) : null,
    withPlan: dayCoveragePct(config, plan.schedule_if_none_accept, input.day),
    ifAllAccept: dayCoveragePct(config, plan.schedule_if_all_accept, input.day),
  };
}
