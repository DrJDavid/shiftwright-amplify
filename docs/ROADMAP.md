# Roadmap: the full Shiftwright, on Amplify

Decided 2026-12-10: the rebuild keeps the whole hackathon app (`~/Development/shiftwright`,
`SPEC.md` and `apps/web`), with a team member side added. Nothing on this list gets cut without
David saying so. Contest deadline Jan 15, 2027; the app stays live through Feb 12.

## Done (weeks 1–3)

- Next.js on Amplify Gen 3: sign-in, Postgres with row-level security, stores / schedules / builds.
- The CP-SAT engine as a Lambda over S3 (solve, validate, fix, explain, conflicts, law).
- Store workspace: Schedule, Coverage, Team & rules; gap sheet with the engine's reasons.
- Store assistant (Claude Sonnet 4.6 on Bedrock) with tools and rule cards.

## Store leader side (ported from the hackathon)

| Piece | Hackathon source | Week of |
|-|-|-|
| Call-out repair: report call-outs, fix plan in seconds, ranked call-ins, apply the plan | `FixTab.tsx`, `callout.py`, `fix_day` | Dec 14 |
| Compliance receipt and per-shift "why" | `ReceiptTab.tsx`, `Shift.why` | Dec 14 |
| Onboarding: sample business, CSV import (roster, training, forecast), setup cards, readiness | `NewWorkplace.tsx`, `SampleBusiness.tsx`, `cards/*`, `import_flow.py`, `readiness.py` | Dec 14 |
| Equipment and minors review | `EquipmentReview.tsx`, `MinorLine.tsx`, `equipment.py` | Jan 4 |
| Inferred rules from past weeks (provisional until confirmed) | `rules.py`, `ProposeRuleCard` | Jan 4 |
| Rulebook with sources, decisions panel, tradeoff/approval cards | `Rulebook.tsx`, `DecisionsPanel.tsx`, `tradeoffs.py` | Jan 4 |

## Team member side (new)

| Piece | Week of |
|-|-|
| Store members and invites: a leader invites a team member, who signs in linked to their employee record | Dec 21 |
| Published weeks: the leader publishes; team members see a copy with no pay data | Dec 21 |
| My week (phone-sized): my shifts with their "why", hours | Dec 21 |
| Requests: availability and time off, approved by the leader, feeding the next build | Dec 21 |
| Shift offers on call-outs: ranked call-ins get in-app offers; first yes wins after a legality re-check | Dec 28 |
| Swaps, checked by the validator before the leader sees them | Dec 28 |

## Ship (weeks of Jan 4 and Jan 11)

Production connections (bucket, Bedrock) with David's yes, README, demo video, Builder Center
article, keep the free-plan database awake through judging, sign-up limits before launch.

Deferred: live Twilio texts (in-app offers carry the demo). Evals vs. baselines: optional.
