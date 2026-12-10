// Role priorities in plain words, as engine tiers (ported from the hackathon's apps/api priorities.py).
// The engine ranks roles by Role.gap_penalty_per_hour (SEMANTICS #25: a rank, not a price; equal
// values share a tier), so each level maps to one fixed tier value. Higher is covered first.

export type Level = "must_cover" | "important" | "nice_to_have";

export const PRIORITY_LEVELS: Record<Level, { label: string; value: number }> = {
  must_cover: { label: "Must cover", value: 300 },
  important: { label: "Important", value: 200 },
  nice_to_have: { label: "Nice to have", value: 100 },
};
export const LEVELS = Object.keys(PRIORITY_LEVELS) as Level[];
export const DEFAULT_LEVEL: Level = "important";

/** The level a tier value belongs to, or null for a hand-set value. */
export function levelOf(value: number): Level | null {
  return LEVELS.find((l) => PRIORITY_LEVELS[l].value === value) ?? null;
}
