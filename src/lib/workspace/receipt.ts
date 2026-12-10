// Facts for the compliance receipt. Every line is read from the validator's report, the law pack,
// or the store's config, or counted directly from the schedule's shifts. No limit or amount is
// made up here: limits come from each law rule's own params. Pure, type-only imports, so it runs
// under plain Node for checks (src/lib/workspace/receipt.test.mjs).

import type { Employee, LawRule, Role, Schedule, Shift, StoreConfig, ValidationReport, Violation } from "../contracts";

export type RuleCheck = {
  rule: LawRule;
  applies: boolean;
  /** Why it doesn't apply, when it doesn't. */
  notApplicable?: string;
  facts: string[];
  violations: Violation[];
  /** The checker doesn't test this kind of rule on a posted week. */
  unchecked?: string;
  /** Nothing in this store triggers the rule (no one in the age band, no tagged roles). */
  quiet?: string;
};

// Violations the validator didn't tie to a law rule id, matched to a rule type by their code.
const CODE_FOR: Partial<Record<LawRule["type"], string[]>> = {
  weekly_overtime: ["overtime_not_allowed"],
  daily_overtime: ["overtime_not_allowed"],
  meal_break: ["meal_break"],
  rest_break: ["rest_break"],
  minor_limits: ["minor_hours"],
  minor_prohibited_roles: ["minor_prohibited_role"],
  min_rest_between_shifts: ["rest_between_shifts"],
  minimum_wage: ["below_minimum_wage"],
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function fmtTime(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""}${h < 12 ? "a" : "p"}`;
}
export function fmtHours(hours: number): string {
  const r = Math.round(hours * 10) / 10;
  return `${Number.isInteger(r) ? r.toFixed(0) : r.toFixed(1)}h`;
}
const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });
export const fmtUsd = (d: number) => usd2.format(d);

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function paidMinutes(s: Pick<Shift, "start" | "end" | "breaks">): number {
  return s.end - s.start - (s.breaks ?? []).filter((b) => !b.paid).reduce((m, b) => m + b.end - b.start, 0);
}

/** A rule's place: the city (title case), "Federal", or the state code. */
export function lawPlace(r: Pick<LawRule, "level" | "jurisdiction">): string {
  if (r.level === "city") return r.jurisdiction.city ? r.jurisdiction.city.replace(/\b\w/g, (c) => c.toUpperCase()) : "City";
  return r.level === "federal" ? "Federal" : r.jurisdiction.state;
}

/** A shift is paid at the tipped wage when every segment is a tipped role and the person has one. */
function tippedShift(s: Shift, e: Employee, roles: Map<string, Role>): boolean {
  return e.tipped_wage_per_hour != null && s.segments.length > 0 && s.segments.every((g) => roles.get(g.role_id)?.tipped === true);
}

const tagLabel = (t: string) => t.replace(/_/g, " ");

export function checkRules(
  config: StoreConfig,
  schedule: Schedule,
  validation: ValidationReport | null,
  rules: LawRule[],
): RuleCheck[] {
  const shifts = schedule.shifts ?? [];
  const emp = new Map(config.employees.map((e) => [e.id, e]));
  const byEmp = new Map<string, Shift[]>();
  for (const s of shifts) byEmp.set(s.employee_id, [...(byEmp.get(s.employee_id) ?? []), s]);
  const weekHours = (id: string) => (byEmp.get(id) ?? []).reduce((m, s) => m + paidMinutes(s), 0) / 60;
  const scheduled = [...byEmp.keys()].map((id) => emp.get(id)).filter((e): e is Employee => !!e);
  const name = (id: string) => emp.get(id)?.name ?? id;
  const sw = config.store.school_week ?? null;

  return rules.map((rule): RuleCheck => {
    const p = (rule.params ?? {}) as Record<string, unknown>;
    const violations = (validation?.violations ?? []).filter(
      (v) => v.law_rule_id === rule.id || (!v.law_rule_id && (CODE_FOR[rule.type] ?? []).includes(v.code)),
    );
    const out: RuleCheck = { rule, applies: true, facts: [], violations };
    const f = out.facts;
    switch (rule.type) {
      case "weekly_overtime": {
        const t = num(p.threshold_hours);
        const over = t == null ? [] : scheduled.filter((e) => weekHours(e.id) > t);
        const max = Math.max(0, ...scheduled.map((e) => weekHours(e.id)));
        f.push(`Most hours for one person this week: ${fmtHours(max)}${t != null ? ` (threshold ${fmtHours(t)})` : ""}.`);
        f.push(
          over.length
            ? `Over the threshold: ${over.map((e) => `${e.name} ${fmtHours(weekHours(e.id))}`).join(", ")}.`
            : "Nobody is over the threshold.",
        );
        if (validation) f.push(`Overtime hours, as the checker counts them: ${fmtHours(validation.recomputed_metrics.overtime_hours)}.`);
        break;
      }
      case "daily_overtime": {
        const t = num(p.threshold_hours);
        const max = Math.max(0, ...shifts.map((s) => paidMinutes(s) / 60));
        f.push(`Longest paid day: ${fmtHours(max)}${t != null ? ` (threshold ${fmtHours(t)})` : ""}.`);
        if (validation) f.push(`Overtime hours, as the checker counts them: ${fmtHours(validation.recomputed_metrics.overtime_hours)}.`);
        break;
      }
      case "meal_break":
      case "rest_break": {
        const kind = rule.type === "meal_break" ? "meal" : "rest";
        const after = num(rule.type === "meal_break" ? p.after_minutes : p.per_minutes_worked);
        const long = after == null ? [] : shifts.filter((s) => s.end - s.start > after);
        const withBreak = long.filter((s) => (s.breaks ?? []).some((b) => b.kind === kind));
        f.push(
          after == null
            ? `${plural(shifts.length, "shift")} scheduled.`
            : `${plural(long.length, "shift")} longer than ${fmtHours(after / 60)}; ${withBreak.length} of them have a ${kind} break.`,
        );
        break;
      }
      case "minor_limits": {
        const ruleSw = p.school_week;
        if (sw !== null && typeof ruleSw === "boolean" && ruleSw !== sw) {
          out.applies = false;
          out.notApplicable = `This week is marked ${sw ? "a school week" : "not a school week"}; this rule is for ${
            ruleSw ? "school weeks" : "weeks without school"
          }.`;
          break;
        }
        const lo = num(p.age_min) ?? 0;
        const hi = num(p.age_max) ?? 17;
        const minors = scheduled.filter((e) => e.age >= lo && e.age <= hi);
        if (minors.length === 0) {
          f.push(`No one aged ${lo}–${hi} is scheduled.`);
          out.quiet = `no one aged ${lo}–${hi} is scheduled`;
          break;
        }
        const theirs = minors.flatMap((e) => byEmp.get(e.id) ?? []);
        const dayMax = Math.max(...theirs.map((s) => paidMinutes(s) / 60));
        const weekMax = Math.max(...minors.map((e) => weekHours(e.id)));
        const earliest = Math.min(...theirs.map((s) => s.start));
        const latest = Math.max(...theirs.map((s) => s.end));
        f.push(`${plural(minors.length, "person", "people")} aged ${lo}–${hi} scheduled: ${minors.map((e) => `${e.name} (${e.age})`).join(", ")}.`);
        const dl = num(p.max_hours_day);
        const wl = num(p.max_hours_week);
        f.push(
          `Longest day ${fmtHours(dayMax)}${dl != null ? ` (limit ${fmtHours(dl)})` : ""}; most in a week ${fmtHours(weekMax)}${
            wl != null ? ` (limit ${fmtHours(wl)})` : ""
          }.`,
        );
        const es = num(p.earliest_start);
        const le = num(p.latest_end);
        f.push(
          `Earliest start ${fmtTime(earliest)}${es != null ? ` (not before ${fmtTime(es)})` : ""}; latest end ${fmtTime(latest)}${
            le != null ? ` (not after ${fmtTime(le)})` : ""
          }.`,
        );
        if (sw === null) f.push("School week isn't set, so both the school-week and the no-school limits are held (the stricter wins).");
        break;
      }
      case "minor_prohibited_roles": {
        const below = num(p.age_below) ?? 18;
        const floor = num(p.age_min);
        const tags = Array.isArray(p.role_tags) ? (p.role_tags as string[]) : [];
        const roleTags = config.role_tags ?? {};
        const banned = Object.entries(roleTags)
          .filter(([, ts]) => ts.some((t) => tags.includes(t)))
          .map(([r]) => r);
        const inBand = (age: number) => age < below && (floor == null || age >= floor);
        const young = scheduled.filter((e) => inBand(e.age));
        const hits = shifts.filter((s) => inBand(emp.get(s.employee_id)?.age ?? 99) && s.segments.some((g) => banned.includes(g.role_id)));
        const roleNames = banned.map((r) => config.roles.find((x) => x.id === r)?.name ?? r);
        const band = floor != null ? `aged ${floor}–${below - 1}` : `under ${below}`;
        const tagWords = tags.map(tagLabel).join(", ") || "—";
        if (banned.length === 0 || young.length === 0) {
          out.quiet = banned.length === 0 ? `no roles here are tagged ${tagWords}` : `no one ${band} is scheduled`;
        }
        f.push(`${plural(young.length, "person", "people")} ${band} scheduled; ${roleNames.length ? roleNames.join(", ") : "no roles"} tagged ${tagWords}.`);
        f.push(
          hits.length
            ? `Shifts in those roles by people ${band}: ${hits.map((s) => `${name(s.employee_id)} ${WEEKDAYS[s.day]}`).join(", ")}.`
            : `No one ${band} works those roles.`,
        );
        break;
      }
      case "min_rest_between_shifts": {
        const need = num(p.minutes);
        let minRest = Infinity;
        let who = "";
        for (const [id, ss] of byEmp) {
          const sorted = [...ss].sort((a, b) => a.day * 1440 + a.start - (b.day * 1440 + b.start));
          for (let i = 1; i < sorted.length; i++) {
            const gap = sorted[i].day * 1440 + sorted[i].start - (sorted[i - 1].day * 1440 + sorted[i - 1].end);
            if (gap < minRest) {
              minRest = gap;
              who = `${name(id)}, ${WEEKDAYS[sorted[i - 1].day]} to ${WEEKDAYS[sorted[i].day]}`;
            }
          }
        }
        f.push(
          Number.isFinite(minRest)
            ? `Shortest rest between two shifts: ${fmtHours(minRest / 60)} (${who})${need != null ? `; the rule asks for ${fmtHours(need / 60)}` : ""}.`
            : "Nobody works two shifts this week.",
        );
        if (num(p.premium_multiplier) && validation) {
          f.push(
            `Paid at a premium rather than forbidden: premium pay as the checker counts it, ${fmtUsd(validation.recomputed_metrics.premium_pay_dollars ?? 0)}.`,
          );
        }
        break;
      }
      case "minimum_wage": {
        const min = num(p.dollars_per_hour);
        const lowest = scheduled.reduce<Employee | null>((a, e) => (!a || e.wage_per_hour < a.wage_per_hour ? e : a), null);
        const under = min == null ? [] : scheduled.filter((e) => e.wage_per_hour < min);
        if (lowest) {
          f.push(`Lowest wage scheduled: ${fmtUsd(lowest.wage_per_hour)} (${lowest.name})${min != null ? `; minimum ${fmtUsd(min)}` : ""}.`);
        }
        if (under.length) f.push(`Below the minimum: ${under.map((e) => e.name).join(", ")}.`);
        break;
      }
      case "tipped_minimum_wage": {
        const cash = num(p.cash_wage_per_hour);
        const roleById = new Map(config.roles.map((r) => [r.id, r]));
        const tipped = scheduled.filter((e) => (byEmp.get(e.id) ?? []).some((s) => tippedShift(s, e, roleById)));
        if (tipped.length === 0) {
          f.push("No shifts this week are paid at a tipped wage.");
          out.quiet = "no shifts are paid at a tipped wage";
          break;
        }
        const low = tipped.reduce((a, e) => (e.tipped_wage_per_hour! < a.tipped_wage_per_hour! ? e : a));
        f.push(
          `${plural(tipped.length, "person", "people")} with tipped shifts; lowest tipped cash wage ${fmtUsd(low.tipped_wage_per_hour!)} (${low.name})${
            cash != null ? `; required ${fmtUsd(cash)}` : ""
          }.`,
        );
        break;
      }
      case "predictive_scheduling": {
        const over = num(p.applies_if_employees_over);
        const count = config.store.employer_employee_count ?? null;
        if (over != null && count != null && count <= over) {
          out.applies = false;
          out.notApplicable = `The employer has ${count} employees; the rule applies above ${over}.`;
          break;
        }
        const notice = num(p.notice_days);
        f.push(
          `Covers changes made after the schedule is posted${notice != null ? ` (${notice} days' notice)` : ""}. Premiums for changes are priced on each call-out fix.`,
        );
        if (count == null) f.push("Employer size isn't set, so the rule is taken to apply.");
        out.unchecked = "Checked on call-out fixes, not on the posted week.";
        break;
      }
      case "reporting_time_pay":
        out.unchecked = "The checker doesn't test this rule.";
        break;
    }
    return out;
  });
}

/** A violation in words: the checker's own message, with who and when. */
export function describeViolation(v: Violation, config: Pick<StoreConfig, "employees">): string {
  const who = v.employee_id ? (config.employees.find((e) => e.id === v.employee_id)?.name ?? v.employee_id) : "";
  const when =
    v.day != null ? ` ${WEEKDAYS[v.day]}${v.start != null && v.end != null ? ` ${fmtTime(v.start)}–${fmtTime(v.end)}` : ""}` : "";
  return `${v.message}${who ? ` (${who}${when})` : when ? ` (${when.trim()})` : ""}`;
}

// ---------------------------------------------------------------- minors

export type MinorProtection = {
  employee: Employee;
  /** Rules that bar this person from roles they're trained for, and those roles with their tags. */
  barred: { rule: LawRule; roles: { role: Role; tags: string[] }[] }[];
  /** Roles they work this week. */
  scheduledRoles: Role[];
  /** Barred roles they were scheduled in anyway (should be none; the checker reports these). */
  workedBarred: Role[];
};

function appliesToSector(rule: LawRule, config: StoreConfig): boolean {
  const to = rule.params?.applies_to;
  const sector = config.store.sector;
  if (typeof to !== "string" || to === "both" || !sector || sector === "other") return true;
  return to === sector;
}

/**
 * For each minor trained for a role the law pack bars them from (by age band and role tags), what
 * they work instead. From the config, the law pack and the schedule only.
 */
export function minorProtections(config: StoreConfig, schedule: Schedule | null, rules: LawRule[]): MinorProtection[] {
  const tagsOf = config.role_tags ?? {};
  const roleById = new Map(config.roles.map((r) => [r.id, r]));
  const banRules = rules.filter((r) => r.type === "minor_prohibited_roles" && appliesToSector(r, config));
  const out: MinorProtection[] = [];
  for (const e of config.employees) {
    const barred: MinorProtection["barred"] = [];
    for (const rule of banRules) {
      const p = rule.params ?? {};
      const below = num(p.age_below);
      const floor = num(p.age_min);
      if (below == null || e.age >= below || (floor != null && e.age < floor)) continue;
      const banned = Array.isArray(p.role_tags) ? (p.role_tags as string[]) : [];
      const roles = e.trained_role_ids
        .map((id) => roleById.get(id))
        .filter((r): r is Role => !!r)
        .map((role) => ({ role, tags: (tagsOf[role.id] ?? []).filter((t) => banned.includes(t)) }))
        .filter((x) => x.tags.length > 0);
      if (roles.length) barred.push({ rule, roles });
    }
    if (!barred.length) continue;
    const worked = new Set(
      (schedule?.shifts ?? []).filter((s) => s.employee_id === e.id).flatMap((s) => s.segments.map((g) => g.role_id)),
    );
    const barredIds = new Set(barred.flatMap((b) => b.roles.map((x) => x.role.id)));
    out.push({
      employee: e,
      barred,
      scheduledRoles: [...worked].map((id) => roleById.get(id)).filter((r): r is Role => !!r),
      workedBarred: [...worked].filter((id) => barredIds.has(id)).map((id) => roleById.get(id)!),
    });
  }
  return out.sort((a, b) => a.employee.age - b.employee.age || a.employee.name.localeCompare(b.employee.name));
}

export { tagLabel };
