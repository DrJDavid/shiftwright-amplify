import { NotConfigured, signedIn } from "@/lib/server/session";
import { configProblems } from "@/lib/onboarding/schema";
import { isSampleId } from "@/lib/onboarding/samples";
import { sampleConfig } from "@/lib/onboarding/server/samples";

// POST /api/stores: create one of the caller's stores and answer { id }.
//   { sample: "austin" | "chicago" | ... }  a private copy of a sample store
//   { name, config }                        a store set up in /stores/new/setup
// The row is inserted with the caller's own token, so row-level security sets and checks the owner.
// A config is checked against the engine's contract first, so the store can be built later.

const noStore = { "cache-control": "no-store" };
const fail = (status: number, error: string, details?: string[]) =>
  Response.json({ error, ...(details ? { details } : {}) }, { status, headers: noStore });

export async function POST(request: Request) {
  let body: { sample?: unknown; name?: unknown; config?: unknown };
  try {
    body = await request.json();
  } catch {
    return fail(400, "That didn't arrive in one piece. Try again.");
  }

  let name: string;
  let config: Record<string, unknown>;
  if (body.sample !== undefined) {
    if (!isSampleId(body.sample)) return fail(400, "We don't have that sample store.");
    ({ name, config } = await sampleConfig(body.sample));
  } else {
    name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 120) return fail(400, "Give the store a name (up to 120 characters).");
    if (!body.config || typeof body.config !== "object") return fail(400, "The store's setup is missing.");
    config = body.config as Record<string, unknown>;
    const problems = configProblems(config);
    if (problems.length) {
      console.error("new store config", problems);
      return fail(422, "Something in the setup isn't in a shape the schedule engine can read.", problems);
    }
  }

  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again to add a store.");
    const { data, error } = await me.db.from("stores").insert({ name, config }).select("id").single();
    if (error || !data) {
      console.error("create store", error);
      return fail(502, "We couldn't save the store just now. Try again.");
    }
    return Response.json({ id: data.id }, { status: 201, headers: noStore });
  } catch (e) {
    if (e instanceof NotConfigured) {
      console.error(e.message);
      return fail(503, "The app isn't connected to its backend yet. Try again later.");
    }
    console.error("create store", e);
    return fail(500, "We couldn't save the store just now. Try again.");
  }
}
