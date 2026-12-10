// Unit tests for the onboarding import, tagging and readiness logic. Expectations come from the
// hackathon's tests (apps/api/tests/test_imports.py) and its import packs' READMEs
// (packages/scenarios/import_packs), whose CSVs are copied into ./fixtures.
//
// Set ONBOARDING_OUT=<dir> to also write the config built from the example CSVs, for checking with
// the engine's own models (see STATUS-onboarding.md).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { applyStaffing, emptyDraft, storeIdFor } from "./draft";
import { autoTag, clearTag, decideTags, tagsFor } from "./equipment";
import { applyImport } from "./importers";
import { missingFields, proposeMapping, type ImportKind } from "./mapping";
import { birthDate, nextMonday, parseDate, parseDays, parseTime, parseWindow } from "./parse";
import { readiness, type LawState } from "./readiness";
import { configProblems } from "./schema";
import type { DraftConfig, DraftMeta, LawPack, LawRule } from "./types";

const FIX = join(__dirname, "fixtures");
const ROOT = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(FIX, p), "utf8");

function base(week = "2026-11-09", hours: [number, number] = [480, 1320]): DraftConfig {
  const d = emptyDraft(new Date("2026-11-05T12:00:00"));
  d.store.name = "Test store";
  d.store.id = storeIdFor(d.store.name);
  d.store.jurisdiction = { state: "TX", city: null };
  d.store.week_start = week;
  d.store.hours = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: hours[0], close: hours[1] }));
  return d;
}

function load(kind: ImportKind, config: DraftConfig, text: string, fix: Record<string, string | null> = {}) {
  const { columns, rows } = parseCsv(text);
  const mapping = { ...proposeMapping(kind, columns), ...fix };
  return applyImport(kind, config, mapping, rows);
}

/** A law pack from the engine's dataset files (federal + state), without the resolver's merging. */
function pack(state: string): LawPack {
  const rules: LawRule[] = [];
  for (const f of ["federal.json", `states/${state}.json`]) {
    const doc = JSON.parse(readFileSync(join(ROOT, "solver/src/laws", f), "utf8"));
    rules.push(...(doc.rules as LawRule[]));
  }
  return { jurisdiction: { state }, rules, coverage: "state_only", warnings: [] };
}

describe("csv", () => {
  it("reads quotes, a BOM and blank lines", () => {
    const { columns, rows } = parseCsv('﻿Employee ID,Name\r\n1,"Lee, Jordan"\r\n\r\n,,\n2,"Say ""hi"""\n');
    expect(columns).toEqual(["Employee ID", "Name"]);
    expect(rows).toEqual([
      { "Employee ID": "1", Name: "Lee, Jordan" },
      { "Employee ID": "2", Name: 'Say "hi"' },
    ]);
  });
});

