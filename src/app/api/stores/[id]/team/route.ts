import { NotConfigured, signedIn } from "@/lib/server/session";
import { fail, noStore, ownStore, UUID } from "@/lib/server/team";

// GET /api/stores/<id>/team (the store's leader): who has joined, open invites, the latest
// published week, and team requests (pending first).
//   { members: [{employee_id, user_id, created_at}], invites: [{id, employee_id, created_at, expires_at}],
//     published: {published_at, week_start, source_job_id} | null, latest_job_id: string | null,
//     requests: [{id, employee_id, kind, details, note, state, decided_note, created_at, decided_at}] }

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail(404, "We couldn't find that store.");
  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again.");
    const store = await ownStore(me, id);
    if (!store) return fail(404, "We couldn't find that store.");

    const now = new Date().toISOString();
    const [members, invites, published, latest, requests] = await Promise.all([
      me.db.from("store_members").select("employee_id, user_id, created_at").eq("store_id", id),
      me.db
        .from("store_invites")
        .select("id, employee_id, created_at, expires_at")
        .eq("store_id", id)
        .is("redeemed_at", null)
        .gt("expires_at", now)
        .order("created_at", { ascending: false }),
      me.db
        .from("published_weeks")
        .select("published_at, week_start, source_job_id")
        .eq("store_id", id)
        .order("published_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      me.db
        .from("schedules")
        .select("job_id")
        .eq("store_id", id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      me.db
        .from("team_requests")
        .select("id, employee_id, kind, details, note, state, decided_note, created_at, decided_at")
        .eq("store_id", id)
        .order("created_at", { ascending: false })
        .limit(100),
    ]);
    for (const r of [members, invites, published, latest, requests]) if (r.error) throw r.error;

    const reqs = (requests.data ?? []) as { state: string }[];
    reqs.sort((a, b) => Number(b.state === "pending") - Number(a.state === "pending"));

    return Response.json(
      {
        members: members.data ?? [],
        invites: invites.data ?? [],
        published: published.data ?? null,
        latest_job_id: (latest.data?.job_id as string | undefined) ?? null,
        requests: reqs,
      },
      { headers: noStore },
    );
  } catch (e) {
    if (e instanceof NotConfigured) return fail(503, "The app isn't connected to its backend yet.");
    console.error("load team", e);
    return fail(500, "We couldn't load the team just now. Try again.");
  }
}
