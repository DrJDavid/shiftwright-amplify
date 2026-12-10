// Apply a mapped CSV to a draft store config, ported from the hackathon importer (apps/api
// imports.py _roster/_forecast/training/availability, Resolver, demand.py helpers).
//
// Pure: takes a config, returns a new one plus the problems to show the leader, in plain words.
// Rows that can't be read are skipped and named; nothing is guessed silently.

import type { AvailabilityEntry, DemandRequirement, Employee, Role } from "../contracts";
import type { Mapping, ImportKind } from "./mapping";
import { missingFields } from "./mapping";
import {
  ageOn,
  birthDate,
  looksLikeDayList,
  norm,
  parseDate,
  parseDays,
  parseMoney,
  parsePhone,
  parseStatus,
  parseTime,
  parseWindow,
  phoneOk,
  slug,
  splitList,
  WEEKDAY_SHORT,
  weekDay,
} from "./parse";
import type { DraftConfig } from "./types";
import { PRIORITY_LEVELS, DEFAULT_LEVEL } from "./priorities";

export type ImportResult = {
  config: DraftConfig;
  /** Plain sentences for the leader: rows skipped, guesses made, things to check. */
  problems: string[];
  /** One line saying what the file added. */
  summary: string;
  /** Roles this import created (priced at the default priority until the leader picks one). */
  newRoles: string[];
};

const PLACEHOLDER_PHONE = "+10000000000";
const ALIASES = /Also called: ([^.]*)\./;
const IMPORTED_NOTE = "Added from your CSV import.";

/** Other names a role goes by in the leader's files (e.g. its job code), kept in its description. */
export function roleAliases(role: Role): string[] {
  const m = ALIASES.exec(role.description ?? "");
  return m ? m[1].split(",").map((a) => a.trim()).filter(Boolean) : [];
}

/**
 * How strongly `code` abbreviates a role name (higher is stronger, 0 = no): exact word, prefix,
 * initials, or a subsequence starting at the first letter (HRDL -> hardlines, FITRM -> fitting room).
 */
function abbreviates(code: string, words: string[]): number {
  const c = code.replace(/ /g, "");
  const joined = words.join("");
  if (c.length < 2 || !joined || c[0] !== joined[0]) return 0;
  if (c === joined || words.includes(c)) return 5;
  if (joined.startsWith(c) || words[0].startsWith(c)) return 4;
  if (words.length > 1 && c === words.map((w) => w[0]).join("")) return 3;
  let i = 0;
  for (const ch of joined) if (ch === c[i]) i += 1;
  return i === c.length ? 2 : 0;
}

/**
 * Resolves department and role names to ids. An unknown role is matched to an existing one by the
 * aliases other files taught us (job code <-> title), then by an unambiguous abbreviation; only then
 * is it added as a new role at the default priority.
 */
class Resolver {
  newRoles: string[] = [];
  constructor(
    private d: DraftConfig,
    private problems: string[],
  ) {}

  department(name: string): string {
    const n = norm(name);
    const hit = this.d.departments.find((dep) => n === norm(dep.id) || n === norm(dep.name));
    if (hit) return hit.id;
    const id = slug(name) || "unassigned";
    this.d.departments.push({ id, name: name.trim() || "Unassigned" });
    return id;
  }

  private exact(name: string): string | null {
    const n = norm(name);
    const r = this.d.roles.find((x) => [x.id, x.name, ...roleAliases(x)].some((t) => norm(t) === n));
    return r?.id ?? null;
  }

  private abbreviation(name: string): string | null {
    const code = norm(name);
    const scored: [number, string][] = [];
    for (const r of this.d.roles) {
      const best = Math.max(...[r.id.replace(/_/g, " "), r.name].map((t) => abbreviates(code, norm(t).split(" "))));
      if (best) scored.push([best, r.id]);
    }
    if (!scored.length) return null;
    const top = Math.max(...scored.map(([b]) => b));
    const winners = scored.filter(([b]) => b === top);
    return winners.length === 1 ? winners[0][1] : null;
  }

