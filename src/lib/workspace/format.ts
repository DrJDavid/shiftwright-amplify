// Display formatting for the workspace. Contract times are minutes after local midnight and may
// pass 1440 for late-night stores. Pure, no imports, so it runs under plain Node for checks.

/** 480 -> "8a", 1050 -> "5:30p", 1500 -> "1a" (past midnight wraps). */
export function fmtTime(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const mm = m % 60;
  const suffix = h24 < 12 ? "a" : "p";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return mm === 0 ? `${h12}${suffix}` : `${h12}:${String(mm).padStart(2, "0")}${suffix}`;
}

export const fmtRange = (start: number, end: number) => `${fmtTime(start)}–${fmtTime(end)}`;

const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });

export const fmtMoney = (dollars: number, cents = false) => (cents ? usd2 : usd0).format(dollars);

/** 31.25 -> "31.3h", 32 -> "32h". */
export function fmtHours(hours: number): string {
  const r = Math.round(hours * 10) / 10;
  return `${Number.isInteger(r) ? r.toFixed(0) : r.toFixed(1)}h`;
}

export function fmtPct(pct: number): string {
  return `${(Math.round(pct * 10) / 10).toFixed(pct >= 99.95 || pct === 0 ? 0 : 1)}%`;
}

/** Seconds as "m:ss". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Day `day` (0..6) of the week starting `weekStart` (ISO date). UTC, so no DST drift. */
export function dayDate(weekStart: string | undefined, day: number): { weekday: string; date: string } {
  const weekday = WEEKDAYS[day] ?? `Day ${day + 1}`;
  if (!weekStart || !/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) return { weekday, date: "" };
  const [y, mo, d] = weekStart.split("-").map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d + day));
  return { weekday, date: `${MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}` };
}

/** "Chicago, IL" from a jurisdiction (cities are stored lower-case). */
export function placeLabel(city: string | null | undefined, state: string | null | undefined): string {
  const c = city ? city.replace(/\b\w/g, (ch) => ch.toUpperCase()) : "";
  return [c, state].filter(Boolean).join(", ");
}
