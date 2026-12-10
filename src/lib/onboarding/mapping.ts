// Which of our fields each CSV column fills, ported from the hackathon importer (apps/api
// imports.py TARGETS, heuristic_mapping, requirements). Mapping direction:
// mapping[csv column] = our field, or null to ignore the column.

import { norm } from "./parse";

export type ImportKind = "roster" | "training" | "forecast" | "availability";

type Target = { required: boolean; synonyms: string[]; label: string };

const ID_SYNONYMS = ["id", "employee id", "emp id", "tm id", "tm_id", "team member id"];

const DAYS: [string, string, string[]][] = [
  ["mon", "monday", ["mo"]],
  ["tue", "tuesday", ["tues", "tu"]],
  ["wed", "wednesday", ["weds", "we"]],
  ["thu", "thursday", ["thur", "thurs", "th"]],
  ["fri", "friday", ["fr"]],
  ["sat", "saturday", ["sa"]],
  ["sun", "sunday", ["su"]],
];

export const TARGETS: Record<ImportKind, Record<string, Target>> = {
  roster: {
    employee_id: { required: true, label: "Employee ID", synonyms: [...ID_SYNONYMS, "badge", "employee number"] },
    name: { required: true, label: "Full name", synonyms: ["name", "full name", "employee name", "team member", "tm name"] },
    first_name: { required: false, label: "First name", synonyms: ["first", "first name", "given name"] },
    last_name: { required: false, label: "Last name", synonyms: ["last", "last name", "surname", "family name"] },
    phone: { required: false, label: "Phone", synonyms: ["phone", "mobile", "cell", "phone number", "contact"] },
    age: { required: false, label: "Age", synonyms: ["age"] },
    birth_date: { required: false, label: "Date of birth", synonyms: ["dob", "birth date", "birthdate", "date of birth"] },
    home_department: { required: true, label: "Department", synonyms: ["department", "dept", "home dept", "home department", "area"] },
    status: { required: false, label: "Full or part time", synonyms: ["status", "employment status", "emp type", "type", "ft/pt", "job status"] },
    wage_per_hour: { required: true, label: "Pay per hour", synonyms: ["wage", "wage rate", "pay rate", "rate", "hourly rate", "hourly wage", "pay"] },
    hire_date: { required: false, label: "Hire date", synonyms: ["hire date", "start date", "hired", "date hired"] },
    min_hours_week: { required: false, label: "Min hours a week", synonyms: ["min hours", "minimum hours", "min hrs"] },
    max_hours_week: { required: false, label: "Max hours a week", synonyms: ["max hours", "maximum hours", "max hrs"] },
    trained_roles: { required: false, label: "Roles they're trained for", synonyms: ["roles", "trained roles", "skills", "trained", "certifications", "training"] },
  },
  training: {
    employee_id: { required: true, label: "Employee ID", synonyms: ID_SYNONYMS },
    role: { required: true, label: "Role", synonyms: ["role", "roles", "skill", "skills", "training", "trained role", "certification", "job"] },
  },
  availability: {
    employee_id: { required: true, label: "Employee ID", synonyms: ID_SYNONYMS },
    ...Object.fromEntries(
      DAYS.map(([d, full, alts]) => [
        `avail_${d}`,
        {
          required: false,
          label: `${full[0].toUpperCase()}${full.slice(1)}`,
          synonyms: [
            `avail ${d}`, d, `${d} avail`, `${d} availability`, `available ${d}`, full,
            ...alts, ...alts.map((a) => `avail ${a}`), ...alts.map((a) => `${a} avail`),
          ],
        },
      ]),
    ),
    note: { required: false, label: "Note", synonyms: ["note", "notes", "comment", "comments"] },
  },
  forecast: {
    role: { required: true, label: "Role", synonyms: ["role", "job", "position", "workload", "labor group"] },
    day: { required: true, label: "Day or date", synonyms: ["day", "days", "date", "weekday", "dow", "day of week", "business date"] },
    start: { required: true, label: "Start time", synonyms: ["start", "start time", "from", "time", "interval", "interval start", "begin"] },
    end: { required: false, label: "End time", synonyms: ["end", "end time", "to", "interval end", "finish"] },
    duration: { required: false, label: "Length in minutes", synonyms: ["duration", "length", "minutes", "mins", "interval length", "duration minutes"] },
    headcount: {
      required: true,
      label: "People needed",
      synonyms: ["headcount", "hc", "staff", "required", "need", "needed", "required staff", "fte", "count", "req hc", "required hc", "req headcount"],
    },
  },
};

export type Mapping = Record<string, string | null>;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Name matching: exact synonym or field name first, then a synonym as a whole word inside the header. */
export function proposeMapping(kind: ImportKind, columns: string[]): Mapping {
  const targets = Object.entries(TARGETS[kind]);
  const mapping: Mapping = {};
  const used = new Set<string>();
  for (const col of columns) {
    const n = norm(col);
    const hit = targets.find(([f, t]) => !used.has(f) && (n === norm(f) || t.synonyms.some((s) => norm(s) === n)));
    if (hit) {
      mapping[col] = hit[0];
      used.add(hit[0]);
    }
  }
  for (const col of columns) {
    if (col in mapping) continue;
    const n = norm(col);
    const hit = targets.find(
      ([f, t]) =>
        !used.has(f) && t.synonyms.some((s) => norm(s).length > 2 && new RegExp(`\\b${escape(norm(s))}\\b`).test(n)),
    );
    mapping[col] = hit ? hit[0] : null;
    if (hit) used.add(hit[0]);
  }
  return mapping;
}

export type Need = { need: string; label: string; anyOf: string[][] };

/** What a mapping must cover: a need is met when all fields of any one alternative are mapped. */
export function requirements(kind: ImportKind): Need[] {
  const t = TARGETS[kind];
  const reqs: Need[] = Object.entries(t)
    .filter(([, v]) => v.required)
    .map(([f, v]) => ({ need: f, label: v.label, anyOf: [[f]] }));
  if (kind === "roster") {
    const name = reqs.find((r) => r.need === "name");
    if (name) {
      name.anyOf.push(["first_name", "last_name"]);
      name.label = "Full name (or first and last name)";
    }
    reqs.push({ need: "age", label: "Age or date of birth", anyOf: [["age"], ["birth_date"]] });
  }
  if (kind === "availability") {
    reqs.push({
      need: "avail_days",
      label: "At least one day (Monday to Sunday)",
      anyOf: Object.keys(t).filter((f) => f.startsWith("avail_")).map((f) => [f]),
    });
  }
  return reqs;
}

/** The needs a mapping still leaves open, as their plain labels. */
export function missingFields(kind: ImportKind, mapping: Mapping): Need[] {
  const mapped = new Set(Object.values(mapping).filter((v): v is string => !!v));
  return requirements(kind).filter((r) => !r.anyOf.some((alt) => alt.every((f) => mapped.has(f))));
}

export const fieldLabel = (kind: ImportKind, field: string) => TARGETS[kind][field]?.label ?? field.replace(/_/g, " ");

/** Best guess of a file's kind from its name; the leader can change it. */
export function guessKind(fileName: string): ImportKind {
  const n = fileName.toLowerCase();
  if (/train|skill|cert/.test(n)) return "training";
  if (/avail/.test(n)) return "availability";
  if (/forecast|workload|demand/.test(n)) return "forecast";
  return "roster";
}
