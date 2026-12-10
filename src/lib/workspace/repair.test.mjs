// Checks for repair.ts. Run: node --test src/lib/workspace/
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  afterCallouts,
  callInList,
  checkFixInput,
  daySteps,
  dayCoveragePct,
  fixJobState,
  humanizer,
  planMoney,
  planParts,
  workingAt,
} from "./repair.ts";

const config = {
  employees: [
    { id: "e1", name: "Ana Diaz" },
    { id: "e2", name: "Ben Ito" },
    { id: "e3", name: "Cy Moss" },
  ],
  roles: [{ id: "cashier", name: "Cashier" }, { id: "fitting_room", name: "Fitting Room" }],
  demand: [{ id: "d1", role_id: "cashier", day: 5, start: 480, end: 720, headcount: 2, source: "corporate" }],
};
const shift = (id, emp, day, start, end, role = "cashier") => ({
  id,
  employee_id: emp,
  day,
  start,
  end,
  segments: [{ role_id: role, start, end }],
});
const schedule = { shifts: [shift("s1", "e1", 5, 480, 720), shift("s2", "e2", 5, 480, 600), shift("s3", "e3", 4, 480, 720)] };

test("checkFixInput: cleans a good report, clamps 'from' to now, drops repeats", () => {
  const r = checkFixInput(
    { day: 5, now: 540, people: [{ employee_id: "e1", from_minute: 900, reason: " Sick " }, { employee_id: "e1" }] },
    config,
    schedule,
  );
  assert.equal(r.ok, true);
  assert.deepEqual(r.input, { day: 5, now: 540, people: [{ employee_id: "e1", from_minute: 540, reason: "Sick" }] });
});

test("checkFixInput: refuses people with no shift left, strangers, bad days", () => {
  assert.match(checkFixInput({ day: 5, now: 650, people: [{ employee_id: "e2" }] }, config, schedule).error, /Ben Ito has no shift left/);
  assert.match(checkFixInput({ day: 5, now: 0, people: [{ employee_id: "zz" }] }, config, schedule).error, /isn't on this store's team/);
  assert.match(checkFixInput({ day: 9, now: 0, people: [{ employee_id: "e1" }] }, config, schedule).error, /Pick the day/);
  assert.match(checkFixInput({ day: 5, now: 0, people: [] }, config, schedule).error, /Pick who/);
});

test("workingAt: only shifts on the day not yet over", () => {
  assert.deepEqual(workingAt(schedule.shifts, 5, 600).map((s) => s.id), ["s1"]);
});

test("fixJobState follows the Lambda's files", () => {
  const plan = { actions: [], outreach_queue: [], schedule_if_none_accept: {}, schedule_if_all_accept: {} };
  assert.deepEqual(fixJobState({ requestedAt: 100, status: null, result: null, now: 110 }), { state: "queued" });
  assert.equal(fixJobState({ requestedAt: 100, status: null, result: null, now: 200 }).state, "failed");
  assert.deepEqual(fixJobState({ requestedAt: 100, status: { started_at: 105 }, result: null, now: 120 }), { state: "running" });
  assert.equal(fixJobState({ requestedAt: 100, status: { started_at: 105 }, result: null, now: 400 }).state, "failed");
  const done = fixJobState({ requestedAt: 100, status: null, result: { ok: true, result: plan, elapsed_s: 7.5 }, now: 0 });
  assert.equal(done.state, "done");
  assert.equal(done.elapsed_s, 7.5);
  assert.deepEqual(fixJobState({ requestedAt: 1, status: null, result: { ok: false, error: "Bad day." }, now: 0 }), {
    state: "failed",
    error: "Bad day.",
  });
  assert.equal(fixJobState({ requestedAt: 1, status: null, result: { ok: true, result: {} }, now: 0 }).state, "failed");
});

