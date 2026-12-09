"use client";

import { useEffect, useRef, useState } from "react";
import { backend } from "@/lib/backend";
import type { JobView } from "@/lib/job-state";
import type { Schedule, StoreConfigView, ValidationReport } from "@/lib/schedule-types";

// "Build the week" for one store: starts a build, polls it, then shows a short summary and a
// day-by-day list of shifts. Every number shown comes from the engine and the validator.

const POLL_MS = 2500;
type Done = { schedule: Schedule; validation: ValidationReport; saveError?: string };
type Phase =
  | { kind: "idle" }
  | { kind: "building"; jobId: string; startedAt: number }
  | { kind: "done"; result: Done; config: StoreConfigView | null; seconds: number }
  | { kind: "failed"; error: string };

async function readError(res: Response, fallback: string) {
  const body = await res.json().catch(() => null);
  return typeof body?.error === "string" ? body.error : fallback;
}

export function BuildWeek({ storeId }: { storeId: string }) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [now, setNow] = useState(0);
  const [note, setNote] = useState<string | null>(null); // a passing hiccup while polling
  const starting = useRef(false);

  async function start() {
    if (starting.current) return;
    starting.current = true;
    setNote(null);
    setPhase({ kind: "building", jobId: "", startedAt: Date.now() });
    setNow(Date.now());
    try {
      const res = await fetch(`/api/stores/${storeId}/build`, { method: "POST" });
      if (!res.ok) {
        setPhase({ kind: "failed", error: await readError(res, "We couldn't start building the week. Try again.") });
        return;
      }
      const { jobId } = (await res.json()) as { jobId: string };
      setPhase((p) => (p.kind === "building" ? { ...p, jobId } : p));
    } catch {
      setPhase({ kind: "failed", error: "We couldn't reach the server. Check your connection and try again." });
    } finally {
      starting.current = false;
    }
  }

  const jobId = phase.kind === "building" ? phase.jobId : "";
  const startedAt = phase.kind === "building" ? phase.startedAt : 0;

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
          else { setPhase({ kind: "failed", error }); next = false; }
        } else {
          setNote(null);
          const view = (await res.json()) as JobView & { saveError?: string };
          if (view.state === "failed") { setPhase({ kind: "failed", error: view.error }); next = false; }
          if (view.state === "done") {
            next = false;
            const { data } = await backend().from("stores").select("config").eq("id", storeId).maybeSingle();
            if (!live) return;
            setPhase({
              kind: "done",
              result: { schedule: view.schedule, validation: view.validation, saveError: view.saveError },
              config: (data?.config as StoreConfigView | undefined) ?? null,
              seconds: Math.round((Date.now() - startedAt) / 1000),
            });
          }
        }
      } catch {
        if (live) setNote("We lost touch with the server for a moment. Still checking.");
      }
      if (live && next) timer = setTimeout(poll, POLL_MS);
    }

    timer = setTimeout(poll, POLL_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [jobId, storeId, startedAt]);

  const building = phase.kind === "building";
  const elapsed = building ? Math.max(0, Math.round((now - phase.startedAt) / 1000)) : 0;

  return (
    <div className="mt-2 flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <button onClick={start} disabled={building}
          className="rounded bg-zinc-900 px-3 py-1.5 text-sm text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900">
          {building ? "Building…" : phase.kind === "done" ? "Build again" : "Build the week"}
        </button>
        {building && (
          <p className="text-sm text-zinc-500" aria-live="polite">
            Building for {clock(elapsed)}. The engine keeps going while it finds a better week, up to about ten minutes. You can leave this open and come back.
          </p>
        )}
      </div>
      {building && note && <p className="text-sm text-amber-700">{note}</p>}
      {phase.kind === "failed" && <p role="alert" className="text-sm text-red-600">{phase.error}</p>}
      {phase.kind === "done" && <WeekResult {...phase.result} config={phase.config} seconds={phase.seconds} />}
    </div>
  );
}

