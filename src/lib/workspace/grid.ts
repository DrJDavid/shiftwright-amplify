// Layout math for the week grid (people x days). Pure, type-only imports, so it runs under plain
// Node for checks. Every number here is arithmetic on the engine's own shifts and gaps.

import type { Department, Employee, Gap, Role, Shift, Store } from "../contracts";

/** Hours a shift pays: its span minus unpaid breaks. */
export function paidHours(s: Pick<Shift, "start" | "end" | "breaks">): number {
  const unpaid = (s.breaks ?? []).filter((b) => !b.paid).reduce((m, b) => m + b.end - b.start, 0);
  return (s.end - s.start - unpaid) / 60;
}

/** Staff-hours left uncovered by these gaps. */
export function gapHours(gaps: Pick<Gap, "start" | "end" | "missing_headcount">[]): number {
  return gaps.reduce((h, g) => h + (g.missing_headcount * (g.end - g.start)) / 60, 0);
}

/**
 * One time axis shared by every cell, so bars line up down each column: from the earliest
 * staffable minute (open minus pre-open, or an earlier shift) to the latest, on whole hours.
 */
export function gridAxis(
  store: Pick<Store, "hours" | "pre_open_minutes" | "post_close_minutes">,
  shifts: Pick<Shift, "start" | "end">[],
): [number, number] {
  const pre = store.pre_open_minutes ?? 60;
  const post = store.post_close_minutes ?? 60;
  let lo = Math.min(...store.hours.map((h) => h.open - pre), ...shifts.map((s) => s.start));
  let hi = Math.max(...store.hours.map((h) => h.close + post), ...shifts.map((s) => s.end));
  if (!Number.isFinite(lo)) lo = 360;
  if (!Number.isFinite(hi)) hi = 1380;
  if (hi <= lo) hi = lo + 60;
  return [Math.floor(lo / 60) * 60, Math.ceil(hi / 60) * 60];
}

/** Left offset and width of [start, end) on [lo, hi], in percent of the axis, clamped to it. */
export function place([lo, hi]: [number, number], start: number, end: number): { left: number; width: number } {
  const span = Math.max(1, hi - lo);
  const a = Math.max(lo, Math.min(hi, start));
  const b = Math.max(a, Math.min(hi, end));
  return { left: ((a - lo) / span) * 100, width: ((b - a) / span) * 100 };
}

export type RosterRow = { employee: Employee; hours: number };
export type RosterGroup = { id: string; name: string; rows: RosterRow[] };

/**
 * Rows of the grid. By department (store order, an "Other" group for unknown ones), most paid
 * hours first inside each group; or one list by hours. Empty groups are left out.
 */
export function rosterGroups(
  employees: Employee[],
  departments: Department[],
  shifts: Shift[],
  groupBy: "department" | "hours",
): RosterGroup[] {
  const hours = new Map<string, number>();
  for (const s of shifts) hours.set(s.employee_id, (hours.get(s.employee_id) ?? 0) + paidHours(s));
  const rows = employees
    .map((employee) => ({ employee, hours: hours.get(employee.id) ?? 0 }))
    .sort((a, b) => b.hours - a.hours || a.employee.name.localeCompare(b.employee.name));
  if (groupBy === "hours") return rows.length ? [{ id: "all", name: "", rows }] : [];
  const out: RosterGroup[] = departments.map((d) => ({
    id: d.id,
    name: d.name,
    rows: rows.filter((r) => r.employee.home_department_id === d.id),
  }));
  const known = new Set(departments.map((d) => d.id));
  const other = rows.filter((r) => !known.has(r.employee.home_department_id));
  if (other.length) out.push({ id: "_other", name: "Other", rows: other });
  return out.filter((g) => g.rows.length > 0);
}

/** Shifts keyed "employee|day", each list in start order (split shifts share a cell). */
export function shiftsByCell(shifts: Shift[]): Map<string, Shift[]> {
  const m = new Map<string, Shift[]>();
  for (const s of shifts) {
    const k = `${s.employee_id}|${s.day}`;
    const list = m.get(k);
    if (list) list.push(s);
    else m.set(k, [s]);
  }
  for (const v of m.values()) v.sort((a, b) => a.start - b.start);
  return m;
}

// Categorical role colors, readable on light and dark panels. Red is reserved for gaps.
const PALETTE = [
  "#2e62b0", "#c0661a", "#2f8a4c", "#7a4fb0", "#1f8496", "#a23b6e", "#6b7a1e",
  "#8a5a2b", "#c49a00", "#6f9ce6", "#5fb39f", "#c58fd6", "#7d8a96", "#4f6d7a",
];

export function roleColors(roles: Pick<Role, "id">[]): Map<string, string> {
  return new Map(roles.map((r, i) => [r.id, PALETTE[i % PALETTE.length]]));
}
