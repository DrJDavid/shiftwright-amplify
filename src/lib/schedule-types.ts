// The solver contract types the page reads. The full TS shapes live in ./contracts (mirroring
// solver/src/shiftwright_contracts/models.py); this module re-exports them for older imports.

export type {
  Gap,
  RoleSegment,
  Schedule,
  ScheduleMetrics,
  Shift,
  ValidationReport,
  Violation,
} from "./contracts";

/** The subset of a store's config (the contracts' StoreConfig) the page reads. */
export type StoreConfigView = {
  store?: { week_start?: string };
  employees?: { id: string; name: string }[];
  roles?: { id: string; name: string }[];
};
