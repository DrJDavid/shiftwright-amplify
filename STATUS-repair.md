# feat/repair status

Porting call-out repair (Fix tab), the compliance receipt and per-shift "why" from the hackathon app.

## Done
- Migration `migrations/20261210180000_create_callouts.sql` (written, NOT applied): `public.callouts`,
  one row per call-out repair (people, day, time now, declined call-ins, latest fix job, plan, applied week).
- Server: `src/lib/server/fix.ts`; routes under `src/app/api/stores/[id]/fix/**` and `src/app/api/stores/[id]/law`.
- Pure logic `src/lib/workspace/repair.ts`, tests `repair.test.mjs` (`node --test src/lib/workspace/*.test.mjs`).
- End-to-end fix op run against the real solver Lambda (see below).

## In progress
- Fix tab UI, Receipt tab, per-shift why check.

## End-to-end fix op (solver Lambda, us-east-2, 2026-12-10)
Demo store (`src/data/demo-store.json`), schedule from a 90 s solve (feasible, 92.41% coverage,
validator passed, 0 hard). Saturday 6:04a, call-outs e034, e052, e053:
- engine 7.51 s (FIX_LIMIT_S 8), wall clock from S3 put to result.json 10.4 s
- 8 role moves, 1 extension (+$73.50), 3 called-out shifts removed, 13 stretches left open, 10 ranked call-ins
- week coverage 90.43% after the call-outs -> 92.11% if the first choices say yes / 90.81% with no call-ins
- wage cost: built week $24,894.75; plan with no call-ins $24,437.25; if all accept $24,918.00
- Austin, TX: no predictive-scheduling rule, so no premiums.

## You need to do
- Apply the migration on the next preview deploy (after review).
