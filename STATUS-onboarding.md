# Onboarding (feat/onboarding): status

Porting the hackathon's new-store flow (`~/Development/shiftwright`: `NewWorkplace.tsx`,
`SampleBusiness.tsx`, `cards/*`, `SetupSteps.tsx`, `apps/api` `imports.py`, `import_flow.py`,
`readiness.py`, `equipment.py`, `templates.py`, `demand.py`) onto the Amplify stack.

## Done

- `src/lib/onboarding/` pure TypeScript port (no server needed):
  - `csv.ts` CSV reader (quotes, BOM, blank lines); `parse.ts` times, ranges, dates, birth-year pivot,
    pay, phone, status, day lists, week days.
  - `mapping.ts` column auto-mapping (name matching from `imports.TARGETS`), required-field rules with
    alternatives (name or first+last, age or DOB, at least one availability day).
  - `importers.ts` roster, training, availability and corporate forecast imports (role resolver with
    job-code aliases and abbreviations, forecast spacing, off-grid roll-up, merge, plausibility check),
    every skipped row or guess reported in plain words; `groupProblems` folds repeats.
  - `equipment.ts` hazard/equipment tagging by role name (forklift/PIT etc.), clear vs. needs-a-look,
    keep/remove decisions.
  - `readiness.ts` the hackathon's readiness checks, grouped into steps; law facts only from the
    engine's law pack.
  - `schema.ts` the engine's StoreConfig (models.py v1.5) as a zod schema plus reference checks.
  - `draft.ts` blank store, staffing step → demand; `priorities.ts` Must cover / Important / Nice to have tiers.
  - `samples.ts` sample stores list; `server/samples.ts`, `server/law.ts` (law pack via the solver
    Lambda's `law` op, same S3 job folder as builds).
- Sample stores copied from the hackathon fixtures: `src/data/samples/demo-store-{chicago,seattle,sf,restaurant}.json`
  (Austin stays `src/data/demo-store.json`).
- Example and template CSVs in `public/templates/` (examples = the hackathon's `clean_small_tx` pack).
- API: `POST /api/stores` (sample copy or a set-up config, checked against the contract, inserted as the
  signed-in user so RLS applies), `POST /api/onboarding/law`.
- Tests: vitest added (`npm test`), 29 tests on the import packs' CSVs (copied to `src/lib/onboarding/fixtures`).
- Engine check: the config built from the example CSVs passes `StoreConfig.model_validate` and a local
  20 s solve (`shiftwright_solver.jobs.run`): feasible, 62 shifts, 100% coverage, validator passed.

## In progress

- UI: `/stores/new` (samples or set up), `/stores/new/setup` (cards + readiness meter), home page links.

## Decisions

- The whole setup is a browser draft (saved in localStorage) until "Create store", which inserts one
  `stores` row. No new tables. Tag review and auto-priority bookkeeping stay in the draft, not the config.
- No structure templates (big-box/restaurant role lists): the hackathon's own new-workplace page used the
  empty template; roles come from the files or the Roles step.
- Corporate labor-model imports (labor hours, sales + labor standards, truck cases) and past-schedule
  history are not ported: the brief named roster, training and forecast.
