import { signedIn } from "@/lib/server/session";
import { UUID, answer, callerStore, fail, fixFailure, loadCallout, rerunFix } from "@/lib/server/fix";

// POST /api/stores/<id>/fix/<calloutId>/rerun  { declined_employee_ids: [...] }
// Plan the same call-outs again, leaving out call-in candidates who said no. Answers { jobId };
// keep polling GET /api/stores/<id>/fix/<calloutId>.

export async function POST(request: Request, ctx: { params: Promise<{ id: string; calloutId: string }> }) {
  const { id, calloutId } = await ctx.params;
  if (!UUID.test(id) || !UUID.test(calloutId)) return fail(404, "We couldn't find that call-out.");
  let body: { declined_employee_ids?: unknown };
  try {
    body = await request.json();
  } catch {
    return fail(400, "That didn't arrive in one piece. Try again.");
  }
  const raw = Array.isArray(body.declined_employee_ids) ? body.declined_employee_ids : [];
  const declined = [...new Set(raw.filter((x): x is string => typeof x === "string" && x.length <= 64))].slice(0, 200);

  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again to plan call-outs.");
    const store = await callerStore(me, id);
    if (!store) return fail(404, "We couldn't find that store.");
    const row = await loadCallout(me, id, calloutId);
    if (!row) return fail(404, "We couldn't find that call-out.");
    const ids = new Set(((store.config as { employees?: { id: string }[] }).employees ?? []).map((e) => e.id));
    if (declined.some((d) => !ids.has(d))) return fail(422, "Someone marked as declined isn't on this store's team.");
    return answer(await rerunFix(me, store, row, declined));
  } catch (e) {
    return fixFailure(e, "rerun fix");
  }
}
