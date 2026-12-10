import { NotConfigured, signedIn } from "@/lib/server/session";
import { JobsNotConnected } from "@/lib/server/jobs";
import { reconcileBuilds, type RunningBuild } from "@/lib/server/builds";

// GET /api/stores/<id>/latest: what the workspace shows when it loads.
// First settles the store's running builds from S3 (reconcileBuilds: a build that finished while
// no tab was open gets its schedule saved here), then answers
//   { store: {id, name, config}, schedule, validation, saved_at, build, running, engine }
// schedule/validation: the newest saved week, or null. build: when that week's build started and
// the engine finished, if the build was recorded. running: the newest build still going, or null.
// engine: "not_connected" when the job bucket isn't connected (running builds weren't checked).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const noStore = { "cache-control": "no-store" };
const fail = (status: number, error: string) => Response.json({ error }, { status, headers: noStore });

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail(404, "We couldn't find that store.");

  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again to see this store.");

    const { data: store, error: storeError } = await me.db
      .from("stores")
      .select("id, name, config")
      .eq("id", id)
      .maybeSingle();
    if (storeError) {
      console.error("load store", storeError);
      return fail(502, "We couldn't load that store just now. Try again.");
    }
    if (!store) return fail(404, "We couldn't find that store.");

    let running: RunningBuild | null = null;
    let engine: "connected" | "not_connected" = "connected";
    try {
      running = await reconcileBuilds(me, id);
    } catch (e) {
      if (!(e instanceof JobsNotConnected)) throw e;
      console.error(e.message);
      engine = "not_connected";
    }

    const { data: latest, error: schedError } = await me.db
      .from("schedules")
      .select("job_id, schedule, validation, created_at")
      .eq("store_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (schedError) {
      console.error("load schedule", schedError);
      return fail(502, "We couldn't load this store's schedule just now. Try again.");
    }

    let build: { started_at: string; finished_at: string | null } | null = null;
    if (latest?.job_id) {
      const { data: row, error } = await me.db
        .from("builds")
        .select("created_at, finished_at")
        .eq("job_id", latest.job_id)
        .maybeSingle();
      if (error) console.error("load build", error);
      if (row) build = { started_at: row.created_at as string, finished_at: (row.finished_at as string | null) ?? null };
    }

    return Response.json(
      {
        store,
        schedule: latest?.schedule ?? null,
        validation: latest?.validation ?? null,
        saved_at: latest?.created_at ?? null,
        build,
        running,
        engine,
      },
      { headers: noStore },
    );
  } catch (e) {
    if (e instanceof NotConfigured) {
      console.error(e.message);
      return fail(503, "The app isn't connected to its backend yet. Try again later.");
    }
    console.error("load workspace", e);
    return fail(500, "We couldn't load this store just now. Try again.");
  }
}
