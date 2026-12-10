"use client";

import { useEffect, useState } from "react";
import type { LawPack } from "@/lib/contracts";

// The store's labor-law pack from GET /api/stores/<id>/law (the engine's cited dataset). Asked for
// once per store and jurisdiction per page load; the Fix and Receipt tabs share it.

export type LawPackState = { pack: LawPack | null; error: string | null; loading: boolean };

const cache = new Map<string, Promise<LawPack>>();

function fetchPack(key: string, storeId: string): Promise<LawPack> {
  let p = cache.get(key);
  if (!p) {
    p = fetch(`/api/stores/${storeId}/law`, { cache: "no-store" }).then(async (res) => {
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : "We couldn't load the labor rules.");
      return body as LawPack;
    });
    p.catch(() => cache.delete(key)); // a failure can be tried again
    cache.set(key, p);
  }
  return p;
}

/** `jurisdictionKey` changes when the store's location does, so the pack is asked for again. */
export function useLawPack(storeId: string, jurisdictionKey: string, enabled = true): LawPackState {
  const key = `${storeId}|${jurisdictionKey}`;
  const [state, setState] = useState<{ key: string; pack: LawPack | null; error: string | null }>({
    key: "",
    pack: null,
    error: null,
  });

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetchPack(key, storeId).then(
      (pack) => alive && setState({ key, pack, error: null }),
      (e: Error) => alive && setState({ key, pack: null, error: e.message }),
    );
    return () => {
      alive = false;
    };
  }, [key, storeId, enabled]);

  const current = state.key === key;
  return {
    pack: current ? state.pack : null,
    error: current ? state.error : null,
    loading: enabled && !current,
  };
}

/** "Austin TX predictive scheduling", for a rule id in a plan or receipt. */
export function lawLabel(rule: LawPack["rules"][number] | undefined, id: string): string {
  if (!rule) return id;
  const place =
    rule.level === "city" && rule.jurisdiction.city
      ? rule.jurisdiction.city.replace(/\b\w/g, (c) => c.toUpperCase())
      : rule.level === "federal"
        ? "Federal"
        : rule.jurisdiction.state;
  return `${place} ${rule.type.replace(/_/g, " ")}`;
}
