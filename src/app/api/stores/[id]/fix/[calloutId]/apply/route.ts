import { signedIn } from "@/lib/server/session";
import { UUID, answer, applyFix, callerStore, fail, fixFailure, loadCallout } from "@/lib/server/fix";

// POST /api/stores/<id>/fix/<calloutId>/apply: put a finished plan on the schedule. The repaired
// week (call-outs removed, the changes that need nobody's yes made) is checked by the independent
// validator and saved as the store's newest week. Answers { scheduleId }.

export async function POST(_request: Request, ctx: { params: Promise<{ id: string; calloutId: string }> }) {
  const { id, calloutId } = await ctx.params;
  if (!UUID.test(id) || !UUID.test(calloutId)) return fail(404, "We couldn't find that call-out.");
  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again to apply this plan.");
    const store = await callerStore(me, id);
    if (!store) return fail(404, "We couldn't find that store.");
    const row = await loadCallout(me, id, calloutId);
    if (!row) return fail(404, "We couldn't find that call-out.");
    return answer(await applyFix(me, store, row));
  } catch (e) {
    return fixFailure(e, "apply fix");
  }
}