  /** Remember that `alt` (e.g. job code GROC, or title GROCERY STOCK) names role `id`. */
  alias(id: string, altRaw: string) {
    let alt = (altRaw ?? "").trim();
    const r = this.d.roles.find((x) => x.id === id);
    if (!r || !alt || norm(alt) === norm(r.id) || norm(alt) === norm(r.name)) return;
    if (r.name === r.name.toUpperCase() && r.name.length <= 6 && alt.length > r.name.length) {
      // A bare job code as the name: use the title instead, and keep the code as an alias.
      const old = r.name;
      r.name = titleCase(alt);
      alt = old;
    }
    const known = roleAliases(r);
    if (known.some((a) => norm(a) === norm(alt))) return;
    const desc = (r.description ?? "").replace(ALIASES, "").trim();
    r.description = `${desc} Also called: ${[...known, alt].join(", ")}.`.trim();
  }

  role(name: string, departmentId?: string): string {
    const exact = this.exact(name);
    if (exact) return exact;
    const abbr = this.abbreviation(name);
    if (abbr) {
      this.alias(abbr, name);
      this.problems.push(`We read the role "${name.trim()}" as ${this.roleName(abbr)}. Check that's right.`);
      return abbr;
    }
    let id = slug(name) || "role";
    while (this.d.roles.some((r) => r.id === id)) id = `${id}_2`;
    const dep = departmentId ?? this.d.departments[0]?.id ?? this.department("Unassigned");
    this.d.roles.push({
      id,
      department_id: dep,
      name: name.trim(),
      min_age: 0,
      gap_penalty_per_hour: PRIORITY_LEVELS[DEFAULT_LEVEL].value,
      description: IMPORTED_NOTE,
      tipped: false,
    });
    this.newRoles.push(id);
    return id;
  }

  roleName(id: string) {
    return this.d.roles.find((r) => r.id === id)?.name ?? id;
  }
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

function mapped(row: Record<string, string>, mapping: Mapping): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [col, field] of Object.entries(mapping)) if (field) out[field] = row[col] ?? "";
  return out;
}

