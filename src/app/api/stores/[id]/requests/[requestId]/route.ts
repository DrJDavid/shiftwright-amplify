import { z } from "zod";
import { NotConfigured, signedIn } from "@/lib/server/session";
import { fail, noStore, ownStore, UUID } from "@/lib/server/team";
import { applyRequest, type RequestKind } from "@/lib/team/requests";
import { saveConfig } from "@/lib/agent/store";
import type { StoreConfig } from "@/lib/contracts";

// PATCH /api/stores/<id>/requests/<requestId> {decision: "approve"|"decline", note?} (the leader).
// Approving availability or time off writes it into the store setup first (so the next build
// honors it), then marks the request; if the setup can't take it, the request stays pending.
//   -> { state, config_changed }

const Body = z.object({ decision: z.enum(["approve", "decline"]), note: z.string().max(500).optional() });

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string; requestId: string }> }) {
  const { id, requestId } = await ctx.params;
  if (!UUID.test(id) || !UUID.test(requestId)) return fail(404, "We couldn't find that request.");
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "Approve or decline the request.");
  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again.");
    const store = await ownStore(me, id);
    if (!store) return fail(404, "We couldn't find that store.");

    const { data: req, error } = await me.db
      .from("team_requests")
      .select("id, employee_id, kind, details, note, state")
      .eq("id", requestId)
      .eq("store_id", id)
      .maybeSingle();
    if (error) throw error;
    if (!req) return fail(404, "We couldn't find that request.");
    if (req.state !== "pending") return fail(409, "That request was already decided or withdrawn.");

    // Work out the new setup before deciding, so a request that can't apply stays pending.
    let next: StoreConfig | null = null;
    if (body.data.decision === "approve") {
      try {
        next = applyRequest(
          store.config as unknown as StoreConfig,
          req.employee_id as string,
          req.kind as RequestKind,
          req.details,
          (req.note as string | null) ?? null,
        );
      } catch (e) {
        return fail(422, e instanceof Error ? e.message : "That request can't be applied.");
      }
    }

    // Decide first, only if it's still pending: a member can withdraw (never edit) a pending
    // request, so what was read above is what gets decided, and a withdraw that lands first wins.
    const state = body.data.decision === "approve" ? "approved" : "declined";
    const upd = await me.db
      .from("team_requests")
      .update({ state, decided_note: body.data.note ?? null, decided_at: new Date().toISOString() })
      .eq("id", requestId)
      .eq("state", "pending")
      .select("state")
      .maybeSingle();
    if (upd.error) throw upd.error;
    if (!upd.data) return fail(409, "That request was withdrawn or decided while you were looking. Reload to see it.");

    if (next) {
      try {
        await saveConfig(me, id, next as unknown as Record<string, unknown>);
      } catch (e) {
        // Put the request back so the leader can try again; the setup didn't change.
        await me.db.from("team_requests").update({ state: "pending", decided_note: null, decided_at: null }).eq("id", requestId);
        throw e;
      }
    }

    return Response.json({ state, config_changed: Boolean(next) }, { headers: noStore });
  } catch (e) {
    if (e instanceof NotConfigured) return fail(503, "The app isn't connected to its backend yet.");
    console.error("decide request", e);
    return fail(500, "We couldn't save that decision just now. Try again.");
  }
}
