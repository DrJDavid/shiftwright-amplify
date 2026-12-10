# feat/repair status

Ported from the hackathon app: call-out repair (Call-outs tab), the compliance receipt (Receipt
tab), and readable per-shift "why" in the Schedule grid. Not pushed, not deployed.

## Built
- **Migration** `migrations/20261210180000_create_callouts.sql` (written, NOT applied):
  `public.callouts`, one row per call-out repair: people `[{employee_id, from_minute, reason}]`,
  day, time now, the week it repairs (`schedule_id`), latest fix `job_id`, `declined_employee_ids`,
  `state` planning/planned/failed/applied, the engine's `plan`, `applied_schedule_id`. Grants,
  RLS, owner-only policies, store-belongs-to-caller check, plus the same check for both schedule ids.
- **Server** `src/lib/server/fix.ts`; routes:
  - `GET/POST /api/stores/[id]/fix` list (newest settled from S3) / report and start the fix job
  - `GET /api/stores/[id]/fix/[calloutId]` settle and read (adds the day's coverage steps)
  - `POST .../[calloutId]/rerun` plan again with `declined_employee_ids`
  - `POST .../[calloutId]/apply` validate `schedule_if_none_accept` (quick `validate` job) and save
    it as the newest `schedules` row (`job_id = fix-<jobId>`, idempotent); refuses if the week changed
  - `GET /api/stores/[id]/law` the law pack (quick `law` job)
- **UI** `src/components/fix/*` (ReportForm, PlanView, FixTab, use-callout),
  `src/components/receipt/*` (ReceiptTab, use-law-pack); Workspace gets "Call-outs" and "Receipt"
  tabs (and `print:hidden` so the receipt prints alone); ScheduleGrid's why lines show names, not ids.
- **Pure logic + tests** `src/lib/workspace/repair.ts`, `receipt.ts`;
  `node --test src/lib/workspace/*.test.mjs` (19 pass). No framework added (node:test is built in).
- Call-in list for the offers branch: `callInList()` in repair.ts returns
  `{rank, employee_id, name, shift: {day, start, end, role_ids, segments}, why, added_cost_dollars,
  est_accept_prob, premium_pay_dollars, law_rule_ids, premium_note, declined}`. "Send offers" is a
  disabled button with "Offers arrive with the team app".

## End-to-end engine runs (solver Lambda, us-east-2, 2026-12-10, owner prefix `agent-repair-e2e`)
Demo store (`src/data/demo-store.json`), schedule from a 90 s solve (106 s engine; feasible,
92.41% coverage, $24,894.75, validator passed, 0 hard). Saturday 6:04a, call-outs e034, e052, e053:
- fix: engine 7.51 s, 10.4 s from S3 put to result.json
- 8 role moves, 1 longer shift (+$73.50), 3 called-out shifts removed, 13 stretches left open, 10 ranked call-ins
- week coverage 90.43% after the call-outs -> 90.81% with the plan -> 92.11% if the first choices say yes
- Saturday (day arithmetic): 94.1% before, 84.3% after the call-outs, 84.8% with the plan, 92.3% if yes
- wage cost: $24,894.75 built; $24,437.25 with the plan; $24,918.00 if all first choices accept
- Austin, TX has no predictive-scheduling rule, so no premiums (engine priced $0).
- re-run with e030, e022 declined: 6.72 s engine / 10.5 s wall; both left out; 8 call-ins
- validate of the repaired week (what apply runs): passed, 0 hard, 2.9 s wall

## Verified
- `npx tsc --noEmit`, `npx eslint src`, `npm run build` pass; 19 unit tests pass.
- Routes answer 401 without sign-in; bad ids 404.
- UI clicked through in the browser with a temporary harness page (deleted, never committed) that
  fed the real engine outputs above through mocked fix/law routes: report form (demo prefill),
  planning state, plan view, mark two "said no" + plan again (sent the right declined ids),
  apply, receipt (law rules with citations, minors, store rules, applied fix), shift why popover.

## Not verified
- Signed-in click-through against the preview backend: reading the test user's credentials was
  denied in this session, and `callouts` isn't applied there (`aws amplifygen3 migration list`
  shows it pending), so POST /fix would fail at the insert anyway.
- Optional chat tool for reporting a call-out: not built.

## You need to do
- Review and apply the migration (next preview deploy applies pending migrations).
- After that, click through Call-outs on preview as the test user.
