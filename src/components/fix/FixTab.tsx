"use client";

import { useEffect, useState } from "react";
import type { Schedule, StoreConfig } from "@/lib/contracts";
import { useLawPack } from "@/components/receipt/use-law-pack";
import { dayDate, fmtTime } from "@/lib/workspace/format";
import { callInList, planParts, type CallInOffer } from "@/lib/workspace/repair";
import { PlanView } from "./PlanView";
import { ReportForm } from "./ReportForm";
import { useCallout } from "./use-callout";

type Props = {
  storeId: string;
  config: StoreConfig;
  schedule: Schedule | null;
  colors: Map<string, string>;
  /** A plan was applied: the repaired week is now the store's newest schedule. */
  onApplied: () => void;
};

const FULL_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/**
 * Call-out repair: the leader reports who called out, the engine plans the day (moves, longer
 * shifts, what stays open, a ranked call-in list), and the leader applies it. Applying saves the
 * changes that need no one's yes as the store's newest week. Call-ins wait for shift offers.
 */
export function FixTab({ storeId, config, schedule, colors, onApplied }: Props) {
  const c = useCallout(storeId);
  const row = c.row;
  const j = config.store.jurisdiction;
  const law = useLawPack(storeId, `${j?.state}|${j?.city ?? ""}`, Boolean(row?.plan && j));
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [markedFor, setMarkedFor] = useState<string | null>(null);

  // Marks belong to one plan; a new or re-run plan starts with none.
  const planKey = row ? `${row.id}|${row.job_id}|${row.state}` : null;
  if (planKey !== markedFor) {
    setMarkedFor(planKey);
    setMarked(new Set());
  }

  if (c.loading) return <p className="p-6 text-sm text-muted">Loading call-outs…</p>;

  if (!schedule && !row) {
    return (
      <Empty title="Build the week first">
        Call-outs are fixed against this week&apos;s schedule. Build it from the Schedule tab.
      </Empty>
    );
  }

  const names = new Map(config.employees.map((e) => [e.id, e.name]));
  const weekStart = schedule?.week_start ?? config.store.week_start;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {c.error && (
        <p className="m-4 rounded-md border border-gap/30 bg-gap-wash px-4 py-2 text-sm text-gap">{c.error}</p>
      )}

      {!row ? (
        schedule && <ReportForm config={config} schedule={schedule} colors={colors} busy={c.busy === "report"} onSubmit={(i) => void c.report(i)} />
      ) : (
        <>
          <section className="flex flex-wrap items-center gap-3 border-b border-rule px-4 py-3">
            <span className="text-sm">
              <span className="font-semibold">
                Called out {FULL_DAYS[row.day]} {dayDate(weekStart, row.day).date} at {fmtTime(row.now_minute)}:
              </span>{" "}
              {row.people
                .map(
                  (p) =>
                    `${names.get(p.employee_id) ?? p.employee_id}${p.reason ? ` (${p.reason.toLowerCase()})` : ""}${
                      p.from_minute < row.now_minute ? `, out from ${fmtTime(p.from_minute)}` : ""
                    }`,
                )
                .join("; ")}
            </span>
            <button
              type="button"
              onClick={c.reset}
              disabled={c.busy !== null || !schedule}
              className="ml-auto rounded-md border border-rule px-3 py-1 text-sm font-semibold hover:border-ink disabled:opacity-40"
            >
              {row.state === "applied" ? "Report new call-outs" : "Report different call-outs"}
            </button>
          </section>

          {row.state === "planning" && (
            <Planning key={`${row.id}|${row.declined_employee_ids.join()}`} rerun={row.declined_employee_ids.length > 0} />
          )}

          {row.state === "failed" && (
            <div className="m-4 rounded-md border border-gap/30 bg-gap-wash px-4 py-3 text-sm">
              <p className="text-gap">The engine couldn&apos;t plan this: {row.error}</p>
              <button
                type="button"
                onClick={() => void c.rerun(row.declined_employee_ids)}
                disabled={c.busy !== null}
                className="mt-2 rounded-md border border-rule bg-panel px-3 py-1 text-sm font-semibold hover:border-ink"
              >
                Try again
              </button>
            </div>
          )}

          {row.plan && (row.state === "planned" || row.state === "applied") && (
            <>
              <PlanView
                plan={row.plan}
                summary={c.summary}
                config={config}
                dayName={FULL_DAYS[row.day]}
                lawPack={law.pack}
                declined={new Set([...row.declined_employee_ids, ...marked])}
                applied={row.state === "applied"}
                onToggleDeclined={(id) =>
                  setMarked((m) => {
                    const next = new Set(m);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  })
                }
              />
              <Footer
                state={row.state}
                appliedAt={row.applied_at}
                busy={c.busy}
                changes={planParts(row.plan)}
                offers={callInList(row.plan.outreach_queue, config, [...row.declined_employee_ids, ...marked])}
                marked={marked.size}
                onRerun={() => void c.rerun([...new Set([...row.declined_employee_ids, ...marked])])}
                onApply={async () => {
                  if (await c.apply()) onApplied();
                }}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}

function Planning({ rerun }: { rerun: boolean }) {
  const [since] = useState(() => Date.now());
  const [now, setNow] = useState(since);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.round((now - since) / 1000));
  return (
    <div className="m-4 flex items-center gap-3 rounded-md border border-rule bg-paper px-4 py-3 text-sm">
      <span className="inline-block size-3 animate-pulse rounded-full bg-pine" aria-hidden />
      <span>
        {rerun ? "Planning again without the people who said no…" : "Finding coverage…"}{" "}
        <span className="text-muted tabular-nums">{s}s</span>
      </span>
      <span className="text-xs text-muted">The engine re-plans the day; this usually takes a few seconds.</span>
    </div>
  );
}

function Footer({
  state,
  appliedAt,
  busy,
  changes,
  offers,
  marked,
  onRerun,
  onApply,
}: {
  state: "planned" | "applied";
  appliedAt: string | null;
  busy: "report" | "rerun" | "apply" | null;
  changes: ReturnType<typeof planParts>;
  offers: CallInOffer[];
  marked: number;
  onRerun: () => void;
  onApply: () => void;
}) {
  const open = offers.filter((o) => !o.declined);
  const people = new Set(changes.calledOut.map((a) => a.employee_id)).size;
  return (
    <div className="sticky bottom-0 border-t border-rule bg-panel px-4 py-3">
      {state === "applied" ? (
        <p className="text-sm text-pine-dark">
          <span className="font-semibold">On the schedule.</span> The repaired week was checked and saved
          {appliedAt ? ` at ${new Date(appliedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}. The
          Schedule tab shows it now.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onApply}
            disabled={busy !== null || marked > 0}
            title={marked > 0 ? "Plan again first, without the people who said no" : undefined}
            className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-panel disabled:opacity-40"
          >
            {busy === "apply" ? "Checking and saving…" : "Apply the plan"}
          </button>
          {marked > 0 && (
            <button
              type="button"
              onClick={onRerun}
              disabled={busy !== null}
              className="rounded-md border border-ink px-4 py-2 text-sm font-semibold disabled:opacity-40"
            >
              {busy === "rerun" ? "Starting…" : `Plan again without ${marked === 1 ? "the person" : `the ${marked} people`} who said no`}
            </button>
          )}
          <span className="flex items-center gap-2">
            <button
              type="button"
              disabled
              aria-describedby="send-offers-note"
              className="cursor-not-allowed rounded-md border border-dashed border-rule px-4 py-2 text-sm font-semibold text-muted"
            >
              Send offers{open.length ? ` to ${open.length}` : ""}
            </button>
            <span id="send-offers-note" className="text-xs text-muted">
              Offers arrive with the team app
            </span>
          </span>
          <p className="basis-full text-xs text-muted">
            Applying takes {people === 1 ? "the call-out" : "the call-outs"} off the schedule and makes the changes above that need no
            one&apos;s yes. Call-ins wait until someone says yes. The independent checker reviews the week before it&apos;s saved.
          </p>
        </div>
      )}
    </div>
  );
}

function Empty({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="max-w-md">
        <h2 className="text-xl font-semibold">{title}</h2>
        <p className="mt-2 text-ink-2">{children}</p>
      </div>
    </div>
  );
}
