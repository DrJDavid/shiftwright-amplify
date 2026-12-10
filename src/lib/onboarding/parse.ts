// Deterministic value parsing for CSV imports, ported from the hackathon importer
// (apps/api imports.py and demand.py). Each parser throws a plain-words Error when it can't read a
// value; the importers turn that into a row problem.

export const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const FULL_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "tues", "weds", "thur", "thurs"];
const ALL_DAYS = new Set(["daily", "all", "every day", "everyday", "all days", "mon sun", "mon-sun", "7 days"]);

/** Lowercase, anything not a letter or digit becomes one space. */
export const norm = (s: string) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Lowercase id: "Front of Store" -> "front_of_store". */
export const slug = (s: string) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** "3pm", "3:00 pm", "15:00", "1500", "9 a.m." -> minutes after midnight. */
export function parseTime(raw: string): number {
  const s = raw.trim().toLowerCase().replace(/\./g, "");
  const m = /^(\d{1,2})(?::?(\d{2}))?\s*(am|pm|a|p)?$/.exec(s);
  if (!m) throw new Error(`couldn't read the time "${raw.trim()}"`);
  let h = Number(m[1]);
  const mi = Number(m[2] ?? 0);
  const ap = m[3];
  if (ap) {
    if (h === 12) h = 0;
    if (ap.startsWith("p")) h += 12;
  }
  return h * 60 + mi;
}

/** "08:00-14:00", "6pm to 12am" -> [start, end]; an end at or before the start runs past midnight. */
export function parseWindow(raw: string): [number, number] {
  const parts = raw.trim().split(/\s*(?:-|–|to)\s*/);
  if (parts.length < 2) throw new Error(`couldn't read the time range "${raw.trim()}"`);
  const start = parseTime(parts[0]);
  let end = parseTime(parts.slice(1).join("-"));
  if (end <= start) end += 1440;
  return [start, end];
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A calendar date as an ISO string (YYYY-MM-DD). */
export type IsoDate = string;

function iso(y: number, m: number, d: number): IsoDate | null {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return t.toISOString().slice(0, 10);
}

/** Python's %y: 00-68 -> 2000s, 69-99 -> 1900s. */
const pivotYear = (yy: number) => (yy < 69 ? 2000 + yy : 1900 + yy);

/** 2026-11-09, 11/09/2026, 11/9/26, 09-Nov-2026, Nov 09 2026. */
export function parseDate(raw: string): IsoDate {
  const s = raw.trim();
  let m: RegExpExecArray | null;
  let out: IsoDate | null = null;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) out = iso(+m[1], +m[2], +m[3]);
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) out = iso(+m[3], +m[1], +m[2]);
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/.exec(s))) out = iso(pivotYear(+m[3]), +m[1], +m[2]);
  else if ((m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(s))) {
    const mon = MONTHS.indexOf(m[2].toLowerCase());
    if (mon >= 0) out = iso(+m[3], mon + 1, +m[1]);
  } else if ((m = /^([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})$/.exec(s))) {
    const mon = MONTHS.indexOf(m[1].toLowerCase());
    if (mon >= 0) out = iso(+m[3], mon + 1, +m[2]);
  }
  if (!out) throw new Error(`couldn't read the date "${s}"`);
  return out;
}

export const addDays = (d: IsoDate, n: number): IsoDate =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const daysBetween = (a: IsoDate, b: IsoDate) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

export function ageOn(birth: IsoDate, on: IsoDate): number {
  const [by, bm, bd] = birth.split("-").map(Number);
  const [oy, om, od] = on.split("-").map(Number);
  return oy - by - (om < bm || (om === bm && od < bd) ? 1 : 0);
}

/**
 * A date of birth. Two-digit years pivot to the century that gives an age of 14-90 on `on`.
 * Returns the date and whether the century was a guess the leader should check.
 */
export function birthDate(raw: string, on: IsoDate): { date: IsoDate; pivoted: boolean } {
  const b = parseDate(raw);
  if (!/^\d{1,2}\/\d{1,2}\/\d{2}$/.test(raw.trim())) return { date: b, pivoted: false };
  const year = Number(b.slice(0, 4));
  for (const y of [2000 + (year % 100), 1900 + (year % 100)]) {
    const cand = `${y}${b.slice(4)}`;
    const a = ageOn(cand, on);
    if (a >= 14 && a <= 90) return { date: cand, pivoted: y !== year };
  }
  if (b > on) return { date: `${year - 100}${b.slice(4)}`, pivoted: true };
  return { date: b, pivoted: false };
}

