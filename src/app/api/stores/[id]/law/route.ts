import { signedIn } from "@/lib/server/session";
import { UUID, answer, callerStore, fail, fixFailure, lawPack } from "@/lib/server/fix";
import type { StoreConfig } from "@/lib/contracts";

// GET /api/stores/<id>/law: the labor-law rules that apply to the store's location, from the
// engine's cited dataset (the solver Lambda's `law` op). Never from anywhere else.

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail(404, "We couldn't find that store.");
  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again to see the labor rules.");
    const store = await callerStore(me, id);
    if (!store) return fail(404, "We couldn't find that store.");
    const config = store.config as StoreConfig;
    if (!config?.store?.jurisdiction) return fail(409, "This store has no location yet, so no labor rules apply.");
    return answer(await lawPack(me, id, config));
  } catch (e) {
    return fixFailure(e, "law pack");
  }
}
