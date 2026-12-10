import { z } from "zod";
import { NotConfigured, signedIn } from "@/lib/server/session";
import { fail, newInviteCode, noStore, ownStore, UUID } from "@/lib/server/team";

// POST /api/stores/<id>/invites {employee_id} (the store's leader): a join link for that team
// member. The code is in the link only; the database keeps its hash. Earlier open invites for the
// same person are withdrawn so one link is live at a time.   -> { link, expires_at }
// DELETE /api/stores/<id>/invites?id=<invite id>: withdraw an invite.

const Body = z.object({ employee_id: z.string().min(1).max(64) });

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail(404, "We couldn't find that store.");
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "Say which team member to invite.");
  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again.");
    const store = await ownStore(me, id);
    if (!store) return fail(404, "We couldn't find that store.");
    const people = ((store.config.employees ?? []) as { id: string; name: string }[]);
    const person = people.find((p) => p.id === body.data.employee_id);
    if (!person) return fail(404, "That person isn't on this store's team.");

    const taken = await me.db
      .from("store_members")
      .select("user_id")
      .eq("store_id", id)
      .eq("employee_id", person.id)
      .maybeSingle();
    if (taken.error) throw taken.error;
    if (taken.data) return fail(409, `${person.name} has already joined.`);

    const old = await me.db.from("store_invites").delete().eq("store_id", id).eq("employee_id", person.id).is("redeemed_at", null);
    if (old.error) throw old.error;

    const { code, hash } = newInviteCode();
    const { data, error } = await me.db
      .from("store_invites")
      .insert({ store_id: id, employee_id: person.id, code_hash: hash })
      .select("expires_at")
      .single();
    if (error) throw error;

    const origin = new URL(request.url).origin;
    return Response.json({ link: `${origin}/join?code=${code}`, expires_at: data.expires_at }, { headers: noStore });
  } catch (e) {
    if (e instanceof NotConfigured) return fail(503, "The app isn't connected to its backend yet.");
    console.error("create invite", e);
    return fail(500, "We couldn't make that invite just now. Try again.");
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const inviteId = new URL(request.url).searchParams.get("id") ?? "";
  if (!UUID.test(id) || !UUID.test(inviteId)) return fail(404, "We couldn't find that invite.");
  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again.");
    const { error } = await me.db.from("store_invites").delete().eq("id", inviteId).eq("store_id", id);
    if (error) throw error;
    return Response.json({ ok: true }, { headers: noStore });
  } catch (e) {
    if (e instanceof NotConfigured) return fail(503, "The app isn't connected to its backend yet.");
    console.error("delete invite", e);
    return fail(500, "We couldn't withdraw that invite just now. Try again.");
  }
}
