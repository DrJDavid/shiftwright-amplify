// TypeScript shapes of the solver's contracts (v1.5). The source of truth is
// solver/src/shiftwright_contracts/models.py; keep these in step with it. Fields the Python models
// default are optional here, since stored JSON may leave them out.
//
// Time conventions: `day` is 0..6 from Store.week_start (a Monday). Times are minutes after local
// midnight and may pass 1440 for late-night stores. Intervals are half-open [start, end).

export type Strength = "hard" | "soft";
export type Source = "law" | "corporate" | "leader" | "inferred" | "employee" | "default";
export type RuleStatus = "provisional" | "confirmed" | "rejected";

export type Citation = { url: string; title: string; excerpt: string; last_verified: string };

export type Jurisdiction = { state: string; city?: string | null };
export type Sector = "retail" | "food" | "hospitality" | "other";
export type DayHours = { day: number; open: number; close: number };

export type Store = {
  id: string;
  name: string;
  jurisdiction: Jurisdiction;
  timezone?: string;
  slot_minutes?: 15 | 30 | 60;
  week_start: string; // ISO date
  hours: DayHours[];
  pre_open_minutes?: number;
  post_close_minutes?: number;
  school_week?: boolean | null;
  employer_employee_count?: number | null;
  schedule_posted_on?: string | null;
  sector?: Sector | null;
  business_description?: string;
  max_shifts_per_day?: number;
};

export type Department = { id: string; name: string };

export type Role = {
  id: string;
  department_id: string;
  name: string;
  min_age?: number;
  gap_penalty_per_hour: number;
  description?: string;
  tipped?: boolean;
};

export type AvailabilityKind = "unavailable" | "preferred_off" | "preferred_on";

export type AvailabilityEntry = {
  weekday?: number | null;
  on_date?: string | null;
  start: number;
  end: number;
  kind: AvailabilityKind;
  weight_dollars?: number;
  source?: Source;
  note?: string;
};

export type EmploymentStatus = "full_time" | "part_time" | "seasonal";

export type Employee = {
  id: string;
  name: string;
  phone: string;
  age: number;
  home_department_id: string;
  trained_role_ids: string[];
  status: EmploymentStatus;
  wage_per_hour: number;
  min_hours_week?: number;
  max_hours_week?: number;
  availability?: AvailabilityEntry[];
  hire_date: string;
  tipped_wage_per_hour?: number | null;
};

export type DemandRequirement = {
  id: string;
  role_id: string;
  day: number;
  start: number;
  end: number;
  headcount: number;
  source: "corporate" | "leader" | "event" | "estimate";
  event_id?: string | null;
  note?: string;
};

export type Budget = {
  weekly_hours_cap: number;
  weekly_dollar_cap?: number | null;
  overtime_allowed?: boolean;
};

export type ConstraintKind =
  | "min_shift_length"
  | "max_shift_length"
  | "min_rest_between_shifts"
  | "max_days_per_week"
  | "max_consecutive_days"
  | "min_hours_week"
  | "not_together"
  | "fair_spread"
  | "always_staffed"
  | "preferred_role"
  | "week_stability";

export type Constraint = {
  id: string;
  kind: ConstraintKind;
  params?: Record<string, unknown>;
  strength: Strength;
  weight_dollars?: number;
  applies_to_employee_ids?: string[] | null;
  source: Source;
  status: RuleStatus;
  citation?: Citation | null;
  evidence?: string | null;
  note?: string;
};

export type UnmodeledNote = { id: string; text: string; reason: string; created_at: string };

export type StoreConfig = {
  contract_version?: string;
  config_version?: number;
  store: Store;
  departments: Department[];
  roles: Role[];
  role_tags?: Record<string, string[]>;
  employees: Employee[];
  demand: DemandRequirement[];
  budget: Budget;
  constraints?: Constraint[];
  unmodeled?: UnmodeledNote[];
};

// ---------------------------------------------------------------- schedule output

export type Break = { start: number; end: number; kind: "meal" | "rest"; paid: boolean };
export type RoleSegment = { role_id: string; start: number; end: number };

export type Shift = {
  id: string;
  employee_id: string;
  day: number;
  start: number;
  end: number;
  breaks?: Break[];
  segments: RoleSegment[];
  why?: string[];
};

