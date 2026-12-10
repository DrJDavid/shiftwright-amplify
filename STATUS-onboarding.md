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

- UI (`src/components/onboarding/`): home page now offers "Set up my store" and "Try a sample store".
  `/stores/new` copies a sample (POST `{sample}`) and opens it. `/stores/new/setup` is a step rail
  (Store basics, Import your files, Roles, Team and training, Hours budget, Trucks and events, Staffing,
  Availability, Create) with the readiness meter beside it; each import shows the column mapping to
  confirm, then problems in plain words; auto equipment tags get Keep/Remove on the Roles step.
- Checks: `npx tsc --noEmit`, `npx eslint src`, `npm test` (29), `npm run build` all pass.
- Dev server against the preview backend (`.env.local`, gitignored, from `aws amplifygen3 deployment get`):
  `/stores/new` and the setup sign-in gate render; `POST /api/stores` and `/api/onboarding/law` answer 401
  when signed out.

## Not verified

- Signed-in click-through (creating a sample store and an imported store in the browser, and the law
  lookup through the solver Lambda). Signing in sends the test user's password to the hosted backend,
  which the agent's safety rules don't let it type; David can do it in a minute (steps in the report).

## Decisions

- The whole setup is a browser draft (saved in localStorage) until "Create store", which inserts one
  `stores` row. No new tables. Tag review and auto-priority bookkeeping stay in the draft, not the config.
- No structure templates (big-box/restaurant role lists): the hackathon's own new-workplace page used the
  empty template; roles come from the files or the Roles step.
- Corporate labor-model imports (labor hours, sales + labor standards, truck cases) and past-schedule
  history are not ported: the brief named roster, training and forecast.
