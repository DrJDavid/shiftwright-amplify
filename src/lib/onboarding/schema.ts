// The engine's StoreConfig (solver/src/shiftwright_contracts/models.py, v1.5) as a zod schema, so a
// config this app creates is checked before it is saved: the engine validates strictly on every
// build, and a store it can't read is a store that can never be built. Keep in step with models.py.

import { z } from "zod";

export const CONTRACT_VERSION = "1.5.0";

const int = z.number().int();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date like 2026-11-09");
const source = z.enum(["law", "corporate", "leader", "inferred", "employee", "default"]);

const citation = z.object({ url: z.string(), title: z.string(), excerpt: z.string(), last_verified: isoDate });

const store = z.object({
  id: z.string().min(1),
  name: z.string(),
  jurisdiction: z.object({ state: z.string(), city: z.string().nullable().optional() }),
  timezone: z.string().optional(),
  slot_minutes: z.union([z.literal(15), z.literal(30), z.literal(60)]).optional(),
  week_start: isoDate,
  hours: z.array(z.object({ day: int.min(0).max(6), open: int, close: int })),
  pre_open_minutes: int.optional(),
  post_close_minutes: int.optional(),
  school_week: z.boolean().nullable().optional(),
  employer_employee_count: int.nullable().optional(),
  schedule_posted_on: isoDate.nullable().optional(),
  sector: z.enum(["retail", "food", "hospitality", "other"]).nullable().optional(),
  business_description: z.string().optional(),
  max_shifts_per_day: int.min(1).max(2).optional(),
});

const availability = z.object({
  weekday: int.min(0).max(6).nullable().optional(),
  on_date: isoDate.nullable().optional(),
  start: int,
  end: int,
  kind: z.enum(["unavailable", "preferred_off", "preferred_on"]),
  weight_dollars: z.number().optional(),
  source: source.optional(),
  note: z.string().optional(),
});

const employee = z.object({
  id: z.string().min(1),
  name: z.string(),
  phone: z.string(),
  age: int,
  home_department_id: z.string(),
  trained_role_ids: z.array(z.string()),
  status: z.enum(["full_time", "part_time", "seasonal"]),
  wage_per_hour: z.number(),
  min_hours_week: z.number().optional(),
  max_hours_week: z.number().optional(),
  availability: z.array(availability).optional(),
  hire_date: isoDate,
  attendance: z
    .object({ shifts_90d: int, callouts_90d: int, callins_offered_90d: int, callins_accepted_90d: int })
    .partial()
    .optional(),
  tipped_wage_per_hour: z.number().nullable().optional(),
});

const demand = z.object({
  id: z.string().min(1),
  role_id: z.string(),
  day: int.min(0).max(6),
  start: int,
  end: int,
  headcount: int.min(0),
  source: z.enum(["corporate", "leader", "event", "estimate"]),
  event_id: z.string().nullable().optional(),
  note: z.string().optional(),
});

const event = z.object({
  id: z.string().min(1),
  kind: z.enum(["truck", "floor_set", "promo", "online_surge", "delivery", "private_event", "catering", "other"]),
  day: int.min(0).max(6),
  start: int,
  end: int,
  note: z.string().optional(),
  label: z.string().optional(),
});

const constraint = z.object({
  id: z.string(),
  kind: z.enum([
    "min_shift_length", "max_shift_length", "min_rest_between_shifts", "max_days_per_week", "max_consecutive_days",
    "min_hours_week", "not_together", "fair_spread", "always_staffed", "preferred_role", "week_stability",
  ]),
  params: z.record(z.string(), z.unknown()).optional(),
  strength: z.enum(["hard", "soft"]),
  weight_dollars: z.number().optional(),
  applies_to_employee_ids: z.array(z.string()).nullable().optional(),
  source,
  status: z.enum(["provisional", "confirmed", "rejected"]),
  citation: citation.nullable().optional(),
  evidence: z.string().nullable().optional(),
  note: z.string().optional(),
});

export const ROLE_TAG_NAMES = [
  "powered_industrial_truck", "meat_slicer", "bakery_machine", "baler_compactor", "motor_vehicle_driving",
  "cooking", "fryer", "power_saw", "ladder_scaffold", "alcohol_service",
] as const;

export const storeConfigSchema = z.object({
  contract_version: z.string().optional(),
  config_version: int.optional(),
  store,
  departments: z.array(z.object({ id: z.string(), name: z.string() })),
  roles: z.array(
    z.object({
      id: z.string().min(1),
      department_id: z.string(),
      name: z.string(),
      min_age: int.optional(),
      gap_penalty_per_hour: z.number(),
      description: z.string().optional(),
      tipped: z.boolean().optional(),
    }),
  ),
  role_tags: z.record(z.string(), z.array(z.enum(ROLE_TAG_NAMES))).optional(),
  employees: z.array(employee),
  demand: z.array(demand),
  events: z.array(event).optional(),
  budget: z.object({
    weekly_hours_cap: z.number(),
    weekly_dollar_cap: z.number().nullable().optional(),
    overtime_allowed: z.boolean().optional(),
    approvals: z.array(z.unknown()).optional(),
  }),
  constraints: z.array(constraint).optional(),
  unmodeled: z.array(z.object({ id: z.string(), text: z.string(), reason: z.string(), created_at: z.string() })).optional(),
  law_pack: z.unknown().optional(),
});

/**
 * Why the engine would refuse this config, as short lines; empty when it would accept it. Adds the
 * checks the models' field docs state but don't enforce on their own: week_start is a Monday,
 * references point at things that exist.
 */
export function configProblems(raw: unknown): string[] {
  const parsed = storeConfigSchema.safeParse(raw);
  if (!parsed.success) {
    return parsed.error.issues.slice(0, 10).map((i) => `${i.path.join(".") || "config"}: ${i.message}`);
  }
  const c = parsed.data;
  const out: string[] = [];
  if (new Date(`${c.store.week_start}T12:00:00Z`).getUTCDay() !== 1) out.push("store.week_start: the week must start on a Monday");
  const roles = new Set(c.roles.map((r) => r.id));
  const deps = new Set(c.departments.map((d) => d.id));
  if (roles.size !== c.roles.length) out.push("roles: two roles share an id");
  for (const r of c.roles) if (!deps.has(r.department_id)) out.push(`roles.${r.id}: department ${r.department_id} doesn't exist`);
  const ids = new Set<string>();
  for (const e of c.employees) {
    if (ids.has(e.id)) out.push(`employees.${e.id}: two people share this id`);
    ids.add(e.id);
    for (const r of e.trained_role_ids) if (!roles.has(r)) out.push(`employees.${e.id}: trained for unknown role ${r}`);
    for (const a of e.availability ?? []) {
      if ((a.weekday == null) === (a.on_date == null)) out.push(`employees.${e.id}: availability needs a weekday or a date, not both`);
    }
  }
  for (const d of c.demand) if (!roles.has(d.role_id)) out.push(`demand.${d.id}: unknown role ${d.role_id}`);
  return out.slice(0, 10);
}