function clone(c: DraftConfig): DraftConfig {
  return structuredClone(c);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Apply a mapped file. Throws a plain sentence when the mapping is missing something it needs. */
export function applyImport(kind: ImportKind, config: DraftConfig, mapping: Mapping, rows: Record<string, string>[]): ImportResult {
  const missing = missingFields(kind, mapping);
  if (missing.length) throw new Error(`Still needed: ${missing.map((m) => m.label.toLowerCase()).join(", ")}.`);
  if (!rows.length) throw new Error("The file has no rows to import.");
  const d = clone(config);
  const problems: string[] = [];
  const res = new Resolver(d, problems);
  let summary: string;
  if (kind === "roster") summary = roster(d, mapping, rows, res, problems);
  else if (kind === "training") summary = training(d, mapping, rows, res, problems);
  else if (kind === "availability") summary = availability(d, mapping, rows, problems);
  else summary = forecast(d, mapping, rows, res, problems);
  if (res.newRoles.length) {
    problems.push(
      `New roles from this file: ${res.newRoles.map((r) => res.roleName(r)).join(", ")}. Each starts as "${PRIORITY_LEVELS[DEFAULT_LEVEL].label}"; set its priority on the Roles step.`,
    );
  }
  return { config: d, problems, summary, newRoles: res.newRoles };
}

// ---------------------------------------------------------------- roster

function roster(d: DraftConfig, mapping: Mapping, rows: Record<string, string>[], res: Resolver, problems: string[]) {
  const weekStart = d.store.week_start;
  const byId = new Map(d.employees.map((e) => [e.id, e]));
  const before = new Set(byId.keys());
  const seen = new Map<string, number>();
  const touched = new Set<string>();
  const noPhone: string[] = [];
  const depsBefore = d.departments.length;
  rows.forEach((row, i) => {
    const n = i + 2;
    const m = mapped(row, mapping);
    let emp: Employee;
    let eid: string;
    try {
      eid = (m.employee_id ?? "").trim();
      if (!eid) throw new Error("no employee ID");
      const name = (m.name || `${m.first_name ?? ""} ${m.last_name ?? ""}`).trim();
      if (!name) throw new Error("no name");
      let age: number;
      if (m.age) {
        age = Math.trunc(Number.parseFloat(m.age));
        if (!Number.isFinite(age)) throw new Error(`couldn't read the age "${m.age}"`);
      } else if (m.birth_date) {
        const b = birthDate(m.birth_date, weekStart);
        age = ageOn(b.date, weekStart);
        if (b.pivoted) problems.push(`Row ${n}: we read the birth date "${m.birth_date}" for ${name} as ${b.date} (age ${age}). Check it.`);
      } else throw new Error("no age or date of birth");
      if (!m.home_department?.trim()) throw new Error("no department");
      const dep = res.department(m.home_department);
      const prev = byId.get(eid);
      const wage = parseMoney(m.wage_per_hour ?? "");
      emp = {
        ...(prev ?? { availability: [], trained_role_ids: [] }),
        id: eid,
        name,
        age,
        home_department_id: dep,
        phone: parsePhone(m.phone ?? "") || prev?.phone || PLACEHOLDER_PHONE,
        status: m.status ? parseStatus(m.status) : (prev?.status ?? "part_time"),
        wage_per_hour: wage,
        hire_date: m.hire_date ? parseDate(m.hire_date) : (prev?.hire_date ?? weekStart),
      } as Employee;
      if (m.min_hours_week) emp.min_hours_week = num(m.min_hours_week, "minimum hours");
      if (m.max_hours_week) emp.max_hours_week = num(m.max_hours_week, "maximum hours");
      const trained = [...(emp.trained_role_ids ?? [])];
      for (const rname of splitList(m.trained_roles ?? "")) {
        const rid = res.role(rname, dep);
        if (!trained.includes(rid)) trained.push(rid);
      }
      emp.trained_role_ids = trained;
      if (age < 14 || age > 90) problems.push(`Row ${n}: ${name}'s age reads as ${age}. Please check it.`);
      if (m.phone && !phoneOk(m.phone)) problems.push(`Row ${n}: ${name}'s phone "${m.phone}" isn't a full 10-digit number.`);
      if (!m.phone) noPhone.push(name);
    } catch (e) {
      problems.push(`Row ${n}: ${(e as Error).message}, so we skipped it.`);
      return;
    }
    if (seen.has(eid)) problems.push(`Row ${n}: employee ID ${eid} is also on row ${seen.get(eid)}. We kept this later row.`);
    seen.set(eid, n);
    touched.add(eid);
    if (byId.has(eid)) d.employees = d.employees.map((x) => (x.id === eid ? emp : x));
    else d.employees.push(emp);
    byId.set(eid, emp);
  });
  if (noPhone.length) {
    const shown = noPhone.slice(0, 5).join(", ") + (noPhone.length > 5 ? ` and ${noPhone.length - 5} more` : "");
    problems.push(`No phone number for ${shown}. You can add phones later.`);
  }
  const added = [...touched].filter((id) => !before.has(id)).length;
  const updated = touched.size - added;
  const deps = d.departments.length - depsBefore;
  const parts = [`${plural(added, "person", "people")} added`];
  if (updated) parts.push(`${updated} updated`);
  if (deps) parts.push(plural(deps, "new department"));
  return `${parts.join(", ")}.`;
}

function num(s: string, what: string): number {
  const v = Number.parseFloat(s);
  if (!Number.isFinite(v)) throw new Error(`couldn't read the ${what} "${s}"`);
  return v;
}

// ---------------------------------------------------------------- training

function training(d: DraftConfig, mapping: Mapping, rows: Record<string, string>[], res: Resolver, problems: string[]) {
  const byId = new Map(d.employees.map((e) => [e.id, e]));
  // Other columns that name the same role (a job code next to a job title): learn them as aliases,
  // so a forecast that uses the code and a training file that uses the title land on the same role.
  const linked = Object.entries(mapping)
    .filter(([c, f]) => !f && /code|desc|title|job|position|name/.test(norm(c)) && !/employee|emp|tm|team|full|first|last/.test(norm(c)))
    .map(([c]) => c);
  let links = 0;
  const unknown = new Set<string>();
  rows.forEach((row, i) => {
    const m = mapped(row, mapping);
    const e = byId.get((m.employee_id ?? "").trim());
    if (!e) {
      unknown.add(m.employee_id || "(blank)");
      if (unknown.size <= 10) problems.push(`Row ${i + 2}: nobody on the roster has the ID "${m.employee_id ?? ""}", so we skipped it.`);
      return;
    }
    const names = splitList(m.role ?? "");
    for (const rname of names) {
      const rid = res.role(rname, e.home_department_id);
      if (names.length === 1) for (const col of linked) res.alias(rid, row[col] ?? "");
      if (!e.trained_role_ids.includes(rid)) {
        e.trained_role_ids.push(rid);
        links += 1;
      }
    }
  });
  if (unknown.size > 10) problems.push(`…and ${unknown.size - 10} more IDs that aren't on the roster.`);
  if (!d.employees.length) problems.push("Import the roster first: training rows are matched to people by employee ID.");
  return `${plural(links, "training record")} added.`;
}

// ---------------------------------------------------------------- availability

const OFF_WORDS = new Set([
  "off", "na", "n a", "none", "unavailable", "unavail", "x", "no", "not available", "not avail", "closed", "-", "n", "no availability",
]);
const ANY_WORDS = new Set(["any", "all", "all day", "open", "available"]);
const CSV_NOTE = "CSV import";

function availability(d: DraftConfig, mapping: Mapping, rows: Record<string, string>[], problems: string[]) {
  const byId = new Map(d.employees.map((e) => [e.id, e]));
  let people = 0;
  rows.forEach((row, i) => {
    const n = i + 2;
    const m = mapped(row, mapping);
    const e = byId.get((m.employee_id ?? "").trim());
    if (!e) {
      problems.push(`Row ${n}: nobody on the roster has the ID "${m.employee_id ?? ""}", so we skipped it.`);
      return;
    }
    const entries: AvailabilityEntry[] = [];
    const off = (weekday: number, start: number, end: number) =>
      entries.push({ weekday, start, end, kind: "unavailable", source: "employee", note: CSV_NOTE });
    WEEKDAY_SHORT.forEach((dayName, wd) => {
      const key = `avail_${["mon", "tue", "wed", "thu", "fri", "sat", "sun"][wd]}`;
      if (!(key in m)) return;
      const val = m[key].trim();
      if (!val || ANY_WORDS.has(norm(val))) return;
      if (OFF_WORDS.has(norm(val)) || val === "-") {
        off(wd, 0, 1440);
        if (norm(val).startsWith("not")) problems.push(`Row ${n}: ${e.name} ${dayName} "${val}" read as not available all day.`);
        return;
      }
      let windows: [number, number][];
      try {
        windows = splitList(val.replace(/,/g, ";"))
          .map(parseWindow)
          .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      } catch {
        problems.push(`Row ${n}: couldn't read ${e.name}'s ${dayName} "${val}", so we left that day open.`);
        return;
      }
      // Unavailable = the rest of the day outside the windows they can work.
      let t = 0;
      for (const [s, en] of windows) {
        if (s > t) off(wd, t, s);
        t = Math.max(t, en);
      }
      if (t < 1440) off(wd, t, 1440);
    });
    e.availability = [...(e.availability ?? []).filter((a) => a.note !== CSV_NOTE), ...entries];
    people += 1;
  });
  return `Availability read for ${plural(people, "person", "people")}.`;
}

// ---------------------------------------------------------------- forecast

type Parsed = { row: number; roleId: string; day: number; start: number; end: number | null; hc: number };

function forecast(d: DraftConfig, mapping: Mapping, rows: Record<string, string>[], res: Resolver, problems: string[]) {
  const slot = d.store.slot_minutes ?? 30;
  const weekStart = d.store.week_start;
  const parsed: Parsed[] = [];
  rows.forEach((row, i) => {
    const n = i + 2;
    const m = mapped(row, mapping);
    let days: number[];
    let start: number;
    let end: number | null = null;
    let raw: number;
    try {
      if (!m.role?.trim()) throw new Error("no role");
      if (looksLikeDayList(m.day ?? "")) days = parseDays(m.day);
      else {
        const one = weekDay(m.day ?? "", weekStart, problems, n);
        if (one === null) return;
        days = [one];
      }
      if (m.end) {
        start = parseTime(m.start ?? "");
        end = parseTime(m.end);
        if (end <= start) end += 1440; // overnight, e.g. 10:00 PM -> 6:00 AM
      } else if (/-|–| to /.test(m.start ?? "")) {
        [start, end] = parseWindow(m.start);
      } else {
        start = parseTime(m.start ?? "");
        if (m.duration) end = start + Math.trunc(num(m.duration, "length"));
      }
      raw = Number.parseFloat(m.headcount || "0");
      if (!Number.isFinite(raw)) throw new Error(`couldn't read the headcount "${m.headcount}"`);
    } catch (e) {
      problems.push(`Row ${n}: ${(e as Error).message}, so we skipped it.`);
      return;
    }
    const hc = Math.ceil(raw - 1e-9);
    if (hc !== raw && raw > 0) problems.push(`Row ${n}: ${m.headcount} people isn't a whole number, so we rounded up to ${hc}.`);
    if (hc <= 0) return;
    const roleId = res.role(m.role);
    for (const day of days) parsed.push({ row: n, roleId, day, start, end, hc });
  });

  // Rows with only a start time last as long as the gap to the next start in their group.
  const starts = new Map<string, number[]>();
  for (const p of parsed) if (p.end === null) starts.set(`${p.roleId}|${p.day}`, [...(starts.get(`${p.roleId}|${p.day}`) ?? []), p.start]);
  const spacing = (xs: number[]) => {
    const u = [...new Set(xs)].sort((a, b) => a - b);
    const diffs = u.slice(1).map((b, i) => b - u[i]).filter((x) => x > 0);
    return diffs.length ? Math.min(...diffs) : null;
  };
  const groupGap = new Map([...starts].map(([k, v]) => [k, spacing(v)]));
  const gaps = [...groupGap.values()].filter((g): g is number => !!g);
  const fileGap = gaps.length ? Math.min(...gaps) : null;
  if (starts.size && fileGap === null) {
    problems.push(`Rows have only a start time, so each one counts as one ${slot}-minute block. Add an end time or length column if that's wrong.`);
  }
  const fresh: DemandRequirement[] = parsed.map((p) => ({
    id: "",
    role_id: p.roleId,
    day: p.day,
    start: p.start,
    end: p.end ?? p.start + (groupGap.get(`${p.roleId}|${p.day}`) ?? fileGap ?? slot),
    headcount: p.hc,
    source: "corporate",
  }));

  // Times that don't fit the store's blocks: roll up to the peak headcount per block (never fewer people).
  const roleName = (id: string) => res.roleName(id);
  const offKey = new Set(fresh.filter((r) => r.start % slot || r.end % slot).map((r) => `${r.role_id}|${r.day}`));
  const out = fresh.filter((r) => !offKey.has(`${r.role_id}|${r.day}`));
  for (const key of [...offKey].sort()) {
    const [rid, dayS] = key.split("|");
    const day = Number(dayS);
    const peak = new Map<number, number>();
    for (const r of fresh) {
      if (r.role_id !== rid || r.day !== day) continue;
      for (let t = r.start - (r.start % slot); t < r.end; t += slot) peak.set(t, Math.max(peak.get(t) ?? 0, r.headcount));
    }
    for (const [t, h] of [...peak].sort((a, b) => a[0] - b[0])) {
      out.push({ id: "", role_id: rid, day, start: t, end: t + slot, headcount: h, source: "corporate" });
    }
    problems.push(`${roleName(rid)} on ${WEEKDAY_SHORT[day]}: times don't line up with your ${slot}-minute blocks, so we used the most people needed in each block.`);
  }
  const reqs = mergeSlots(out);
  plausible(d, reqs, problems);
  // Replace corporate demand only for the (role, day) pairs this file covers.
  const pairs = new Set(reqs.map((r) => `${r.role_id}|${r.day}`));
  d.demand = [...d.demand.filter((x) => !(x.source === "corporate" && pairs.has(`${x.role_id}|${x.day}`))), ...reqs];
  const roles = new Set(reqs.map((r) => r.role_id)).size;
  return `${plural(reqs.length, "staffing block")} for ${plural(roles, "role")}.`;
}

/** Merge back-to-back blocks with the same role, day and headcount. */
function mergeSlots(reqs: DemandRequirement[]): DemandRequirement[] {
  const sorted = [...reqs].sort((a, b) => a.role_id.localeCompare(b.role_id) || a.day - b.day || a.start - b.start);
  const out: DemandRequirement[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && last.role_id === r.role_id && last.day === r.day && last.headcount === r.headcount && last.end === r.start) last.end = r.end;
    else out.push({ ...r });
  }
  return out.map((r) => ({ ...r, id: `fc_${r.role_id}_${r.day}_${r.start}` }));
}

