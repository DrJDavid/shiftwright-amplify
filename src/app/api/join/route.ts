import { z } from "zod";
import { NotConfigured, signedIn } from "@/lib/server/session";
import { fail, noStore } from "@/lib/server/team";

// POST /api/join {code}: the signed-in user joins the store team the invite is for, as the team
// member it names (public.redeem_invite).   -> { store_id, employee_id }

const Body = z.object({ code: z.string().min(16).max(128) });

const WORDS: Record<string, [number, string]> = {
  invite_invalid: [404, "That invite link isn't valid anymore. Ask your store leader for a new one."],
  employee_taken: [409, "Someone has already joined as this team member. Ask your store leader to check."],
  not_signed_in: [401, "Sign in first, then open the link again."],
};

export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, WORDS.invite_invalid[1]);
  try {
    const me = await signedIn();
    if (!me) return fail(401, WORDS.not_signed_in[1]);
    const { data, error } = await me.db.rpc("redeem_invite", { p_code: body.data.code });
    if (error) {
      const hit = Object.keys(WORDS).find((k) => JSON.stringify(error).includes(k));
      if (hit) return fail(WORDS[hit][0], WORDS[hit][1]);
      throw error;
    }
    const row = (Array.isArray(data) ? data[0] : data) as { store_id: string; employee_id: string } | undefined;
    if (!row) return fail(404, WORDS.invite_invalid[1]);
    return Response.json(row, { headers: noStore });
  } catch (e) {
    if (e instanceof NotConfigured) return fail(503, "The app isn't connected to its backend yet.");
    console.error("join", e);
    return fail(500, "We couldn't add you to the team just now. Try again.");
  }
}
