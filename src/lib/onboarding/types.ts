// Shapes the onboarding flow needs beyond src/lib/contracts.ts. The source of truth is
// solver/src/shiftwright_contracts/models.py (Event, LawRule, LawPack, StoreConfig.events/role_tags).

import type { StoreConfig } from "../contracts";

export type EventKind =
  | "truck"
  | "floor_set"
  | "promo"
  | "online_surge"
  | "delivery"
  | "private_event"
  | "catering"
  | "other";

export type StoreEvent = {
  id: string;
  kind: EventKind;
  day: number;
  start: number;
  end: number;
  note?: string;
  label?: string;
};

/** A StoreConfig as onboarding builds it: every list present, events and role tags included. */
export type DraftConfig = StoreConfig & {
  events: StoreEvent[];
  role_tags: Record<string, string[]>;
};

export type LawRule = {
  id: string;
  jurisdiction: { state: string; city?: string | null };
  level: "federal" | "state" | "city";
  type: string;
  params: Record<string, unknown>;
  summary: string;
  citation: { url: string; title: string; excerpt: string; last_verified: string };
  confidence: "high" | "medium" | "low";
  verified?: boolean;
};

export type LawPack = {
  jurisdiction: { state: string; city?: string | null };
  rules: LawRule[];
  coverage: "full" | "state_only" | "federal_fallback";
  warnings?: string[];
};

/** Hazard/equipment tags added automatically, and what the leader decided about them. */
export type TagReview = Record<string, { status: "clear" | "auto" | "confirmed" | "rejected"; tags: string[] }>;

/** Wizard bookkeeping that is not part of the engine's config. Lives only in the browser draft. */
export type DraftMeta = {
  review: TagReview;
  /** Roles an import created, priced at the default priority until the leader picks one. */
  autoPriority: string[];
  /** The Staffing step's last answer per role, to show it again. */
  staffing: Record<string, RoleStaffingAnswer>;
};

export type RoleStaffingAnswer = {
  /** People needed whenever the store is open, on each of `days`. */
  base: number;
  days: number[];
  /** An optional busier stretch with more people. */
  peak: { headcount: number; start: number; end: number; days: number[] } | null;
};
