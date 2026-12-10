import { NotConfigured, signedIn } from "@/lib/server/session";
import { JobsNotConnected } from "@/lib/server/jobs";
import { LawTimeout, lookupLaw } from "@/lib/onboarding/server/law";

// POST /api/onboarding/law  { state: "IL", city: "chicago" | null }
// The labor-law rules the engine will apply at that location (its cited dataset), for the setup
// readiness checks: minimum wage and which equipment minors may not use. Answers the LawPack.

const noStore = { "cache-control": "no-store" };
const fail = (status: number, error: string) => Response.json({ error }, { status, headers: noStore });

export async function POST(request: Request) {
  let body: { state?: unknown; city?: unknown };
  try {
    body = await request.json();
  } catch {
    return fail(400, "That didn't arrive in one piece.");
  }
  const state = typeof body.state === "string" ? body.state.trim().toUpperCase() : "";
  const city = typeof body.city === "string" && body.city.trim() ? body.city.trim().toLowerCase().slice(0, 80) : null;
  if (!/^[A-Z]{2}$/.test(state)) return fail(400, "Pick a state.");

  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again.");
    const pack = await lookupLaw(me, { state, city });
    return Response.json(pack, { headers: noStore });
  } catch (e) {
    if (e instanceof JobsNotConnected || e instanceof NotConfigured) {
      console.error(e.message);
      return fail(503, "the engine isn't connected here");
    }
    if (e instanceof LawTimeout) return fail(504, "the engine took too long");
    console.error("law lookup", e);
    return fail(502, "the engine couldn't answer");
  }
}