/** "$16.50" -> 16.5 */
export function parseMoney(raw: string): number {
  const n = Number.parseFloat(raw.replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(n)) throw new Error(raw.trim() ? `couldn't read the pay rate "${raw.trim()}"` : "no pay rate");
  return n;
}

export function phoneOk(raw: string): boolean {
  const d = raw.replace(/\D/g, "");
  return d.length === 10 || (d.length === 11 && d.startsWith("1"));
}

/** (512) 555-0101 -> +15125550101 */
export function parsePhone(raw: string): string {
  const d = raw.replace(/\D/g, "");
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith("1")) return `+${d}`;
  return d ? `+${d}` : "";
}

export function parseStatus(raw: string): "full_time" | "part_time" | "seasonal" {
  const n = norm(raw);
  if (n.startsWith("f") || n.includes("full")) return "full_time";
  if (n.includes("season") || n.startsWith("seas") || n.startsWith("temp")) return "seasonal";
  return "part_time";
}

/** "Cashier;Drive Up", "Cashier|Drive Up/Guest Service Desk" -> names. */
export const splitList = (s: string) =>
  (s ?? "")
    .split(/[;,|/]/)
    .map((x) => x.trim())
    .filter(Boolean);

/** "Mon-Fri", "Fri-Mon" (wraps), "Sat,Sun", "Tue/Thu/Sat", "Mon & Wed", "Daily". */
export function parseDays(raw: string): number[] {
  const n = raw.trim().toLowerCase();
  if (ALL_DAYS.has(n) || ALL_DAYS.has(norm(n))) return [0, 1, 2, 3, 4, 5, 6];
  const days: number[] = [];
  for (const partRaw of n.split(/\s*(?:,|\/|;|&|\band\b|\s)\s*/)) {
    const part = partRaw.trim();
    if (!part) continue;
    if (/[-–]/.test(part)) {
      const [a, b] = part.split(/[-–]/, 2);
      const ia = WEEKDAY_KEYS.indexOf(a.trim().slice(0, 3));
      const ib = WEEKDAY_KEYS.indexOf(b.trim().slice(0, 3));
      if (ia < 0 || ib < 0) throw new Error(`couldn't read the days "${raw.trim()}"`);
      for (let k = 0; k <= (((ib - ia) % 7) + 7) % 7; k++) days.push((ia + k) % 7);
    } else {
      const i = WEEKDAY_KEYS.indexOf(part.slice(0, 3));
      if (i < 0) throw new Error(`couldn't read the days "${raw.trim()}"`);
      days.push(i);
    }
  }
  if (!days.length) throw new Error(`couldn't read the days "${raw.trim()}"`);
  return [...new Set(days)].sort((a, b) => a - b);
}

export function looksLikeDayList(raw: string): boolean {
  const n = raw.trim().toLowerCase();
  return ALL_DAYS.has(n) || /[a-z]{3}\s*[-–/,&]\s*[a-z]{3}/.test(n);
}

/**
 * A day name, 0-6 or a date -> day of the schedule week. A date outside the week returns null and
 * notes the problem, so the row is skipped rather than landing on the wrong day.
 */
export function weekDay(raw: string, weekStart: IsoDate, problems: string[], row: number): number | null {
  const n = norm(raw);
  if (WEEKDAY_KEYS.includes(n.slice(0, 3)) && (n.length <= 3 || FULL_DAYS.includes(n))) return WEEKDAY_KEYS.indexOf(n.slice(0, 3));
  if (/^\d+$/.test(n) && Number(n) <= 6) return Number(n);
  const d = parseDate(raw);
  const off = daysBetween(weekStart, d);
  if (off < 0 || off > 6) {
    problems.push(`Row ${row}: ${d} isn't in the week you're scheduling (starting ${weekStart}), so we skipped it.`);
    return null;
  }
  return off;
}

/** The next Monday after `today` (a week from today if today is Monday). */
export function nextMonday(today: Date = new Date()): IsoDate {
  const d = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  const add = (8 - d.getUTCDay()) % 7 || 7;
  return addDays(d.toISOString().slice(0, 10), add);
}

export const isMonday = (d: IsoDate) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T12:00:00Z`).getUTCDay() === 1;
