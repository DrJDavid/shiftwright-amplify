import "server-only";

import { createHash, randomBytes } from "node:crypto";
import type { SignedIn } from "@/lib/server/session";

// Server helpers for the team member side (migrations/20261210190000_create_team.sql).

/** A new invite code (shown once, in a link) and the SHA-256 the database keeps. */
export function newInviteCode() {
  const code = randomBytes(24).toString("base64url"); // 32 characters
  return { code, hash: createHash("sha256").update(code, "utf8").digest("hex") };
}

/** The caller's own store (as its leader), or null: RLS returns no row for anyone else's. */
export async function ownStore(me: SignedIn, storeId: string) {
  const { data, error } = await me.db.from("stores").select("id, name, config").eq("id", storeId).maybeSingle();
  if (error) throw error;
  return data as { id: string; name: string; config: Record<string, unknown> } | null;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const noStore = { "cache-control": "no-store" };
export const fail = (status: number, error: string) => Response.json({ error }, { status, headers: noStore });
