import { NotConfigured, signedIn } from "@/lib/server/session";
import { JobsNotConnected, putRequest } from "@/lib/server/jobs";

// POST /api/stores/<id>/build: start building the week for one of the caller's stores.
// Writes jobs/<uid>/<jobId>/request.json for the solver Lambda and answers { jobId }.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fail = (status: number, error: string) =>
  Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail(404, "We couldn't find that store.");

  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again to build a schedule.");

    // As the caller, so row-level security decides: another user's store reads as missing.
    const { data: store, error } = await me.db
      .from("stores")
      .select("id, config")
      .eq("id", id)
      .maybeSingle();
    if (error) {
      console.error("load store", error);
      return fail(502, "We couldn't load that store just now. Try again.");
    }
    if (!store) return fail(404, "We couldn't find that store.");

    const config = store.config as { employees?: unknown[]; store?: unknown } | null;
    if (!config?.store || !Array.isArray(config.employees) || config.employees.length === 0) {
      return fail(
        400,
        "This store has no hours or staff set up yet, so there's nothing to build. Try the demo store to see how it works.",
      );
    }

    const jobId = crypto.randomUUID();
    // time_limit_s null: let the engine run until it stops improving (up to 10 minutes by default).
    await putRequest(me.uid, jobId, { op: "solve", config, time_limit_s: null }, store.id as string);
    return Response.json({ jobId }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof JobsNotConnected) {
      console.error(e.message);
      return fail(503, "The schedule engine isn't connected to this app yet, so weeks can't be built right now.");
    }
    if (e instanceof NotConfigured) {
      console.error(e.message);
      return fail(503, "The app isn't connected to its backend yet. Try again later.");
    }
    console.error("start build", e);
    return fail(500, "We couldn't start building the week. Try again.");
  }
}
