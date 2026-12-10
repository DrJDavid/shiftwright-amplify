import { NotConfigured, signedIn } from "@/lib/server/session";
import { RULE_KINDS, ruleProblem, STRENGTHS, type Level } from "@/lib/agent/rules";
import { findPerson, findRole, loadStore, saveConfig, StoreMissing, type Config } from "@/lib/agent/store";

// POST /api/stores/<id>/rules: the leader saved a rule card. This is the only way a rule the
// assistant proposed becomes part of the store: the assistant can show the card, never click it.
// Body: { kind, params, applies_to?, level: firm|strong_preference|preference|not_a_rule, summary, wording }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (status: number, error: string) =>
  Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

/** Names in a rule's params -> ids. Throws a plain sentence when a name doesn't match one person or role. */
function resolve(config: Config, kind: string, params: Config): Config {
  const p = { ...params };
  if (Array.isArray(p.employee_ids)) p.employee_ids = p.employee_ids.map((n: string) => findPerson(config, String(n)).id);
  if (typeof p.employee_id === "string") p.employee_id = findPerson(config, p.employee_id).id;
  if (typeof p.role_id === "string") p.role_id = findRole(config, p.role_id).id;
  if (kind === "always_staffed" && !p.windows) p.windows = "store_hours";
  return p;
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail(404, "We couldn't find that store.");
  let body: Config;
  try {
    body = await request.json();
  } catch {
    return fail(400, "That rule didn't arrive in one piece. Try again.");
  }
  const kind = String(body.kind ?? "");
  const level = String(body.level ?? "");
  if (!(RULE_KINDS as readonly string[]).includes(kind)) return fail(400, "That isn't a rule the engine understands.");
  if (level !== "not_a_rule" && !(level in STRENGTHS)) return fail(400, "Choose how strong the rule is.");

  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again to save rules.");
    const { config } = await loadStore(me, id);

    if (level === "not_a_rule") return Response.json({ saved: false, level });

    let params: Config;
    let appliesTo: string[] | null = null;
    try {
      params = resolve(config, kind, (body.params ?? {}) as Config);
      if (Array.isArray(body.applies_to) && body.applies_to.length) {
        appliesTo = body.applies_to.map((n: unknown) => findPerson(config, String(n)).id);
      }
    } catch (e) {
      return fail(422, (e as Error).message);
    }
    const problem = ruleProblem(kind, params);
    if (problem) return fail(422, `This rule is missing something: ${problem}.`);

    const strength = STRENGTHS[level as Level];
    const rule = {
      id: `rule-${crypto.randomUUID().slice(0, 8)}`,
      kind,
      params,
      strength: strength.strength,
      weight_dollars: strength.weight,
      applies_to_employee_ids: appliesTo,
      source: "leader",
      status: "confirmed",
      evidence: typeof body.wording === "string" ? body.wording.slice(0, 500) : null,
      note: typeof body.summary === "string" ? body.summary.slice(0, 300) : "",
    };
    config.constraints = [...(config.constraints ?? []), rule];
    await saveConfig(me, id, config);
    return Response.json({ saved: true, id: rule.id, level, label: strength.label });
  } catch (e) {
    if (e instanceof StoreMissing) return fail(404, "We couldn't find that store.");
    if (e instanceof NotConfigured) return fail(503, "The app isn't connected to its backend yet.");
    console.error("save rule", e);
    return fail(500, "We couldn't save that rule. Try again.");
  }
}
