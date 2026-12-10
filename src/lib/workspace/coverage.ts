// Coverage by time slot for one day: per role, how many people the store's demand asks for and how
// many the schedule has working that role. Gaps are the engine's own (schedule.gaps), never
// recomputed here. Pure, type-only imports, so it runs under plain Node for checks.

import type { DemandRequirement, Gap, Role, Shift, Store } from "../contracts";

export type CoverageCell = { start: number; required: number; staffed: number; gaps: Gap[] };
export type CoverageRow = { roleId: string; cells: CoverageCell[] };
export type DayCoverage = { slot: number; times: number[]; rows: CoverageRow[]; gaps: Gap[] };

type Input = {
  store: Pick<Store, "hours" | "slot_minutes" | "pre_open_minutes" | "post_close_minutes">;
  roles: Pick<Role, "id">[];
  demand: DemandRequirement[];
  shifts: Shift[];
  gaps: Gap[];
};

/**
 * Each slot is read at its midpoint: required = the headcount of every demand row of that role
 * covering it; staffed = shifts with a segment of that role covering it (segments already leave
 * out breaks). A cell lists every gap of that role overlapping the slot. Roles appear in store
 * order if they have demand, staffing or a gap that day. Null when the day has nothing at all.
 */
export function dayCoverage({ store, roles, demand, shifts, gaps }: Input, day: number): DayCoverage | null {
  const slot = store.slot_minutes ?? 30;
  const dDemand = demand.filter((d) => d.day === day);
  const dShifts = shifts.filter((s) => s.day === day);
  const dGaps = gaps.filter((g) => g.day === day);
  const hours = store.hours.find((h) => h.day === day);

  const starts = [...dDemand.map((d) => d.start), ...dShifts.map((s) => s.start), ...dGaps.map((g) => g.start)];
  const ends = [...dDemand.map((d) => d.end), ...dShifts.map((s) => s.end), ...dGaps.map((g) => g.end)];
  if (hours) {
    starts.push(hours.open);
    ends.push(hours.close);
  }
  if (starts.length === 0) return null;

  const lo = Math.floor(Math.min(...starts) / slot) * slot;
  const hi = Math.ceil(Math.max(...ends) / slot) * slot;
  const times: number[] = [];
  for (let t = lo; t < hi; t += slot) times.push(t);

  const used = new Set([
    ...dDemand.filter((d) => d.headcount > 0).map((d) => d.role_id),
    ...dShifts.flatMap((s) => s.segments.map((g) => g.role_id)),
    ...dGaps.map((g) => g.role_id),
  ]);
  const rows = roles
    .filter((r) => used.has(r.id))
    .map((r) => ({
      roleId: r.id,
      cells: times.map((t) => {
        const mid = t + slot / 2;
        const required = dDemand
          .filter((d) => d.role_id === r.id && d.start <= mid && mid < d.end)
          .reduce((n, d) => n + d.headcount, 0);
        const staffed = dShifts.filter((s) =>
          s.segments.some((g) => g.role_id === r.id && g.start <= mid && mid < g.end),
        ).length;
        const cellGaps = dGaps.filter((g) => g.role_id === r.id && g.start < t + slot && t < g.end);
        return { start: t, required, staffed, gaps: cellGaps };
      }),
    }));

  return { slot, times, rows, gaps: dGaps };
}

export type CellTone = "gap" | "covered" | "extra" | "empty";

/** How a cell reads: an engine gap; demand met; people with no demand there; nothing. */
export function cellTone(c: CoverageCell): CellTone {
  if (c.gaps.length > 0) return "gap";
  if (c.required > 0) return "covered";
  if (c.staffed > 0) return "extra";
  return "empty";
}
