// Plain words for the engine's numbers: days, times, gap reasons. Pure; client and server share it.

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Minutes after midnight -> "6am", "5:30pm" (may pass midnight for late stores). */
export function clock(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const suffix = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return mm ? `${h12}:${String(mm).padStart(2, "0")}${suffix}` : `${h12}${suffix}`;
}

export const span = (start: number, end: number) => `${clock(start)}–${clock(end)}`;

export const GAP_REASON_WORDS: Record<string, string> = {
  not_trained: "isn't trained for it",
  unavailable: "isn't available then",
  at_max_hours: "is already at their most hours for the week",
  budget_cap: "would push the week over the hours budget",
  law_rule: "a labor-law rule doesn't allow it",
  minor_rule: "a minor-labor rule doesn't allow it",
  rest_rule: "wouldn't get enough rest between shifts",
  already_assigned: "is working another role that's covered first",
  cheaper_to_leave_gap: "covering it would cost more than leaving it open, given its priority",
};