function WeekResult({ schedule, validation, saveError, config, seconds }:
  Done & { config: StoreConfigView | null; seconds: number }) {
  const names = new Map((config?.employees ?? []).map((e) => [e.id, e.name]));
  const roles = new Map((config?.roles ?? []).map((r) => [r.id, r.name]));
  const metrics = schedule.metrics ?? validation.recomputed_metrics;
  const weekStart = schedule.week_start || config?.store?.week_start || "";

  if (schedule.status === "infeasible" || schedule.status === "error") {
    return (
      <p role="alert" className="text-sm text-red-600">
        {schedule.infeasibility?.summary ?? "The engine couldn't find a schedule that follows every hard rule for this store."}
      </p>
    );
  }

  const days = [0, 1, 2, 3, 4, 5, 6].map((d) => ({
    day: d,
    shifts: schedule.shifts.filter((s) => s.day === d).sort((a, b) => a.start - b.start || a.end - b.end),
  }));

  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="text-zinc-500">Built in {clock(seconds)}.</p>
      {saveError && <p className="text-amber-700">{saveError}</p>}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
        <Stat label="Shifts" value={String(schedule.shifts.length)} />
        <Stat label="Total hours" value={metrics ? hours(metrics.total_hours) : "—"} />
        <Stat label="Wage cost" value={metrics ? money(metrics.total_wage_cost) : "—"} />
        <Stat label="Hard rule breaks" value={String(validation.hard_count)}
          tone={validation.hard_count > 0 ? "bad" : undefined} />
        <Stat label="Open gaps" value={String(schedule.gaps.length)}
          tone={schedule.gaps.length > 0 ? "warn" : undefined} />
      </dl>

      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b text-zinc-500">
            <th className="py-1 pr-2 font-medium">Day</th>
            <th className="py-1 pr-2 font-medium">Who</th>
            <th className="py-1 pr-2 font-medium">Hours</th>
            <th className="py-1 font-medium">Role</th>
          </tr>
        </thead>
        {days.map(({ day, shifts }) => (
          <tbody key={day} className="border-b">
            {shifts.length === 0 && (
              <tr><td className="py-1 pr-2 align-top font-medium">{dayLabel(weekStart, day)}</td>
                <td colSpan={3} className="py-1 text-zinc-500">No shifts</td></tr>
            )}
            {shifts.map((s, i) => (
              <tr key={s.id}>
                <td className="py-1 pr-2 align-top font-medium">{i === 0 ? dayLabel(weekStart, day) : ""}</td>
                <td className="py-1 pr-2 align-top">{names.get(s.employee_id) ?? s.employee_id}</td>
                <td className="whitespace-nowrap py-1 pr-2 align-top">{time(s.start)}–{time(s.end)}</td>
                <td className="py-1 align-top text-zinc-600 dark:text-zinc-400">
                  {[...new Set(s.segments.map((g) => roles.get(g.role_id) ?? g.role_id))].join(", ")}
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "bad" | "warn" }) {
  const color = tone === "bad" ? "text-red-600" : tone === "warn" ? "text-amber-700" : "";
  return (
    <div>
      <dt className="text-zinc-500">{label}</dt>
      <dd className={`text-base font-semibold ${color}`}>{value}</dd>
    </div>
  );
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const hours = (h: number) => `${h.toLocaleString("en-US", { maximumFractionDigits: 1 })} h`;
const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

// Minutes from midnight to "8:30am"; a time past midnight (late-night stores) wraps around.
function time(min: number) {
  const m = ((min % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
}

// "Mon Nov 9" for day d of the week that starts on weekStart (an ISO date).
function dayLabel(weekStart: string, d: number) {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(weekStart) ? new Date(`${weekStart}T00:00:00Z`) : null;
  if (!base) return `Day ${d + 1}`;
  base.setUTCDate(base.getUTCDate() + d);
  return base.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}
