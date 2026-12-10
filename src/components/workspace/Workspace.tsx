"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chat } from "@/components/chat/Chat";
import { FixTab } from "@/components/fix/FixTab";
import { ReceiptTab } from "@/components/receipt/ReceiptTab";
import { useWeekBuild, type Settled } from "@/components/build/use-week-build";
import { backend } from "@/lib/backend";
import type { Gap, Schedule, StoreConfig, ValidationReport } from "@/lib/contracts";
import { dayDate, placeLabel } from "@/lib/workspace/format";
import { roleColors } from "@/lib/workspace/grid";
import { CoverageTab } from "./CoverageTab";
import { GapSheet } from "./GapSheet";
import { ScheduleTab } from "./ScheduleTab";
import { TeamTab } from "./TeamTab";

// The workspace for one store: the week on the left (Schedule, Coverage, Call-outs, Receipt,
// Team & rules), the store
// assistant on the right (a collapsible panel on small screens). It loads from
// GET /api/stores/<id>/latest, which first settles any build that finished while no tab was open,
// and resumes showing progress for a build still running.

type Tab = "schedule" | "coverage" | "fix" | "receipt" | "team";
const TABS: { id: Tab; label: string }[] = [
  { id: "schedule", label: "Schedule" },
  { id: "coverage", label: "Coverage" },
  { id: "fix", label: "Call-outs" },
  { id: "receipt", label: "Receipt" },
  { id: "team", label: "Team & rules" },
];

type StoreRow = { id: string; name: string; config: unknown };
type Latest = {
  store: StoreRow;
  schedule: Schedule | null;
  validation: ValidationReport | null;
  saved_at: string | null;
  build: { started_at: string; finished_at: string | null } | null;
  running: { jobId: string; started_at: string } | null;
  engine: "connected" | "not_connected";
};
type LoadError = { status: number; message: string };

/** The config is a full StoreConfig (a store set up enough to show), not the empty default. */
function asConfig(raw: unknown): StoreConfig | null {
  const c = raw as Partial<StoreConfig> | null;
  if (!c?.store || !Array.isArray(c.employees) || !Array.isArray(c.roles)) return null;
  return {
    ...c,
    departments: c.departments ?? [],
    demand: c.demand ?? [],
    budget: c.budget ?? { weekly_hours_cap: 0 },
    store: { ...c.store, hours: c.store.hours ?? [] },
  } as StoreConfig;
}

