// The team-safe copy of a built week that team members see (public.published_weeks.week).
// Pure; client and server share it.
//
// What the team sees is a choice about privacy: the whole posted schedule (like the paper one in
// the break room, so people know who they work with and can arrange swaps), with names, roles,
// times, breaks and each shift's "why". Never pay, phone numbers, ages, availability or gaps.

import type { Schedule, StoreConfig } from "@/lib/contracts";

export type TeamShift = {
  id: string;
  employee_id: string;
  day: number; // 0 = Monday
  start: number; // minutes after midnight
  end: number;
  segments: { role_id: string; start: number; end: number }[];
  breaks: { start: number; end: number; kind: "meal" | "rest"; paid: boolean }[];
  why: string[];
};

export type TeamWeek = {
  version: 1;
  store_name: string;
  week_start: string; // ISO date, a Monday
  timezone: string | null;
  people: { id: string; name: string }[];
  roles: { id: string; name: string }[];
  shifts: TeamShift[];
};

export function teamWeek(storeName: string, config: StoreConfig, schedule: Schedule): TeamWeek {
  const working = new Set(schedule.shifts.map((s) => s.employee_id));
  return {
    version: 1,
    store_name: storeName,
    week_start: schedule.week_start ?? config.store.week_start,
    timezone: config.store.timezone ?? null,
    // Everyone on the team, so a member with no shifts still finds themselves.
    people: config.employees
      .map((e) => ({ id: e.id, name: e.name }))
      .sort((a, b) => Number(working.has(b.id)) - Number(working.has(a.id)) || a.name.localeCompare(b.name)),
    roles: config.roles.map((r) => ({ id: r.id, name: r.name })),
    shifts: schedule.shifts.map((s) => ({
      id: s.id,
      employee_id: s.employee_id,
      day: s.day,
      start: s.start,
      end: s.end,
      segments: s.segments.map((g) => ({ role_id: g.role_id, start: g.start, end: g.end })),
      breaks: (s.breaks ?? []).map((b) => ({ start: b.start, end: b.end, kind: b.kind, paid: b.paid })),
      why: s.why ?? [],
    })),
  };
}

/** Paid minutes of a shift: its length less unpaid breaks. */
export function paidMinutes(s: Pick<TeamShift, "start" | "end" | "breaks">): number {
  return s.end - s.start - s.breaks.filter((b) => !b.paid).reduce((t, b) => t + (b.end - b.start), 0);
}

/** The calendar date of a weekday in the week, as "Mon Nov 9". */
export function dayDate(weekStart: string, day: number): string {
  const d = new Date(`${weekStart}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + day);
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}
