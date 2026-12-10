import "server-only";

import { putRequest, readJob } from "@/lib/server/jobs";
import type { SignedIn } from "@/lib/server/session";
import type { LawPack } from "../types";

// The labor-law pack for a location, from the engine's cited dataset (the solver Lambda's "law" op,
// solver/src/shiftwright_solver/jobs.py). Same S3 job folder and polling as every other job: the
// key carries the caller's id, so only they can read the answer. No store exists yet during setup,
// so the job's store-id metadata says so.

export class LawTimeout extends Error {}

export async function lookupLaw(me: SignedIn, jurisdiction: { state: string; city: string | null }, waitS = 25): Promise<LawPack> {
  const jobId = crypto.randomUUID();
  await putRequest(me.uid, jobId, { op: "law", jurisdiction }, "new-store-setup");
  const until = Date.now() + waitS * 1000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 800));
    const files = await readJob(me.uid, jobId);
    const result = files?.result as { ok?: boolean; result?: unknown; error?: string } | null;
    if (result) {
      if (!result.ok) throw new Error(result.error ?? "The engine couldn't look that up.");
      return result.result as LawPack;
    }
  }
  throw new LawTimeout("The engine didn't answer in time.");
}
