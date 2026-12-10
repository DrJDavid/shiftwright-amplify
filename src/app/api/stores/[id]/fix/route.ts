import { signedIn } from "@/lib/server/session";
import {
  UUID,
  answer,
  callerStore,
  fail,
  fixFailure,
  newestWeek,
  planSummary,
  recentCallouts,
  settleCallout,
  startFix,
} from "@/lib/server/fix";
import { checkFixInput } from "@/lib/workspace/repair";
import type { StoreConfig } from "@/lib/contracts";

// /api/stores/<id>/fix: call-outs for one of the caller's stores.
//   GET   the store's recent call-outs, newest first ({ callouts: [...], summary }). The newest
//         one still planning is settled from S3 first, so a reload picks up a plan that finished
//         meanwhile; summary is the newest one's (see GET /api/stores/<id>/fix/<calloutId>).
//   POST  { day, now, people: [{ employee_id, from_minute, reason }] }: plan the day against the
//         newest saved week. Writes the solver Lambda's fix job, records the call-out, and answers
//         { calloutId, jobId }; poll GET /api/stores/<id>/fix/<calloutId> for the plan.

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail(404, "We couldn't find that store.");
  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again to see call-outs.");
    const store = await callerStore(me, id);
    if (!store) return fail(404, "We couldn't find that store.");
    const rows = await recentCallouts(me, id);
    if (rows[0]?.state === "planning") rows[0] = (await settleCallout(me, rows[0])).row;
    const summary = rows[0] ? await planSummary(me, store.config, rows[0]) : null;
    return answer({ callouts: rows, summary });
  } catch (e) {
    return fixFailure(e, "list callouts");
  }
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail(404, "We couldn't find that store.");
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail(400, "That call-out didn't arrive in one piece. Try again.");
  }

  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again to report call-outs.");
    const store = await callerStore(me, id);
    if (!store) return fail(404, "We couldn't find that store.");
    const week = await newestWeek(me, id);
    if (!week) return fail(409, "Build the week first. Call-outs are fixed against it.");

    const checked = checkFixInput(body, store.config as Pick<StoreConfig, "employees">, week.schedule);
    if (!checked.ok) return fail(422, checked.error);

    const started = await startFix(me, store, week, checked.input);
    return answer(started);
  } catch (e) {
    return fixFailure(e, "start fix");
  }
}