const action = (lever, extra) => ({ lever, start: 480, end: 600, added_cost_dollars: 0, rationale: "", ...extra });
const plan = {
  actions: [
    action("drop_coverage", { employee_id: "e1", role_id: "cashier" }),
    action("drop_coverage", { role_id: "cashier", start: 600, added_cost_dollars: 240 }),
    action("drop_coverage", { role_id: "fitting_room", start: 500, added_cost_dollars: 60 }),
    action("reassign", { employee_id: "e2", role_id: "cashier" }),
    action("extend", { employee_id: "e3", added_cost_dollars: 73.5, premium_pay_dollars: 10 }),
  ],
  outreach_queue: [
    { rank: 2, employee_id: "e2", proposed_shift: shift("c2", "e2", 5, 600, 720), added_cost_dollars: 75, est_accept_prob: 0.75, why: "b" },
    {
      rank: 1,
      employee_id: "e3",
      proposed_shift: { ...shift("c1", "e3", 5, 540, 840), segments: [{ role_id: "cashier", start: 540, end: 660 }, { role_id: "fitting_room", start: 660, end: 840 }, { role_id: "cashier", start: 800, end: 840 }] },
      added_cost_dollars: 86.25,
      est_accept_prob: 0.875,
      why: "a",
      law_rule_ids: ["X.1"],
    },
  ],
  schedule_if_all_accept: { metrics: { total_wage_cost: 1100 } },
  schedule_if_none_accept: { metrics: { total_wage_cost: 900 } },
};

test("planParts sorts the engine's actions by what they mean", () => {
  const p = planParts(plan);
  assert.equal(p.calledOut.length, 1);
  assert.deepEqual(p.uncovered.map((a) => a.role_id), ["fitting_room", "cashier"]);
  assert.equal(p.moves.length, 1);
  assert.equal(p.changes[0].lever, "extend");
});

test("planMoney sums the engine's own action costs, leaving gap penalties out", () => {
  assert.deepEqual(planMoney(plan, 1000), {
    rightAway: 73.5,
    premiumRightAway: 10,
    wageBefore: 1000,
    wageAfter: 900,
    wageIfAllAccept: 1100,
  });
});

test("callInList: ranked, named, distinct roles, declined marked", () => {
  const list = callInList(plan.outreach_queue, config, ["e2"]);
  assert.deepEqual(list.map((c) => [c.rank, c.name, c.declined]), [[1, "Cy Moss", false], [2, "Ben Ito", true]]);
  assert.deepEqual(list[0].shift.role_ids, ["cashier", "fitting_room"]);
  assert.deepEqual(list[0].law_rule_ids, ["X.1"]);
  assert.equal(list[1].premium_pay_dollars, 0);
});

test("dayCoveragePct: demand met per minute, with people left out", () => {
  // 8a–12p needs 2 cashiers: e1 all of it, e2 8–10a -> (240 + 120) / 480
  assert.equal(dayCoveragePct(config, schedule, 5), 75);
  assert.equal(dayCoveragePct(config, schedule, 5, ["e1"]), 25);
  assert.equal(dayCoveragePct(config, schedule, 4), null);
  assert.equal(dayCoveragePct(config, null, 5), null);
});

test("humanizer swaps ids for names and 24-hour times for 12-hour", () => {
  const h = humanizer(config);
  assert.equal(h("Move e2 from fitting_room to cashier 11:00–18:00."), "Move Ben Ito from Fitting Room to Cashier 11a–6p.");
  assert.equal(h("e1 called out at 06:04"), "Ana Diaz called out at 6:04a");
});

test("afterCallouts cuts called-out shifts at when they left, keeps everyone else", () => {
  const input = { day: 5, now: 540, people: [{ employee_id: "e1", from_minute: 600, reason: "" }, { employee_id: "e2", from_minute: 300, reason: "" }] };
  const left = afterCallouts(schedule.shifts, input);
  // e1 out from 9a (the earlier of "from" and now); e2's whole shift starts after 5a so it's gone
  assert.deepEqual(left.map((s) => [s.id, s.end]), [["s1", 540], ["s3", 720]]);
  assert.deepEqual(left[0].segments, [{ role_id: "cashier", start: 480, end: 540 }]);
});

test("daySteps reads coverage before, after the call-outs, and with the plan", () => {
  const input = { day: 5, now: 480, people: [{ employee_id: "e1", from_minute: 480, reason: "" }] };
  const p = { schedule_if_none_accept: { shifts: [shift("x", "e2", 5, 480, 720)] }, schedule_if_all_accept: { shifts: [shift("x", "e2", 5, 480, 720), shift("y", "e3", 5, 480, 720)] } };
  assert.deepEqual(daySteps(config, schedule, p, input), { before: 75, afterCallouts: 25, withPlan: 50, ifAllAccept: 100 });
});

test("humanizer swaps extra ids too (store rules)", () => {
  const h = humanizer(config, new Map([["c_lod", "rule: leader always on duty"]]));
  assert.equal(h("Keeps Leader on Duty staffed (c_lod)"), "Keeps Leader on Duty staffed (rule: leader always on duty)");
});
