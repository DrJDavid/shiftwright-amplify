// Plain words for what the engine and the store config say. Names come from the config itself
// (a rule's own note, a law rule's id as given); nothing here states law or invents a number.
// Pure, type-only imports, so it runs under plain Node for checks.

import type {
  AvailabilityEntry,
  AvailabilityKind,
  Constraint,
  EmploymentStatus,
  GapReasonCode,
  Role,
  Source,
  StoreConfig,
} from "../contracts";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function time(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""}${h < 12 ? "a" : "p"}`;
}

// ---------------------------------------------------------------- the build

/** solver_stats.stop_reason (solver/src/shiftwright_engine/solve.py) in plain words. */
const STOP_REASON: Record<string, string> = {
  proven_close: "Stopped because this week is within 1% of the best possible.",
  plateau: "Stopped when it stopped finding better weeks.",
  cap: "Stopped at its time limit while it was still improving.",
  time_limit: "Stopped at the fixed time limit this build asked for.",
};

/** Null when the engine didn't say why it stopped (or said something we don't know). */
export function stopReason(stats: Record<string, unknown> | null | undefined): string | null {
  const r = stats?.stop_reason;
  return typeof r === "string" ? (STOP_REASON[r] ?? null) : null;
}

/** Seconds a build took: request to engine finish when both are known, else the engine's own total_s. */
export function builtSeconds(
  build: { started_at: string; finished_at: string | null } | null,
  stats: Record<string, unknown> | null | undefined,
): number | null {
  if (build?.finished_at) {
    const s = (Date.parse(build.finished_at) - Date.parse(build.started_at)) / 1000;
    if (Number.isFinite(s) && s >= 0) return s;
  }
  const t = stats?.total_s;
  return typeof t === "number" && Number.isFinite(t) ? t : null;
}

// ---------------------------------------------------------------- gaps

/** GapReason.code, said about one trained person. */
export const GAP_REASON: Record<GapReasonCode, string> = {
  not_trained: "Not trained for it",
  unavailable: "Unavailable then",
  at_max_hours: "At an hours limit (weekly hours, shift length or days a week)",
  budget_cap: "Would go over the hours budget",
  law_rule: "Kept off by a labor-law rule",
  minor_rule: "Kept off by a rule for minors",
  rest_rule: "Would break a rest-between-shifts rule",
  already_assigned: "Working another role then",
  cheaper_to_leave_gap: "Covering it would cost more than leaving it open",
};

export const gapReasonLabel = (code: string) => GAP_REASON[code as GapReasonCode] ?? code.replace(/_/g, " ");

// ---------------------------------------------------------------- rules

/** A store rule in words: its own note, else a sentence built only from its own params. */
export function describeConstraint(c: Constraint, config: Pick<StoreConfig, "employees" | "roles">): string {
  if (c.note) return c.note;
  const names = new Map(config.employees.map((e) => [e.id, e.name]));
  const roles = new Map(config.roles.map((r) => [r.id, r.name]));
  const p = (c.params ?? {}) as Record<string, unknown>;
  const who = (id: unknown) => names.get(String(id)) ?? String(id);
  const role = (id: unknown) => roles.get(String(id)) ?? String(id);
  const hrs = (m: unknown) => {
    const h = Number(m) / 60;
    return `${Number.isInteger(h) ? h : h.toFixed(1)} hour${h === 1 ? "" : "s"}`;
  };
  switch (c.kind) {
    case "min_shift_length":
      return `Shifts are at least ${hrs(p.minutes)}.`;
    case "max_shift_length":
      return `Shifts are at most ${hrs(p.minutes)}.`;
    case "min_rest_between_shifts":
      return `At least ${hrs(p.minutes)} between shifts.`;
    case "max_days_per_week":
      return `At most ${String(p.days)} days a week.`;
    case "max_consecutive_days":
      return `At most ${String(p.days)} days in a row.`;
    case "min_hours_week":
      return "Give people their minimum hours.";
    case "not_together":
      return `${((p.employee_ids as unknown[]) ?? []).map(who).join(" and ")} not on the same shift.`;
    case "fair_spread":
      return `At most ${String(p.max_per_employee)} ${String(p.shift_class)} shifts per person.`;
    case "always_staffed":
      return `${role(p.role_id)} always staffed.`;
    case "preferred_role":
      return `${who(p.employee_id)} prefers ${role(p.role_id)}.`;
    case "week_stability":
      return "Keep the week close to last week.";
  }
  return String(c.kind).replace(/_/g, " ");
}

/** The rule card's words for a strength (SEMANTICS #25: weights are ranks, so never dollars). */
export function strengthLabel(c: Pick<Constraint, "strength" | "weight_dollars">): string {
  if (c.strength === "hard") return "Firm rule";
  return (c.weight_dollars ?? 0) >= 50 ? "Strong preference" : "Preference";
}

export const SOURCE_LABEL: Record<Source, string> = {
  law: "Law",
  corporate: "Corporate",
  leader: "You",
  inferred: "From history",
  employee: "Employee",
  default: "Default",
};

/** A role's coverage priority, from its rank among the store's roles (never as dollars). */
export function priorityLabel(role: Pick<Role, "gap_penalty_per_hour">, roles: Pick<Role, "gap_penalty_per_hour">[]): string {
  const named: Record<number, string> = { 300: "Must cover", 200: "Important", 100: "Nice to have" };
  const v = role.gap_penalty_per_hour;
  if (!(v > 0)) return "Not set";
  if (roles.every((r) => !(r.gap_penalty_per_hour > 0) || named[r.gap_penalty_per_hour])) return named[v];
  const tiers = [...new Set(roles.map((r) => r.gap_penalty_per_hour).filter((x) => x > 0))].sort((a, b) => b - a);
  const rank = tiers.indexOf(v) + 1;
  return tiers.length === 1 ? "Covered" : rank === 1 ? `Covered first (1 of ${tiers.length})` : `${rank} of ${tiers.length}`;
}

// ---------------------------------------------------------------- people

export const STATUS_LABEL: Record<EmploymentStatus, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  seasonal: "Seasonal",
};

export const AVAILABILITY_LABEL: Record<AvailabilityKind, string> = {
  unavailable: "Can't work",
  preferred_off: "Prefers off",
  preferred_on: "Prefers to work",
};

/** [0,1,2,4] -> "Mon–Wed, Fri". */
export function dayList(days: number[]): string {
  const ds = [...new Set(days)].sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < ds.length; ) {
    let j = i;
    while (j + 1 < ds.length && ds[j + 1] === ds[j] + 1) j++;
    runs.push(
      j - i >= 2 ? `${WEEKDAYS[ds[i]]}–${WEEKDAYS[ds[j]]}` : ds.slice(i, j + 1).map((d) => WEEKDAYS[d]).join(", "),
    );
    i = j + 1;
  }
  return runs.join(", ");
}

export type AvailabilityLine = { kind: AvailabilityKind; when: string; note: string };

/** The same window, kind and note on several weekdays reads as one line: "Mon–Fri, 12a–3p". */
export function availabilityLines(entries: AvailabilityEntry[]): AvailabilityLine[] {
  const span = (e: AvailabilityEntry) => (e.start <= 0 && e.end >= 1440 ? "all day" : `${time(e.start)}–${time(e.end)}`);
  const groups = new Map<string, { e: AvailabilityEntry; days: number[] }>();
  const out: AvailabilityLine[] = [];
  for (const e of entries) {
    if (e.on_date || e.weekday == null) {
      out.push({ kind: e.kind, when: `${e.on_date ?? "Every day"}, ${span(e)}`, note: e.note ?? "" });
      continue;
    }
    const k = [e.kind, e.start, e.end, e.note ?? ""].join("|");
    const g = groups.get(k);
    if (g) g.days.push(e.weekday);
    else groups.set(k, { e, days: [e.weekday] });
  }
  for (const { e, days } of groups.values()) {
    out.push({ kind: e.kind, when: `${dayList(days)}, ${span(e)}`, note: e.note ?? "" });
  }
  return out;
}
