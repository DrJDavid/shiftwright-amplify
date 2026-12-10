// Team member requests (public.team_requests): their shapes, their words, and what an approved
// one changes in the store config. Pure; client and server share it.

import { z } from "zod";
import type { AvailabilityEntry, StoreConfig } from "@/lib/contracts";
import { clock, DAYS, span } from "@/lib/agent/format";

const minutes = z.number().int().min(0).max(1440);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** "I can't work Tuesdays before 3pm" / "I'd rather not work Sundays", every week from now on. */
export const AvailabilityDetails = z
  .object({
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    start: minutes,
    end: minutes,
    kind: z.enum(["unavailable", "preferred_off"]),
  })
  .refine((d) => d.end > d.start, { message: "The end time must be after the start time." });

/** Whole days off, from one date through another (at most 31 days). */
export const TimeOffDetails = z
  .object({ from: isoDate, to: isoDate })
  .refine((d) => d.to >= d.from, { message: "The last day off can't be before the first." })
  .refine((d) => dates(d.from, d.to).length <= 31, { message: "Ask for at most 31 days at a time." });

export type AvailabilityDetails = z.infer<typeof AvailabilityDetails>;
export type TimeOffDetails = z.infer<typeof TimeOffDetails>;
export type RequestKind = "availability" | "time_off" | "swap";

export function dates(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T12:00:00Z`);
  const end = new Date(`${to}T12:00:00Z`);
  while (d <= end && out.length <= 366) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

const fullDay = (s: number, e: number) => s === 0 && e === 1440;

/** A request in one plain sentence, for both the member and the leader. */
export function describeRequest(kind: RequestKind, details: unknown): string {
  if (kind === "availability") {
    const d = AvailabilityDetails.safeParse(details);
    if (!d.success) return "Availability change";
    const days = d.data.weekdays.map((w) => `${DAYS[w]}s`).join(", ");
    const { start, end } = d.data;
    const when = fullDay(start, end)
      ? ""
      : start === 0
        ? ` until ${clock(end)}`
        : end === 1440
          ? ` after ${clock(start)}`
          : ` ${span(start, end)}`;
    return d.data.kind === "unavailable" ? `Can't work ${days}${when}` : `Would rather not work ${days}${when}`;
  }
  if (kind === "time_off") {
    const d = TimeOffDetails.safeParse(details);
    if (!d.success) return "Time off";
    const fmt = (s: string) =>
      new Date(`${s}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
    return d.data.from === d.data.to ? `Off ${fmt(d.data.from)}` : `Off ${fmt(d.data.from)} through ${fmt(d.data.to)}`;
  }
  return "Shift swap";
}

/**
 * The store config with an approved request written into the employee's availability, so the
 * next build honors it. Availability replaces whatever was recorded for those weekdays (it's
 * their newest word on it, as when the leader says it in chat); time off adds a whole-day entry
 * per date. Throws a plain sentence when the request can't be applied.
 */
export function applyRequest(
  config: StoreConfig,
  employeeId: string,
  kind: RequestKind,
  details: unknown,
  note: string | null,
): StoreConfig {
  const idx = config.employees.findIndex((e) => e.id === employeeId);
  if (idx < 0) throw new Error("That team member is no longer in the store's setup.");
  const person = config.employees[idx];
  const existing = person.availability ?? [];
  let availability: AvailabilityEntry[];

  if (kind === "availability") {
    const d = AvailabilityDetails.parse(details);
    const days = new Set(d.weekdays);
    const kept = existing.filter((a) => a.weekday == null || !days.has(a.weekday));
    const added: AvailabilityEntry[] = d.weekdays.map((w) => ({
      weekday: w,
      start: d.start,
      end: d.end,
      kind: d.kind,
      source: "employee",
      ...(note ? { note } : {}),
    }));
    availability = [...kept, ...added];
  } else if (kind === "time_off") {
    const d = TimeOffDetails.parse(details);
    const have = new Set(existing.filter((a) => a.on_date && a.kind === "unavailable" && fullDay(a.start, a.end)).map((a) => a.on_date));
    const added: AvailabilityEntry[] = dates(d.from, d.to)
      .filter((day) => !have.has(day))
      .map((day) => ({ on_date: day, start: 0, end: 1440, kind: "unavailable", source: "employee", ...(note ? { note } : {}) }));
    availability = [...existing, ...added];
  } else {
    throw new Error("Swaps aren't something this can apply yet.");
  }

  const employees = config.employees.slice();
  employees[idx] = { ...person, availability };
  return { ...config, employees };
}
