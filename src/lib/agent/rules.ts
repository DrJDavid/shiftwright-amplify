// The rules the schedule engine understands, and how strong a rule is in a store leader's words.
// Ported from the original Shiftwright API (apps/api/src/shiftwright_api/rules.py); the engine's own
// list is ConstraintKind in solver/src/shiftwright_contracts/models.py. Pure, so client and server share it.

export const RULE_KINDS = [
  "min_shift_length",
  "max_shift_length",
  "min_rest_between_shifts",
  "max_days_per_week",
  "max_consecutive_days",
  "min_hours_week",
  "not_together",
  "fair_spread",
  "always_staffed",
  "preferred_role",
  "week_stability",
] as const;
export type RuleKind = (typeof RULE_KINDS)[number];

/** kind -> (required params, an example the agent can copy) */
export const RULE_PARAMS: Record<RuleKind, { need: string[]; example: Record<string, unknown> }> = {
  min_shift_length: { need: ["minutes"], example: { minutes: 240 } },
  max_shift_length: { need: ["minutes"], example: { minutes: 480 } },
  min_rest_between_shifts: { need: ["minutes"], example: { minutes: 600 } },
  max_days_per_week: { need: ["days"], example: { days: 5 } },
  max_consecutive_days: { need: ["days"], example: { days: 5 } },
  min_hours_week: { need: [], example: {} },
  not_together: { need: ["employee_ids"], example: { employee_ids: ["<id>", "<id>"] } },
  fair_spread: { need: ["shift_class", "max_per_employee"], example: { shift_class: "close", max_per_employee: 3 } },
  always_staffed: { need: ["role_id", "windows"], example: { role_id: "<role id>", windows: "store_hours" } },
  preferred_role: { need: ["employee_id", "role_id"], example: { employee_id: "<id>", role_id: "<role id>" } },
  week_stability: { need: [], example: {} },
};

/** A rule's strength in the leader's words. weight ranks preferences for the engine; it isn't a price. */
export const STRENGTHS = {
  firm: { label: "Firm rule", strength: "hard", weight: 0 },
  strong_preference: { label: "Strong preference", strength: "soft", weight: 50 },
  preference: { label: "Preference", strength: "soft", weight: 25 },
} as const;
export type Level = keyof typeof STRENGTHS;
export const LEVELS = Object.keys(STRENGTHS) as Level[];

export function levelOf(strength: string | undefined, weight?: number): Level {
  if (strength === "hard") return "firm";
  return (weight ?? 0) >= STRENGTHS.strong_preference.weight ? "strong_preference" : "preference";
}

const FIRM =
  /\b(never|nobody|no one|no-one|always|must|has to|have to|can'?t|cannot|no more than|at least|not allowed|under no circumstances|not ever|only ever)\b/i;
const STRONG = /\b(really try|whenever possible|as much as possible|do (our|your) best|hate)\b/i;
const PREF = /\b(prefer|prefers|try to|when you can|if possible|likes?|ideally)\b/i;

/** The strength their wording implies, or null when it doesn't say. */
export function levelFromWords(text: string): Level | null {
  if (!text) return null;
  if (FIRM.test(text)) return "firm";
  if (STRONG.test(text)) return "strong_preference";
  if (PREF.test(text)) return "preference";
  return null;
}

/** What the rule card preselects: absolute wording always suggests firm (the protective reading). */
export function suggestLevel(agentLevel: string | undefined, wording: string): Level | null {
  const words = levelFromWords(wording);
  if (words === "firm") return "firm";
  if (agentLevel && agentLevel in STRENGTHS) return agentLevel as Level;
  return words;
}

/** A one-line reason the rule can't be used, or null if it's complete. */
export function ruleProblem(kind: string, params: Record<string, unknown> | undefined): string | null {
  if (!(RULE_KINDS as readonly string[]).includes(kind)) return `${kind} is not a rule the engine understands`;
  const { need, example } = RULE_PARAMS[kind as RuleKind];
  const p = params ?? {};
  const missing = need.filter((k) => p[k] === undefined || p[k] === null || p[k] === "" || (Array.isArray(p[k]) && (p[k] as unknown[]).length === 0));
  if (missing.length) return `${kind} needs ${missing.join(", ")} (e.g. ${JSON.stringify(example)})`;
  if (kind === "not_together" && (!Array.isArray(p.employee_ids) || p.employee_ids.length !== 2)) {
    return "not_together needs exactly two employee_ids";
  }
  return null;
}
