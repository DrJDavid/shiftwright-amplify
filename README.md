# Shiftwright

Builds the lowest-cost **legal** weekly schedule for a big-box store, repairs it when people
call out, and explains every decision. An LLM understands the store and explains the
schedule; a constraint solver builds it, so it cannot produce a schedule that breaks a hard rule.

Built on **AWS Amplify Gen 3** for the AWS *Amplify Your Ideas* competition (#workplace-efficiency).
The solver core comes from my earlier Shiftwright hackathon project
([DrJDavid/shiftwright](https://github.com/DrJDavid/shiftwright)); this is a new application around it.

> Status: week 1 scaffold. Sign-in and a per-leader list of stores, on Gen 3's managed Postgres.

## Architecture

| Part | Runs on |
|---|---|
| Pages and server routes (`src/`) | Next.js 16 on Amplify Gen 3 Hosting |
| Sign-in, store data (`migrations/`) | Amplify Gen 3 backend: managed Postgres with row-level security |
| Chat and explanations | Amazon Bedrock (Claude), server-side only *(planned)* |
| Solver, validator, labor-law data | Stateless Python Lambda with OR-Tools CP-SAT, `infra/` *(planned)* |

## Run it

Needs Node.js 22.12+, the latest AWS CLI v2 (it includes `aws amplifygen3`), and AWS credentials
(`aws login`).

```bash
npm install
aws amplifygen3 deploy            # deploys to the preview environment and prints its URL
```

Local development uses `aws amplifygen3 local run`, which needs Docker or Finch. Without them,
run `next dev` against a deployed preview backend by setting `AMPLIFY_BACKEND_URL` and
`AMPLIFY_BACKEND_PUBLISHABLE_KEY` from `aws amplifygen3 deployment get --id <id> --output json`.

## License

MIT, see [LICENSE](LICENSE).
