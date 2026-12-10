import { signedIn } from "@/lib/server/session";
import { UUID, answer, callerStore, fail, fixFailure, loadCallout, planSummary, settleCallout } from "@/lib/server/fix";

// GET /api/stores/<id>/fix/<calloutId>: one call-out and its plan. While it is planning, reads
// the fix job from S3 and saves the plan on the row once the engine is done. Answers
// { callout, job, summary }: job is the S3 job's state while planning (else null); summary is the
// day's coverage at each step and the repaired week's wage cost, once there's a plan.

export async function GET(_request: Request, ctx: { params: Promise<{ id: string; calloutId: string }> }) {
  const { id, calloutId } = await ctx.params;
  if (!UUID.test(id) || !UUID.test(calloutId)) return fail(404, "We couldn't find that call-out.");
  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again to see this call-out.");
    const store = await callerStore(me, id);
    if (!store) return fail(404, "We couldn't find that store.");
    const row = await loadCallout(me, id, calloutId);
    if (!row) return fail(404, "We couldn't find that call-out.");
    const settled = await settleCallout(me, row);
    const summary = await planSummary(me, store.config, settled.row);
    return answer({ callout: settled.row, job: settled.job, summary });
  } catch (e) {
    return fixFailure(e, "read callout");
  }
}
