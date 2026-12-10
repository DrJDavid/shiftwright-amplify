import "server-only";

import type { SampleId } from "../samples";

// The sample stores' configs, loaded on demand so each request reads only the one it needs.
const LOADERS: Record<SampleId, () => Promise<{ default: unknown }>> = {
  austin: () => import("@/data/demo-store.json"),
  chicago: () => import("@/data/samples/demo-store-chicago.json"),
  seattle: () => import("@/data/samples/demo-store-seattle.json"),
  sf: () => import("@/data/samples/demo-store-sf.json"),
  restaurant: () => import("@/data/samples/demo-store-restaurant.json"),
};

/** A fresh copy of a sample store's config, ready to save as the caller's own store. */
export async function sampleConfig(id: SampleId): Promise<{ name: string; config: Record<string, unknown> }> {
  const raw = (await LOADERS[id]()).default as { store: { name: string } };
  const config = structuredClone(raw) as Record<string, unknown> & { store: { name: string } };
  config.config_version = 1;
  return { name: config.store.name, config };
}