export type GapReasonCode =
  | "not_trained"
  | "unavailable"
  | "at_max_hours"
  | "budget_cap"
  | "law_rule"
  | "minor_rule"
  | "rest_rule"
  | "already_assigned"
  | "cheaper_to_leave_gap";

export type GapReason = {
  employee_id: string;
  code: GapReasonCode;
  constraint_id?: string | null;
  law_rule_id?: string | null;
};

export type Gap = {
  role_id: string;
  day: number;
  start: number;
  end: number;
  missing_headcount: number;
  penalty_dollars?: number;
  reasons?: GapReason[];
};

export type SoftViolation = {
  constraint_id?: string | null;
  kind: string;
  employee_id?: string | null;
  amount: number;
  penalty_dollars: number;
  note?: string;
};

export type ScheduleMetrics = {
  total_hours: number;
  total_wage_cost: number;
  overtime_hours: number;
  premium_pay_dollars?: number;
  coverage_pct: number;
  gap_penalty_dollars?: number;
  soft_penalty_dollars?: number;
  objective_dollars?: number;
  budget_hours_cap?: number;
  budget_hours_used?: number;
};

export type Infeasibility = {
  conflicting_constraint_ids?: string[];
  conflicting_law_rule_ids?: string[];
  conflicting_other?: string[];
  summary: string;
};

export type Schedule = {
  store_id: string;
  week_start: string; // ISO date
  config_version?: number;
  produced_by?: string;
  status: "optimal" | "feasible" | "infeasible" | "error";
  shifts: Shift[];
  gaps: Gap[];
  soft_violations?: SoftViolation[];
  metrics: ScheduleMetrics | null;
  infeasibility: Infeasibility | null;
  solver_stats: Record<string, unknown>;
};

export type Violation = {
  code: string;
  severity: "hard" | "soft";
  message: string;
  employee_id?: string | null;
  role_id?: string | null;
  day?: number | null;
  start?: number | null;
  end?: number | null;
  constraint_id?: string | null;
  law_rule_id?: string | null;
};

export type ValidationReport = {
  passed: boolean;
  hard_count: number;
  violations: Violation[];
  recomputed_metrics: ScheduleMetrics;
};

// ---------------------------------------------------------------- call-out fixer

export type CallOut = { employee_id: string; day: number; reported_at: number };

export type Lever = "call_in" | "extend" | "reassign" | "drop_coverage";

export type FixAction = {
  lever: Lever;
  employee_id?: string | null;
  role_id?: string | null;
  start: number;
  end: number;
  added_cost_dollars: number;
  premium_pay_dollars?: number;
  law_rule_ids?: string[];
  rationale: string;
};

export type OutreachCandidate = {
  rank: number;
  employee_id: string;
  proposed_shift: Shift;
  added_cost_dollars: number;
  est_accept_prob: number;
  why: string;
  premium_pay_dollars?: number;
  law_rule_ids?: string[];
  premium_note?: string;
};

export type FixPlan = {
  plan_id?: string | null;
  outreach_mode?: "one_to_one" | "group_offer";
  actions: FixAction[];
  outreach_queue: OutreachCandidate[];
  schedule_if_all_accept: Schedule;
  schedule_if_none_accept: Schedule;
  coverage_before_pct: number;
  coverage_after_best_pct: number;
  coverage_after_worst_pct: number;
};

// ---------------------------------------------------------------- labor law

export type LawRuleType =
  | "weekly_overtime"
  | "daily_overtime"
  | "meal_break"
  | "rest_break"
  | "minor_limits"
  | "minor_prohibited_roles"
  | "min_rest_between_shifts"
  | "predictive_scheduling"
  | "reporting_time_pay"
  | "minimum_wage"
  | "tipped_minimum_wage";

export type LawRule = {
  id: string;
  jurisdiction: Jurisdiction;
  level: "federal" | "state" | "city";
  type: LawRuleType;
  params: Record<string, unknown>;
  summary: string;
  citation: Citation;
  confidence: "high" | "medium" | "low";
  verified?: boolean;
};

export type LawPack = {
  jurisdiction: Jurisdiction;
  rules: LawRule[];
  coverage: "full" | "state_only" | "federal_fallback";
  warnings?: string[];
};
