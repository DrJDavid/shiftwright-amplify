"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { JobView } from "@/lib/job-state";

// "Build the week" for one store: start a build (POST /api/stores/<id>/build) or follow one that
// is already running (resumed after a reload, or started by the chat agent), and poll
// GET /api/jobs/<jobId> until it is done or failed. That route saves a finished week; the caller's
// onSettled then reloads what it shows. Every number shown comes from the engine and validator.

const POLL_MS = 2500;

export type BuildPhase =
  | { kind: "idle" }
  | { kind: "starting"; startedAt: number }
  | { kind: "building"; jobId: string; startedAt: number }
  | { kind: "failed"; error: string };

export type Settled = { jobId: string; state: "done" | "failed"; saveError?: string };

async function readError(res: Response, fallback: string) {
  const body = await res.json().catch(() => null);
  return typeof body?.error === "string" ? body.error : fallback;
}

export function useWeekBuild(storeId: string, onSettled: (s: Settled) => void) {
  const [phase, setPhase] = useState<BuildPhase>({ kind: "idle" });
  const [now, setNow] = useState(0);
  const [note, setNote] = useState<string | null>(null); // a passing hiccup while polling
  const starting = useRef(false);
  const settled = useRef(onSettled);
  useEffect(() => {
    settled.current = onSettled;
  }, [onSettled]);

  /** Show progress for a build that is already running. startedAt: epoch ms. */
  const follow = useCallback((jobId: string, startedAt: number) => {
    setNote(null);
    setNow(Date.now());
    setPhase((p) => (p.kind === "building" && p.jobId === jobId ? p : { kind: "building", jobId, startedAt }));
  }, []);

  const start = useCallback(async () => {
    if (starting.current) return;
    starting.current = true;
    setNote(null);
    const startedAt = Date.now();
    setNow(startedAt);
    setPhase({ kind: "starting", startedAt });
    try {
      const res = await fetch(`/api/stores/${storeId}/build`, { method: "POST" });
      if (!res.ok) {
        setPhase({ kind: "failed", error: await readError(res, "We couldn't start building the week. Try again.") });
        return;
      }
      const { jobId } = (await res.json()) as { jobId: string };
      setPhase({ kind: "building", jobId, startedAt });
    } catch {
      setPhase({ kind: "failed", error: "We couldn't reach the server. Check your connection and try again." });
    } finally {
      starting.current = false;
    }
  }, [storeId]);

  const active = phase.kind === "starting" || phase.kind === "building";
  const startedAt = active ? phase.startedAt : 0;
  const jobId = phase.kind === "building" ? phase.jobId : "";

  // Tick the elapsed-time line once a second while building.
  useEffect(() => {
    if (!startedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [startedAt]);

  // Poll the job until it is done or failed.
  useEffect(() => {
    if (!jobId) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;

    async function poll() {
      let next = true;
      try {
        const res = await fetch(`/api/jobs/${jobId}`, { cache: "no-store" });
        if (!live) return;
        if (!res.ok) {
          const error = await readError(res, "We couldn't check on this build.");
          // A 500 or 502 may pass; anything else (signed out, not found, not connected) won't.
          if (res.status === 500 || res.status === 502) setNote(error);
          else {
            next = false;
            setPhase({ kind: "failed", error });
            settled.current({ jobId, state: "failed" });
          }
        } else {
          setNote(null);
          const view = (await res.json()) as JobView & { saveError?: string };
          if (!live) return;
          if (view.state === "failed") {
            next = false;
            setPhase({ kind: "failed", error: view.error });
            settled.current({ jobId, state: "failed" });
          } else if (view.state === "done") {
            next = false;
            setPhase({ kind: "idle" });
            settled.current({ jobId, state: "done", saveError: view.saveError });
          }
        }
      } catch {
        if (live) setNote("We lost touch with the server for a moment. Still checking.");
      }
      if (live && next) timer = setTimeout(poll, POLL_MS);
    }

    timer = setTimeout(poll, 800);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [jobId]);

  const elapsed = active ? Math.max(0, (now - startedAt) / 1000) : 0;
  return { phase, active, elapsed, note, start, follow };
}

export type WeekBuild = ReturnType<typeof useWeekBuild>;
