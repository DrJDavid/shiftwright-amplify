// The parts of the solver's contracts the page reads. The full shapes are Schedule and
// ValidationReport in solver/src/shiftwright_contracts/models.py; keep these a strict subset.

export type RoleSegment = { role_id: string; start: number; end: number };

export type Shift = {
  id: string;
  employee_id: string;
  day: number; // 0-6 from the store's week_start
  start: number; // minutes from midnight; may pass 1440 for late-night stores
  end: number;
  segments: RoleSegment[];
};

export type Gap = {
  role_id: string;
  day: number;
  start: number;
  end: number;
  missing_headcount: number;
};

export type ScheduleMetrics = {
  total_hours: number;
  total_wage_cost: number;
  overtime_hours: number;
  coverage_pct: number;
};

export type Schedule = {
  store_id: string;
  week_start: string; // ISO date
  status: "optimal" | "feasible" | "infeasible" | "error";
  shifts: Shift[];
  gaps: Gap[];
  metrics: ScheduleMetrics | null;
  infeasibility: { summary: string } | null;
  solver_stats: Record<string, unknown>;
};

export type Violation = { code: string; severity: "hard" | "soft"; message: string };

export type ValidationReport = {
  passed: boolean;
  hard_count: number;
  violations: Violation[];
  recomputed_metrics: ScheduleMetrics;
};

/** The subset of a store's config (the contracts' StoreConfig) the page reads. */
export type StoreConfigView = {
  store?: { week_start?: string };
  employees?: { id: string; name: string }[];
  roles?: { id: string; name: string }[];
};
