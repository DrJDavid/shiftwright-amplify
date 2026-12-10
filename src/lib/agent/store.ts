import "server-only";

import type { SignedIn } from "@/lib/server/session";

// Load and save one of the caller's stores. Every read and write goes out with the caller's own
// token, so row-level security decides: another user's store reads as missing and can't be written.

/* eslint-disable @typescript-eslint/no-explicit-any -- the store config is the engine's JSON
   (solver/src/shiftwright_contracts/models.py StoreConfig); the engine validates it on every build. */
export type Config = Record<string, any>;
export type Person = Record<string, any>;

export class StoreMissing extends Error {}

export async function loadStore(me: SignedIn, storeId: string): Promise<{ name: string; config: Config }> {
  const { data, error } = await me.db.from("stores").select("id, name, config").eq("id", storeId).maybeSingle();
  if (error) throw new Error(`load store: ${error.message ?? String(error)}`);
  if (!data) throw new StoreMissing("That store isn't yours or doesn't exist.");
  return { name: data.name as string, config: (data.config ?? {}) as Config };
}

/** Save the whole config, bumping config_version as the engine's contract asks. */
export async function saveConfig(me: SignedIn, storeId: string, config: Config): Promise<void> {
  const next = { ...config, config_version: Number(config.config_version ?? 1) + 1 };
  const { error } = await me.db
    .from("stores")
    .update({ config: next, updated_at: new Date().toISOString() })
    .eq("id", storeId);
  if (error) throw new Error(`save store: ${error.message ?? String(error)}`);
}

export async function latestSchedule(me: SignedIn, storeId: string) {
  const { data, error } = await me.db
    .from("schedules")
    .select("schedule, validation, created_at")
    .eq("store_id", storeId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`load schedule: ${error.message ?? String(error)}`);
  return data as { schedule: Config; validation: Config; created_at: string } | null;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();

/**
 * The employee a leader means: an id, a full name, or a short form like "Jules C." or "Jules".
 * Throws a plain sentence when nobody or several people match, so the agent asks instead of guessing.
 */
export function findPerson(config: Config, ref: string): Person {
  const people: Person[] = config.employees ?? [];
  const byId = people.find((p) => p.id === ref);
  if (byId) return byId;
  const want = norm(ref);
  const exact = people.filter((p) => norm(p.name) === want);
  if (exact.length === 1) return exact[0];
  const [first, last = ""] = want.split(" ");
  const loose = people.filter((p) => {
    const [pf, pl = ""] = norm(p.name).split(" ");
    return pf === first && pl.startsWith(last);
  });
  if (loose.length === 1) return loose[0];
  if (loose.length > 1 || exact.length > 1) {
    const names = (loose.length ? loose : exact).map((p) => p.name).join(", ");
    throw new Error(`"${ref}" could be ${names}. Ask which one.`);
  }
  throw new Error(`Nobody called "${ref}" is on the team.`);
}

export function findRole(config: Config, ref: string): Config {
  const roles: Config[] = config.roles ?? [];
  const want = norm(ref);
  const role = roles.find((r) => r.id === ref || norm(r.name) === want || norm(r.id.replace(/_/g, " ")) === want);
  if (!role) throw new Error(`There's no role called "${ref}". Roles: ${roles.map((r) => r.name).join(", ")}.`);
  return role;
}
