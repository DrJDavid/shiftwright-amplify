// Checks for receipt.ts. Run: node --test src/lib/workspace/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRules, describeViolation, minorProtections } from "./receipt.ts";

const law = (id, type, params, level = "federal") => ({
  id,
  type,
  params,
  level,
  jurisdiction: { state: "TX", city: "austin" },
  summary: id,
  citation: { url: "https://example.test", title: "t", excerpt: "", last_verified: "2026-01-01" },
  confidence: "high",
});
const config = {
  store: { school_week: true, employer_employee_count: 10, sector: null },
  roles: [{ id: "cashier", name: "Cashier" }, { id: "pit", name: "Forklift" }],
  role_tags: { pit: ["powered_industrial_truck"] },
  employees: [
    { id: "a", name: "Ana", age: 30, wage_per_hour: 15, trained_role_ids: ["cashier"] },
    { id: "k", name: "Kai", age: 17, wage_per_hour: 12, trained_role_ids: ["cashier", "pit"] },
  ],
};
const sh = (emp, day, start, end, role = "cashier", breaks = []) => ({
  id: `${emp}${day}`,
  employee_id: emp,
  day,
  start,
  end,
  breaks,
  segments: [{ role_id: role, start, end }],
});
const schedule = {
  shifts: [
    sh("a", 0, 480, 1020, "cashier", [{ start: 720, end: 750, kind: "meal", paid: false }]),
    sh("a", 1, 480, 1020),
    sh("k", 0, 960, 1200),
  ],
};
const validation = {
  passed: false,
  hard_count: 1,
  violations: [{ code: "below_minimum_wage", severity: "hard", message: "Wage under the minimum.", employee_id: "k", day: 0 }],
  recomputed_metrics: { overtime_hours: 0, premium_pay_dollars: 0 },
};

test("weekly overtime: counts hours from the shifts against the rule's threshold", () => {
  const [c] = checkRules(config, schedule, validation, [law("US.ot", "weekly_overtime", { threshold_hours: 15 })]);
  assert.equal(c.facts[0], "Most hours for one person this week: 17.5h (threshold 15h).");
  assert.equal(c.facts[1], "Over the threshold: Ana 17.5h.");
});

test("minimum wage: unattributed violations match by code", () => {
  const [c] = checkRules(config, schedule, validation, [law("TX.mw", "minimum_wage", { dollars_per_hour: 13 }, "state")]);
  assert.equal(c.violations.length, 1);
  assert.match(c.facts[0], /Lowest wage scheduled: \$12\.00 \(Kai\); minimum \$13\.00/);
  assert.equal(c.facts[1], "Below the minimum: Kai.");
});

test("minor limits: a school-week rule doesn't apply in a week without school, and quiet when no one is in the band", () => {
  const other = { ...config, store: { ...config.store, school_week: false } };
  const [na] = checkRules(other, schedule, null, [law("US.ml", "minor_limits", { age_min: 14, age_max: 15, school_week: true })]);
  assert.equal(na.applies, false);
  const [q] = checkRules(config, schedule, null, [law("US.ml", "minor_limits", { age_min: 14, age_max: 15, school_week: true })]);
  assert.equal(q.quiet, "no one aged 14–15 is scheduled");
});

test("meal breaks: long shifts and how many have the break", () => {
  const [c] = checkRules(config, schedule, null, [law("X.meal", "meal_break", { after_minutes: 300 })]);
  assert.equal(c.facts[0], "2 shifts longer than 5h; 1 of them have a meal break.");
});

test("predictive scheduling: not applicable below the employer size", () => {
  const [c] = checkRules(config, schedule, null, [law("C.ps", "predictive_scheduling", { applies_if_employees_over: 500 }, "city")]);
  assert.equal(c.applies, false);
  assert.match(c.notApplicable, /10 employees; the rule applies above 500/);
});

test("minors kept off barred roles they're trained for", () => {
  const list = minorProtections(config, schedule, [law("US.pit", "minor_prohibited_roles", { age_below: 18, role_tags: ["powered_industrial_truck"] })]);
  assert.equal(list.length, 1);
  assert.equal(list[0].employee.name, "Kai");
  assert.deepEqual(list[0].scheduledRoles.map((r) => r.name), ["Cashier"]);
  assert.deepEqual(list[0].workedBarred, []);
});

test("describeViolation adds who and when to the checker's message", () => {
  assert.equal(describeViolation(validation.violations[0], config), "Wage under the minimum. (Kai Mon)");
});
