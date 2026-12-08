// Checks sign-up, sign-in and the owner-only policies on `stores` against a local stack or a
// preview deployment (never production). Signs up two NEW test users each run: delete them after
// with `aws amplifygen3 backend user delete --env preview --email <email> --yes`.
// Run: AMPLIFY_BACKEND_URL=... AMPLIFY_BACKEND_PUBLISHABLE_KEY=... \
//      CHECK_LOGIN_PASSWORD="$(openssl rand -base64 18)" node scripts/check-login.mjs
import { createClientFromEnv } from "@aws-amplifygen3/backend-client-js";

const password = process.env.CHECK_LOGIN_PASSWORD; // throwaway, never committed
if (!password) throw new Error("Set CHECK_LOGIN_PASSWORD");

async function user(tag) {
  const backend = createClientFromEnv(); // in Node each client is its own session
  const email = `check-${tag}-${Date.now()}@example.com`;
  console.log("test user:", email);
  for (const r of [
    await backend.auth.signUp.email({ email, password, name: tag }),
    await backend.auth.signIn.email({ email, password }),
  ]) if (r.error) throw new Error(r.error.message);
  return backend;
}

const a = await user("a"), b = await user("b");
const ins = await a.from("stores").insert({ name: "Check store (only a sees this)" }).select();
if (ins.error) throw new Error(`${ins.error.code} ${ins.error.message}`);
try {
  const own = (await a.from("stores").select("name")).data?.length;
  const other = (await b.from("stores").select("name")).data?.length;
  const anon = (await createClientFromEnv().from("stores").select("name")).data?.length ?? 0;
  // b must not be able to create a store owned by a.
  const aId = ins.data[0].owner_id;
  const spoof = await b.from("stores").insert({ name: "spoof", owner_id: aId });
  const ok = own === 1 && other === 0 && anon === 0 && !!spoof.error;
  console.log({ own, other, anon, spoofBlocked: !!spoof.error }, ok ? "OK" : "FAIL");
  process.exitCode = ok ? 0 : 1;
} finally {
  if (ins.data?.[0]) await a.from("stores").delete().eq("id", ins.data[0].id);
}