export function Workspace({ storeId }: { storeId: string }) {
  const [data, setData] = useState<Latest | null>(null);
  const [loadError, setLoadError] = useState<LoadError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("schedule");
  const [coverageDay, setCoverageDay] = useState(0);
  const [openGap, setOpenGap] = useState<Gap | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  // Jobs this tab already saw finish: a reload that still lists one as running (its save is being
  // retried) mustn't start following it again.
  const settledJobs = useRef(new Set<string>());
  const followRef = useRef<(jobId: string, startedAt: number) => void>(() => {});

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/stores/${storeId}/latest`, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setLoadError({
          status: res.status,
          message: typeof body?.error === "string" ? body.error : "We couldn't load this store. Try again.",
        });
        return;
      }
      const latest = body as Latest;
      setLoadError(null);
      setData(latest);
      if (latest.running && !settledJobs.current.has(latest.running.jobId)) {
        followRef.current(latest.running.jobId, Date.parse(latest.running.started_at));
      }
    } catch {
      setLoadError({ status: 0, message: "We couldn't reach the server. Check your connection and try again." });
    }
  }, [storeId]);

  const onSettled = useCallback(
    (s: Settled) => {
      settledJobs.current.add(s.jobId);
      setNotice(s.saveError ?? null);
      if (s.state === "done") {
        setOpenGap(null);
        setTab((t) => (t === "team" ? "schedule" : t));
      }
      void load();
    },
    [load],
  );

  const weekBuild = useWeekBuild(storeId, onSettled);
  useEffect(() => {
    followRef.current = weekBuild.follow;
  }, [weekBuild.follow]);

  useEffect(() => {
    // Deferred so no state is set synchronously inside the effect.
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // The assistant changed the store's setup: reload the store (RLS lets the browser read it).
  const onConfigChanged = useCallback(async () => {
    const { data: row, error } = await backend().from("stores").select("id, name, config").eq("id", storeId).maybeSingle();
    if (error || !row) {
      if (error) console.error(error);
      setNotice("We couldn't reload the store's setup. Reload the page to see the latest.");
      return;
    }
    setData((d) => (d ? { ...d, store: row as StoreRow } : d));
  }, [storeId]);

  // The assistant started a build: show its progress.
  const onBuildStarted = useCallback(
    (jobId: string) => {
      weekBuild.follow(jobId, Date.now());
      setTab("schedule");
    },
    [weekBuild],
  );

  const config = useMemo(() => asConfig(data?.store.config), [data?.store.config]);
  const colors = useMemo(() => roleColors(config?.roles ?? []), [config?.roles]);

  if (loadError && !data) return <LoadFailed error={loadError} onRetry={() => void load()} />;
  if (!data) {
    return <div className="flex min-h-dvh items-center justify-center text-muted">Loading store…</div>;
  }

  const schedule = data.schedule;
  const weekStart = schedule?.week_start ?? config?.store.week_start;
  const juris = config?.store.jurisdiction;

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink lg:h-dvh print:hidden">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-rule bg-panel px-4 py-2.5">
        <Link href="/" className="text-sm text-muted hover:text-ink">
          ← Stores
        </Link>
        <h1 className="font-semibold">{data.store.name}</h1>
        {juris && <span className="text-sm text-muted">{placeLabel(juris.city, juris.state)}</span>}
        {weekStart && (
          <span className="text-sm text-muted">
            Week of {dayDate(weekStart, 0).date} to {dayDate(weekStart, 6).date}
          </span>
        )}
        <button
          type="button"
          onClick={() => setChatOpen((o) => !o)}
          aria-expanded={chatOpen}
          aria-controls="store-assistant"
          className="ml-auto rounded-full border border-rule px-3 py-1 text-sm font-semibold hover:border-ink lg:hidden"
        >
          {chatOpen ? "Hide assistant" : "Ask Shiftwright"}
        </button>
      </header>

      {data.engine === "not_connected" && (
        <p className="border-b border-warn/30 bg-warn-wash px-4 py-1.5 text-sm text-warn">
          The schedule engine isn&apos;t connected to this app yet, so builds can&apos;t run or be checked.
        </p>
      )}
      {notice && (
        <p className="flex items-center gap-3 border-b border-warn/30 bg-warn-wash px-4 py-1.5 text-sm text-warn">
          {notice}
          <button type="button" onClick={() => setNotice(null)} className="ml-auto text-xs underline">
            Dismiss
          </button>
        </p>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_24rem]">
        {/* Mounted at every size (hidden, not removed, when collapsed) so the conversation survives. */}
        <aside
          id="store-assistant"
          aria-label="Assistant panel"
          className={`${chatOpen ? "flex" : "hidden"} h-[70dvh] flex-col border-b border-rule bg-panel lg:order-2 lg:flex lg:h-auto lg:min-h-0 lg:border-b-0 lg:border-l`}
        >
          <div className="border-b border-rule px-4 py-2 text-sm font-semibold">Ask Shiftwright</div>
          <div className="min-h-0 flex-1">
            <Chat storeId={storeId} onConfigChanged={() => void onConfigChanged()} onBuildStarted={onBuildStarted} />
          </div>
        </aside>

        <main className="flex min-h-[60dvh] min-w-0 flex-1 flex-col bg-panel lg:order-1 lg:min-h-0">
          <nav className="flex gap-1 overflow-x-auto border-b border-rule px-3" role="tablist" aria-label="Views">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`-mb-px border-b-2 px-3 py-2.5 text-sm font-semibold whitespace-nowrap ${
                  tab === t.id ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>

          {!config ? (
            <NotSetUp />
          ) : tab === "schedule" ? (
            <ScheduleTab
              config={config}
              schedule={schedule}
              validation={data.validation}
              build={data.build}
              weekBuild={weekBuild}
              colors={colors}
              onGapClick={setOpenGap}
              onDayClick={(d) => {
                setCoverageDay(d);
                setTab("coverage");
              }}
            />
          ) : tab === "coverage" ? (
            <CoverageTab
              config={config}
              schedule={schedule}
              colors={colors}
              day={coverageDay}
              onDayChange={setCoverageDay}
              onGapClick={setOpenGap}
            />
          ) : tab === "fix" ? (
            <FixTab storeId={storeId} config={config} schedule={schedule} colors={colors} onApplied={() => void load()} />
          ) : tab === "receipt" ? (
            <ReceiptTab
              storeId={storeId}
              storeName={data.store.name}
              config={config}
              schedule={schedule}
              validation={data.validation}
            />
          ) : (
            <TeamTab config={config} colors={colors} />
          )}
        </main>
      </div>

      {openGap && config && weekStart && (
        <GapSheet gap={openGap} weekStart={weekStart} config={config} onClose={() => setOpenGap(null)} />
      )}
    </div>
  );
}

function NotSetUp() {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="max-w-md">
        <h2 className="text-xl font-semibold">This store isn&apos;t set up yet</h2>
        <p className="mt-2 text-ink-2">
          It has no hours, roles or team yet, so there&apos;s nothing to build. Tell the assistant about the store to set
          it up, or add the demo store from your store list to see how it works.
        </p>
      </div>
    </div>
  );
}

function LoadFailed({ error, onRetry }: { error: LoadError; onRetry: () => void }) {
  const signedOut = error.status === 401;
  const missing = error.status === 404;
  return (
    <div className="flex min-h-dvh items-center justify-center p-8">
      <div className="max-w-md">
        <h1 className="text-xl font-semibold">
          {signedOut ? "Sign in to see this store" : missing ? "Store not found" : "We couldn't load this store"}
        </h1>
        <p className="mt-2 text-ink-2">
          {missing ? "It may have been removed, or it belongs to a different account." : error.message}
        </p>
        <div className="mt-4 flex gap-3">
          <Link href="/" className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-panel">
            {signedOut ? "Sign in" : "Your stores"}
          </Link>
          {!signedOut && !missing && (
            <button type="button" onClick={onRetry} className="rounded-md border border-rule px-4 py-2 text-sm font-semibold">
              Try again
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