/** A headcount above the people trained for the role (or above 50) usually means a mapping mistake. */
function plausible(d: DraftConfig, reqs: DemandRequirement[], problems: string[]) {
  const trained = new Map<string, number>();
  for (const e of d.employees) for (const r of e.trained_role_ids) trained.set(r, (trained.get(r) ?? 0) + 1);
  const flagged = new Set<string>();
  for (const r of reqs) {
    const n = trained.get(r.role_id);
    const cap = n || 50;
    if (r.headcount > cap && !flagged.has(r.role_id)) {
      flagged.add(r.role_id);
      const name = d.roles.find((x) => x.id === r.role_id)?.name ?? r.role_id;
      problems.push(
        `${name}: ${r.headcount} people needed is more than ${n ? `the ${n} trained for it` : "50"}. Check the column mapping.`,
      );
    }
  }
}

/**
 * Fold problems that say the same thing about different rows into one line:
 * "Rows 45, 50 and 3 more: 0.5 people isn't a whole number, so we rounded up to 1."
 */
export function groupProblems(problems: string[]): string[] {
  const groups = new Map<string, number[]>();
  const order: string[] = [];
  for (const p of problems) {
    const m = /^Row (\d+): ([\s\S]*)$/.exec(p);
    const key = m ? m[2] : p;
    if (!groups.has(key)) {
      groups.set(key, []);
      order.push(key);
    }
    if (m) groups.get(key)!.push(Number(m[1]));
  }
  return order.map((key) => {
    const rows = groups.get(key)!;
    if (!rows.length) return key;
    if (rows.length === 1) return `Row ${rows[0]}: ${key}`;
    const shown = rows.slice(0, 3).join(", ");
    return `Rows ${shown}${rows.length > 3 ? ` and ${rows.length - 3} more` : ""}: ${key}`;
  });
}
