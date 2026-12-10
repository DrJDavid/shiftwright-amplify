import { z } from "zod";
import { NotConfigured, signedIn } from "@/lib/server/session";
import { fail, noStore, UUID } from "@/lib/server/team";
import { AvailabilityDetails, TimeOffDetails } from "@/lib/team/requests";

// POST /api/me/requests {store_id, kind, details, note?}: a team member asks their leader for an
//   availability change or time off. RLS checks they belong to the store and ask as themselves.
// PATCH /api/me/requests {id}: withdraw one of their pending requests.

const Post = z.discriminatedUnion("kind", [
  z.object({ store_id: z.string().regex(UUID), kind: z.literal("availability"), details: AvailabilityDetails, note: z.string().max(500).optional() }),
  z.object({ store_id: z.string().regex(UUID), kind: z.literal("time_off"), details: TimeOffDetails, note: z.string().max(500).optional() }),
]);

export async function POST(request: Request) {
  const body = Post.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    const msg = body.error.issues.find((i) => i.code === "custom")?.message;
    return fail(400, msg ?? "Fill in the days and times you're asking about.");
  }
  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again.");
    const { data: member, error: mErr } = await me.db
      .from("store_members")
      .select("employee_id")
      .eq("store_id", body.data.store_id)
      .eq("user_id", me.uid)
      .maybeSingle();
    if (mErr) throw mErr;
    if (!member) return fail(403, "You're not on that store's team.");

    const { data, error } = await me.db
      .from("team_requests")
      .insert({
        store_id: body.data.store_id,
        employee_id: member.employee_id,
        kind: body.data.kind,
        details: body.data.details,
        note: body.data.note?.trim() || null,
      })
      .select("id, kind, details, note, state, created_at")
      .single();
    if (error) throw error;
    return Response.json(data, { headers: noStore });
  } catch (e) {
    if (e instanceof NotConfigured) return fail(503, "The app isn't connected to its backend yet.");
    console.error("create request", e);
    return fail(500, "We couldn't send that request just now. Try again.");
  }
}

const Patch = z.object({ id: z.string().regex(UUID) });

export async function PATCH(request: Request) {
  const body = Patch.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "Say which request to withdraw.");
  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again.");
    const { data, error } = await me.db
      .from("team_requests")
      .update({ state: "withdrawn" })
      .eq("id", body.data.id)
      .eq("user_id", me.uid)
      .eq("state", "pending")
      .select("id, state")
      .maybeSingle();
    if (error) throw error;
    if (!data) return fail(409, "That request was already decided or withdrawn.");
    return Response.json(data, { headers: noStore });
  } catch (e) {
    if (e instanceof NotConfigured) return fail(503, "The app isn't connected to its backend yet.");
    console.error("withdraw request", e);
    return fail(500, "We couldn't withdraw that just now. Try again.");
  }
}
