"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CalloutRow, FixInput, PlanSummary } from "@/lib/workspace/repair";

// The Fix tab's call-out: report it, follow the engine's plan, plan again without people who said
// no, apply it. Talks to /api/stores/<id>/fix/**. The newest call-out is picked up on load, so a
// reload (or another tab) lands on the same plan.

const POLL_MS = 1500;

export type CalloutState = {
  row: CalloutRow | null;
  summary: PlanSummary | null;
  /** First load of the store's newest call-out. */
  loading: boolean;
  /** Reporting, planning again or applying: waiting on the server. */
  busy: "report" | "rerun" | "apply" | null;
  error: string | null;
};

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", ...init });
  } catch {
    throw new Error("We couldn't reach the server. Check your connection and try again.");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : "Something went wrong. Try again.");
  return body as T;
}

const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export function useCallout(storeId: string) {
  const [state, setState] = useState<CalloutState>({ row: null, summary: null, loading: true, busy: null, error: null });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const following = useRef<string | null>(null);
  const base = `/api/stores/${storeId}/fix`;

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    following.current = null;
  };

  const follow = useCallback(
    (calloutId: string) => {
      stop();
      following.current = calloutId;
      const tick = async () => {
        try {
          const r = await call<{ callout: CalloutRow; summary: PlanSummary | null }>(`${base}/${calloutId}`);
          if (following.current !== calloutId) return;
          setState((s) => ({ ...s, row: r.callout, summary: r.summary, busy: null, error: null }));
          if (r.callout.state === "planning") timer.current = setTimeout(tick, POLL_MS);
          else following.current = null;
        } catch (e) {
          if (following.current !== calloutId) return;
          // Keep trying: a dropped request shouldn't lose the plan.
          setState((s) => ({ ...s, error: (e as Error).message }));
          timer.current = setTimeout(tick, POLL_MS * 2);
        }
      };
      timer.current = setTimeout(tick, POLL_MS);
    },
    [base],
  );

  useEffect(() => {
    let alive = true;
    call<{ callouts: CalloutRow[]; summary: PlanSummary | null }>(base).then(
      (r) => {
        if (!alive) return;
        const newest = r.callouts[0] ?? null;
        setState((s) => ({ ...s, loading: false, row: newest, summary: r.summary }));
        if (newest?.state === "planning") follow(newest.id);
      },
      (e: Error) => alive && setState((s) => ({ ...s, loading: false, error: e.message })),
    );
    return () => {
      alive = false;
      stop();
    };
  }, [base, follow]);

  const report = useCallback(
    async (input: FixInput) => {
      stop();
      setState((s) => ({ ...s, busy: "report", error: null }));
      try {
        const r = await call<{ calloutId: string }>(base, post(input));
        const placeholder: CalloutRow = {
          id: r.calloutId,
          store_id: storeId,
          schedule_id: null,
          day: input.day,
          now_minute: input.now,
          people: input.people,
          declined_employee_ids: [],
          job_id: "",
          state: "planning",
          plan: null,
          error: null,
          applied_schedule_id: null,
          created_at: new Date().toISOString(),
          planned_at: null,
          applied_at: null,
        };
        setState((s) => ({ ...s, row: placeholder, summary: null, busy: null }));
        follow(r.calloutId);
      } catch (e) {
        setState((s) => ({ ...s, busy: null, error: (e as Error).message }));
      }
    },
    [base, follow, storeId],
  );

  const rerun = useCallback(
    async (declined: string[]) => {
      const row = state.row;
      if (!row) return;
      setState((s) => ({ ...s, busy: "rerun", error: null }));
      try {
        await call(`${base}/${row.id}/rerun`, post({ declined_employee_ids: declined }));
        setState((s) => ({
          ...s,
          busy: null,
          summary: null,
          row: s.row && { ...s.row, state: "planning", plan: null, declined_employee_ids: declined },
        }));
        follow(row.id);
      } catch (e) {
        setState((s) => ({ ...s, busy: null, error: (e as Error).message }));
      }
    },
    [base, follow, state.row],
  );

  /** Resolves true once the repaired week is saved. */
  const apply = useCallback(async (): Promise<boolean> => {
    const row = state.row;
    if (!row) return false;
    setState((s) => ({ ...s, busy: "apply", error: null }));
    try {
      await call(`${base}/${row.id}/apply`, post({}));
      const r = await call<{ callout: CalloutRow; summary: PlanSummary | null }>(`${base}/${row.id}`);
      setState((s) => ({ ...s, busy: null, row: r.callout, summary: r.summary }));
      return true;
    } catch (e) {
      setState((s) => ({ ...s, busy: null, error: (e as Error).message }));
      return false;
    }
  }, [base, state.row]);

  /** Start over with a new report (the old call-out stays on record). */
  const reset = useCallback(() => {
    stop();
    setState((s) => ({ ...s, row: null, summary: null, error: null }));
  }, []);

  return { ...state, report, rerun, apply, reset };
}
