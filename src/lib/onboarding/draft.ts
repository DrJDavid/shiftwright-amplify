// A new store's config as the setup flow builds it, and small edits to it.

import type { DemandRequirement } from "../contracts";
import { CONTRACT_VERSION } from "./schema";
import { nextMonday, slug } from "./parse";
import type { DraftConfig, DraftMeta } from "./types";

export type Sector = "retail" | "food" | "hospitality" | "other";

export const SECTOR_LABEL: Record<Sector, string> = {
  retail: "Retail store",
  food: "Restaurant, café or bar",
  hospitality: "Hotel or lodging",
  other: "Something else",
};

export const US_STATES = [
  "AK", "AL", "AR", "AZ", "CA", "CO", "CT", "DC", "DE", "FL", "GA", "HI", "IA", "ID", "IL", "IN", "KS", "KY", "LA", "MA",
  "MD", "ME", "MI", "MN", "MO", "MS", "MT", "NC", "ND", "NE", "NH", "NJ", "NM", "NV", "NY", "OH", "OK", "OR", "PA", "RI",
  "SC", "SD", "TN", "TX", "UT", "VA", "VT", "WA", "WI", "WV", "WY",
];

/** A blank store: no hours chosen yet beyond a starting guess, no team, no demand, no budget. */
export function emptyDraft(today: Date = new Date()): DraftConfig {
  return {
    contract_version: CONTRACT_VERSION,
    config_version: 1,
    store: {
      id: "new-store",
      name: "",
      jurisdiction: { state: "", city: null },
      timezone: "America/Chicago",
      slot_minutes: 30,
      week_start: nextMonday(today),
      // A starting guess for the leader to adjust: every day 9am-9pm.
      hours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: 540, close: 1260 })),
      pre_open_minutes: 60,
      post_close_minutes: 60,
      school_week: null,
      employer_employee_count: null,
      schedule_posted_on: null,
      sector: null,
      business_description: "",
      max_shifts_per_day: 1,
    },
    departments: [],
    roles: [],
    role_tags: {},
    employees: [],
    demand: [],
    events: [],
    budget: { weekly_hours_cap: 0, weekly_dollar_cap: null, overtime_allowed: false },
    constraints: [],
    unmodeled: [],
  };
}

export const emptyMeta = (): DraftMeta => ({ review: {}, autoPriority: [] });

/** An id not already in `taken`: "cashier", "cashier_2", ... */
export function uniqueId(taken: Iterable<string>, base: string): string {
  const set = new Set(taken);
  const root = slug(base) || "item";
  if (!set.has(root)) return root;
  for (let i = 2; ; i++) if (!set.has(`${root}_${i}`)) return `${root}_${i}`;
}

/** The store's id inside its config, from its name (the row's uuid is the real key). */
export function storeIdFor(name: string): string {
  return `store-${slug(name).slice(0, 40) || "new"}`;
}

/** Open hours by day, for days the store is open. */
export function openHours(c: DraftConfig): Map<number, { open: number; close: number }> {
  return new Map(c.store.hours.filter((h) => h.close > h.open).map((h) => [h.day, { open: h.open, close: h.close }]));
}

/** Demand the Staffing step wrote for one role (source leader, tagged in its note). */
export const STAFFING_NOTE = "Staffing step";
export const isStaffingRow = (d: DemandRequirement, roleId: string) =>
  d.role_id === roleId && d.source === "leader" && d.note === STAFFING_NOTE;

export type RoleStaffing = {
  /** People needed whenever the store is open, on each of `days`. */
  base: number;
  days: number[];
  /** An optional busier stretch with more people. */
  peak: { headcount: number; start: number; end: number; days: number[] } | null;
};

/**
 * Turn the Staffing step's answer for one role into demand rows: `base` people for open hours on
 * each chosen day, and `peak.headcount` people instead during the busy stretch. Replaces what the
 * step wrote before for that role.
 */
export function applyStaffing(c: DraftConfig, roleId: string, s: RoleStaffing): DraftConfig {
  const hours = openHours(c);
  const rows: DemandRequirement[] = [];
  for (const day of [...new Set(s.days)].sort()) {
    const h = hours.get(day);
    if (!h) continue;
    const peak = s.peak && s.peak.days.includes(day) && s.peak.end > s.peak.start ? s.peak : null;
    // Cut the day into before / during / after the peak, each with its headcount.
    const cuts: [number, number, number][] = peak
      ? [
          [h.open, Math.max(h.open, Math.min(peak.start, h.close)), s.base],
          [Math.max(h.open, peak.start), Math.min(h.close, peak.end), peak.headcount],
          [Math.min(h.close, Math.max(peak.end, h.open)), h.close, s.base],
        ]
      : [[h.open, h.close, s.base]];
    for (const [start, end, headcount] of cuts) {
      if (end <= start || headcount <= 0) continue;
      rows.push({ id: `st_${roleId}_${day}_${start}`, role_id: roleId, day, start, end, headcount, source: "leader", note: STAFFING_NOTE });
    }
  }
  return { ...c, demand: [...c.demand.filter((d) => !isStaffingRow(d, roleId)), ...rows] };
}