describe("value parsing", () => {
  it("reads times, ranges and dates", () => {
    expect(parseTime("3pm")).toBe(900);
    expect(parseTime("12:30 AM")).toBe(30);
    expect(parseTime("1500")).toBe(900);
    expect(parseWindow("22:00-06:00")).toEqual([1320, 1800]);
    expect(parseWindow("6pm to 12am")).toEqual([1080, 1440]);
    expect(parseDate("31-Aug-1997")).toBe("1997-08-31");
    expect(parseDate("11/9/26")).toBe("2026-11-09");
    expect(() => parseDate("March 3, 1999")).toThrow(/couldn't read the date/);
    expect(parseDays("Fri-Mon")).toEqual([0, 4, 5, 6]);
    expect(parseDays("Tue/Thu/Sat")).toEqual([1, 3, 5]);
  });
  it("pivots a two-digit birth year to a working age and says so", () => {
    expect(birthDate("7/4/62", "2026-11-09")).toEqual({ date: "1962-07-04", pivoted: true });
    expect(birthDate("08/16/79", "2026-11-09").date).toBe("1979-08-16");
  });
  it("finds next Monday", () => {
    expect(nextMonday(new Date("2026-12-10T12:00:00"))).toBe("2026-12-14");
    expect(nextMonday(new Date("2026-12-14T12:00:00"))).toBe("2026-12-21");
  });
});

const ROSTER = `TM_ID,Team Member,Dept,Wage Rate,DOB,Cell,Emp Type,Hire Date,Skills
1001,Jordan Lee,Front of Store,$16.50,2001-04-02,(512) 555-0101,PT,2023-05-01,Cashier;Drive Up
1002,Casey Ng,Front of Store,$17.00,1999-09-12,512-555-0102,FT,2022-01-10,Cashier
1003,Riley Park,Receiving,$18.25,2009-01-15,5125550103,PT,2025-06-01,Truck Unload;Forklift
`;
const FORECAST = `Workload,Date,Interval,Required Staff
Cashier,Mon,08:00,2
Cashier,Mon,08:30,2
Cashier,Mon,09:00,3
Leader on Duty,Mon,08:00-22:00,1
`;
const AVAIL = `TM_ID,Avail Mon,Avail Tue,Avail Sat
1001,08:00-14:00,OFF,
`;

describe("column mapping", () => {
  it("maps a roster by name", () => {
    const m = proposeMapping("roster", parseCsv(ROSTER).columns);
    expect(m).toMatchObject({ TM_ID: "employee_id", "Wage Rate": "wage_per_hour", Dept: "home_department", DOB: "birth_date" });
    expect(missingFields("roster", m)).toEqual([]);
  });
  it("names what's still needed", () => {
    expect(missingFields("roster", proposeMapping("roster", ["Foo", "Bar"])).map((n) => n.need)).toContain("employee_id");
    const m = proposeMapping("roster", parseCsv(read("edge/roster_missing_wage.csv")).columns);
    expect(missingFields("roster", m).map((n) => n.need)).toEqual(["wage_per_hour"]);
    expect(missingFields("roster", { First: "first_name", Last: "last_name" }).map((n) => n.need)).not.toContain("name");
  });
  it("refuses to import with a required field unmapped", () => {
    const { rows } = parseCsv("Foo,Bar\n1,2\n");
    expect(() => applyImport("roster", base(), { Foo: null, Bar: null }, rows)).toThrow(/Still needed/);
  });
  it("doesn't read Manager as age", () => {
    const m = proposeMapping("roster", parseCsv(read("messy/roster.csv")).columns);
    expect(m.Manager).not.toBe("age");
  });
});

describe("roster, forecast and availability (hackathon test_imports)", () => {
  it("imports a roster with roles in a cell", () => {
    const r = load("roster", base(), ROSTER);
    const by = Object.fromEntries(r.config.employees.map((e) => [e.id, e]));
    expect(by["1001"].phone).toBe("+15125550101");
    expect(by["1001"].wage_per_hour).toBe(16.5);
    expect(by["1002"].status).toBe("full_time");
    expect(new Set(by["1001"].trained_role_ids)).toEqual(new Set(["cashier", "drive_up"]));
    expect(by["1003"].age).toBe(17);
    expect(r.newRoles).toEqual(expect.arrayContaining(["cashier", "drive_up", "truck_unload", "forklift"]));
    expect(r.config.roles.every((x) => x.gap_penalty_per_hour === 200)).toBe(true);
    expect(r.summary).toBe("3 people added, 2 new departments.");
  });
  it("merges forecast intervals and reads availability", () => {
    let c = load("roster", base(), ROSTER).config;
    c = load("forecast", c, FORECAST).config;
    const cash = c.demand.filter((d) => d.role_id === "cashier").map((d) => [d.start, d.end, d.headcount]);
    expect(cash).toEqual([
      [480, 540, 2],
      [540, 570, 3],
    ]);
    const lod = c.demand.filter((d) => d.role_id === "leader_on_duty");
    expect([lod[0].start, lod[0].end]).toEqual([480, 1320]);
    c = load("availability", c, AVAIL).config;
    const av = c.employees.find((e) => e.id === "1001")!.availability!;
    expect(new Set(av.map((a) => `${a.weekday},${a.start},${a.end}`))).toEqual(new Set(["0,0,480", "0,840,1440", "1,0,1440"]));
  });
});

describe("edge cases (import_packs/edge_cases)", () => {
  const withBase = () => load("roster", base(), read("edge/roster_base.csv")).config;
  it("overnight end column runs past midnight", () => {
    const c = load("forecast", withBase(), read("edge/forecast_overnight_end_column.csv")).config;
    expect(c.demand.map((d) => [d.day, d.start, d.end])).toEqual([[4, 1320, 1800]]);
  });
  it("hourly start-only rows last an hour each", () => {
    const c = load("forecast", withBase(), read("edge/forecast_hourly_start_only.csv")).config;
    expect(c.demand.map((d) => [d.start, d.end, d.headcount])).toEqual([[600, 780, 1]]);
  });
  it("15-minute rows roll up to the peak per 30-minute block", () => {
    const r = load("forecast", withBase(), read("edge/forecast_15min_slots.csv"));
    expect(r.config.demand.map((d) => [d.start, d.end, d.headcount])).toEqual([[600, 720, 3]]);
    expect(r.problems.join(" ")).toMatch(/don't line up with your 30-minute blocks/);
  });
  it("fractional headcounts round up and say so", () => {
    const r = load("forecast", withBase(), read("edge/forecast_fractional_hc.csv"));
    expect(r.config.demand.map((d) => [d.start, d.end, d.headcount])).toEqual([
      [600, 720, 1],
      [720, 840, 2],
    ]);
    expect(r.problems.filter((p) => /rounded up/.test(p))).toHaveLength(2);
  });
  it("dates from another week are skipped, not moved", () => {
    const r = load("forecast", withBase(), read("edge/forecast_other_week_dates.csv"));
    expect(r.config.demand).toEqual([]);
    expect(r.problems[0]).toMatch(/isn't in the week you're scheduling/);
  });
  it("overnight availability leaves the evening open", () => {
    const c = load("availability", withBase(), read("edge/availability_overnight.csv")).config;
    const e1 = c.employees.find((e) => e.id === "E1")!.availability!;
    expect(e1.map((a) => [a.weekday, a.start, a.end])).toEqual([
      [0, 0, 1320],
      [1, 0, 1440],
    ]);
  });
  it("splits a list of roles in one cell and keeps accents", () => {
    let c = withBase();
    c = load("training", c, read("edge/training_list_in_cell.csv")).config;
    expect(c.roles.map((r) => r.name)).toEqual(expect.arrayContaining(["Cashier", "Drive Up", "Guest Service Desk"]));
    const r = load("roster", base(), read("edge/roster_utf8_names.csv"));
    expect(r.config.employees.map((e) => e.name)).toContain("José Núñez-Ortíz");
  });
  it("reads a BOM header and first + last names", () => {
    expect(load("roster", base(), read("edge/roster_bom.csv")).config.employees.length).toBeGreaterThan(0);
    const r = load("roster", base(), read("edge/roster_first_last_age.csv"));
    expect(r.config.employees[0].name).toMatch(/ /);
    expect(r.config.employees[0].phone).toMatch(/^\+1\d{10}$/);
  });
  it("a header-only file has nothing to import", () => {
    const { columns, rows } = parseCsv(read("edge/roster_header_only.csv"));
    expect(() => applyImport("roster", base(), proposeMapping("roster", columns), rows)).toThrow(/no rows/);
  });
});

describe("equipment tags", () => {
  it("tags by name, with plain job titles kept without asking", () => {
    expect(tagsFor("forklift", "Forklift")).toEqual(["powered_industrial_truck"]);
    expect(clearTag("Forklift", "powered_industrial_truck")).toBe(true);
    expect(tagsFor("drive_up", "Drive Up")).toEqual([]);
    expect(tagsFor("deli", "Deli")).toEqual(["meat_slicer"]);
    expect(clearTag("Deli", "meat_slicer")).toBe(false);
    expect(tagsFor("barista", "Barista")).toEqual([]);
    expect(tagsFor("line_cook", "Line Cook")).toEqual(["cooking"]);
  });
  it("tags imported roles once and lets the leader decide", () => {
    let c = load("roster", base(), ROSTER).config;
    c.roles.push({ id: "deli", department_id: c.departments[0].id, name: "Deli", gap_penalty_per_hour: 200 });
    const t = autoTag(c, {});
    expect(t.config.role_tags).toEqual({ forklift: ["powered_industrial_truck"], deli: ["meat_slicer"] });
    expect(t.review.forklift.status).toBe("clear");
    expect(t.review.deli.status).toBe("auto");
    const again = autoTag(t.config, t.review);
    expect(again.tagged).toEqual([]);
    const removed = decideTags(t.config, t.review, "deli", "reject");
    expect(removed.config.role_tags.deli).toBeUndefined();
    expect(removed.review.deli.status).toBe("rejected");
    c = removed.config;
    expect(autoTag(c, removed.review).config.role_tags.deli).toBeUndefined();
  });
});

/** The clean pack (packages/scenarios/import_packs/clean_small_tx) as a leader would set it up. */
function cleanStore(): { config: DraftConfig; meta: DraftMeta; problems: string[] } {
  let c = base("2026-11-09", [540, 1260]);
  c.store.name = "Store #2104 Round Rock";
  c.store.id = storeIdFor(c.store.name);
  const problems: string[] = [];
  let meta: DraftMeta = { review: {}, autoPriority: [], staffing: {} };
  for (const kind of ["roster", "training", "availability", "forecast"] as ImportKind[]) {
    const r = load(kind, c, read(`clean/${kind}.csv`));
    problems.push(...r.problems);
    const t = autoTag(r.config, meta.review);
    c = t.config;
    meta = { ...meta, review: t.review, autoPriority: [...meta.autoPriority, ...r.newRoles] };
  }
  c.budget.weekly_hours_cap = 420;
  return { config: c, meta, problems };
}

describe("the example files (clean_small_tx) make a store the engine accepts", () => {
  it("imports every file and passes the contract check", () => {
    const { config, problems } = cleanStore();
    expect(config.employees).toHaveLength(15);
    expect(config.roles.map((r) => r.id).sort()).toEqual(["cashier", "drive_up", "guest_service_desk", "leader_on_duty", "softlines"]);
    expect(config.demand).toHaveLength(49);
    expect(problems.filter((p) => /skipped/.test(p))).toEqual([]);
    expect(configProblems(config)).toEqual([]);
    const law: LawState = { status: "ok", pack: pack("TX") };
    const r = readiness(config, law);
    expect(r.checks.filter((x) => !x.ok).map((x) => x.id)).toEqual([]);
    expect(r.ready).toBe(true);
    if (process.env.ONBOARDING_OUT) {
      mkdirSync(process.env.ONBOARDING_OUT, { recursive: true });
      writeFileSync(join(process.env.ONBOARDING_OUT, "clean-store.json"), JSON.stringify(config, null, 1));
    }
  });
  it("sample stores pass the contract check too", () => {
    for (const f of ["demo-store.json", "samples/demo-store-chicago.json", "samples/demo-store-seattle.json", "samples/demo-store-sf.json", "samples/demo-store-restaurant.json"]) {
      expect(configProblems(JSON.parse(readFileSync(join(ROOT, "src/data", f), "utf8")))).toEqual([]);
    }
  });
});

describe("the messy pack (messy_mid_ca)", () => {
  function messy() {
    let c = base("2026-11-09", [480, 1320]);
    c.store.jurisdiction = { state: "CA", city: null };
    c.store.pre_open_minutes = 180;
    const problems: Record<string, string[]> = {};
    let review = {};
    for (const kind of ["roster", "training", "availability", "forecast"] as ImportKind[]) {
      const r = load(kind, c, read(`messy/${kind}.csv`), kind === "roster" ? { Manager: null } : {});
      problems[kind] = r.problems;
      const t = autoTag(r.config, review);
      c = t.config;
      review = t.review;
    }
    c.budget.weekly_hours_cap = 700;
    return { c, problems, review };
  }
  it("names each planted roster problem", () => {
    const { c, problems } = messy();
    const text = problems.roster.join("\n");
    expect(c.employees).toHaveLength(24);
    expect(text).toMatch(/2207 is also on row/);
    expect(text).toMatch(/"7\/4\/62".* as 1962-07-04 \(age 64\)/);
    expect(text).toMatch(/"555-0185" isn't a full 10-digit number/);
    expect(text).toMatch(/couldn't read the date "March 3, 1999"/);
    expect(c.employees.find((e) => e.id === "2213")!.status).toBe("seasonal");
    expect(c.departments.filter((d) => /front/.test(d.id))).toHaveLength(1);
  });
  it("tags the forklift role so the 16-year-old is kept off it, and flags low pay", () => {
    const { c, review } = messy();
    const forklift = c.roles.find((r) => /forklift/i.test(r.name))!;
    expect(c.role_tags[forklift.id]).toEqual(["powered_industrial_truck"]);
    const r = readiness(c, { status: "ok", pack: pack("CA") }, review);
    const minors = r.checks.find((x) => x.id === "minors_on_tagged_roles")!;
    expect(minors.severity).toBe("warn");
    expect(minors.detail).toMatch(/\(16; /);
    const wage = r.checks.find((x) => x.id === "minimum_wage")!;
    expect(wage.ok).toBe(false);
    expect(wage.detail).toMatch(/\$15\.50/);
    const training = r.checks.find((x) => x.id === "training")!;
    expect(training.detail).toMatch(/BEAUTY|Beauty/);
    expect(r.ready).toBe(false);
  });
  it("availability reads 'Not Available' as unavailable", () => {
    const { c, problems } = messy();
    expect(problems.availability.join(" ")).toMatch(/read as not available all day/);
    const e = c.employees.find((x) => x.id === "2213")!;
    expect(e.availability!.some((a) => a.weekday === 0 && a.start === 0 && a.end === 1440)).toBe(true);
  });
});

describe("readiness without law and with gaps", () => {
  it("blocks on what's missing and waits for the law lookup", () => {
    const c = base();
    const r = readiness(c, { status: "loading" });
    const blocked = r.checks.filter((x) => x.severity === "block").map((x) => x.id);
    expect(blocked).toEqual(expect.arrayContaining(["jurisdiction", "budget", "roles", "employees", "demand", "minimum_wage"]));
    expect(r.ready).toBe(false);
    const err = readiness(c, { status: "error", message: "offline" });
    expect(err.checks.find((x) => x.id === "jurisdiction")!.severity).toBe("warn");
  });
});

describe("staffing step", () => {
  it("writes open-hours demand with a busier stretch", () => {
    let c = load("roster", base("2026-11-09", [540, 1260]), ROSTER).config;
    c = applyStaffing(c, "cashier", { base: 1, days: [0, 1], peak: { headcount: 3, start: 660, end: 840, days: [0] } });
    expect(c.demand.map((d) => [d.day, d.start, d.end, d.headcount])).toEqual([
      [0, 540, 660, 1],
      [0, 660, 840, 3],
      [0, 840, 1260, 1],
      [1, 540, 1260, 1],
    ]);
    c = applyStaffing(c, "cashier", { base: 2, days: [2], peak: null });
    expect(c.demand.map((d) => [d.day, d.headcount])).toEqual([[2, 2]]);
    expect(configProblems(c)).toEqual([]);
  });
});

describe("problem list", () => {
  it("folds repeats", async () => {
    const { groupProblems } = await import("./importers");
    expect(groupProblems(["Row 4: x", "Row 9: x", "Row 5: y", "Row 10: x", "Row 11: x", "Other"])).toEqual([
      "Rows 4, 9, 10 and 1 more: x",
      "Row 5: y",
      "Other",
    ]);
  });
});
