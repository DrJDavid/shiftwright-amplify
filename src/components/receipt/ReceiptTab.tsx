"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LawPack, ScheduleMetrics, Schedule, StoreConfig, ValidationReport } from "@/lib/contracts";
import { dayDate, fmtHours, fmtMoney, fmtPct, fmtTime, placeLabel } from "@/lib/workspace/format";
import { describeConstraint, strengthLabel, SOURCE_LABEL } from "@/lib/workspace/words";
import { checkRules, describeViolation, lawPlace, minorProtections, plural, tagLabel, type MinorProtection, type RuleCheck } from "@/lib/workspace/receipt";
import { planMoney, planParts, type CalloutRow } from "@/lib/workspace/repair";
import { useLawPack } from "./use-law-pack";

type Props = {
  storeId: string;
  storeName: string;
  config: StoreConfig;
  schedule: Schedule | null;
  validation: ValidationReport | null;
};

const COVERAGE: Record<LawPack["coverage"], string> = {
  full: "Federal, state and city law on file",
  state_only: "Federal and state law on file; no city file",
  federal_fallback: "Federal law only; no state file on file for this location",
};

/**
 * A printable record of what the shown week was checked against: the independent checker's
 * verdict and its recount, each labor-law rule for the location with its citation, minors, store
 * rules, premiums, and the call-out fixes applied to this week. Engine, checker, law pack and
 * config data only.
 */
export function ReceiptTab({ storeId, storeName, config, schedule, validation }: Props) {
  const j = config.store.jurisdiction;
  const law = useLawPack(storeId, `${j?.state}|${j?.city ?? ""}`, Boolean(schedule && j));
  const [repairs, setRepairs] = useState<CalloutRow[]>([]);

  useEffect(() => {
    if (!schedule) return;
    let alive = true;
    fetch(`/api/stores/${storeId}/fix`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { callouts?: CalloutRow[] } | null) => {
        if (!alive || !b?.callouts) return;
        setRepairs(b.callouts.filter((c) => c.state === "applied" && c.plan?.schedule_if_none_accept.week_start === schedule.week_start));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [storeId, schedule]);

  if (!schedule) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="max-w-md">
          <h2 className="text-xl font-semibold">No schedule to report on</h2>
          <p className="mt-2 text-ink-2">Build the week first. The receipt shows what it was checked against.</p>
        </div>
      </div>
    );
  }

  const receipt = (
    <Receipt
      storeName={storeName}
      config={config}
      schedule={schedule}
      validation={validation}
      law={law.pack}
      lawError={law.error}
      lawLoading={law.loading}
      repairs={repairs}
    />
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-paper">
      <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-rule bg-panel px-4 py-2">
        <span className="text-sm text-ink-2">A printable record of what this week&apos;s schedule was checked against.</span>
        <button
          type="button"
          onClick={() => window.print()}
          className="ml-auto rounded-md bg-ink px-3.5 py-1.5 text-sm font-semibold text-panel"
        >
          Print or save as PDF
        </button>
      </div>
      <div className="mx-auto my-4 max-w-[52rem] rounded-lg border border-rule bg-panel p-6 shadow-sm sm:p-8">{receipt}</div>
      {typeof document !== "undefined" &&
        createPortal(<div className="hidden bg-white p-6 text-black print:block">{receipt}</div>, document.body)}
    </div>
  );
}

function Receipt({
  storeName,
  config,
  schedule,
  validation,
  law,
  lawError,
  lawLoading,
  repairs,
}: {
  storeName: string;
  config: StoreConfig;
  schedule: Schedule;
  validation: ValidationReport | null;
  law: LawPack | null;
  lawError: string | null;
  lawLoading: boolean;
  repairs: CalloutRow[];
}) {
  const rules = useMemo(() => law?.rules ?? [], [law]);
  const checks = useMemo(() => checkRules(config, schedule, validation, rules), [config, schedule, validation, rules]);
  const minors = useMemo(() => minorProtections(config, schedule, rules), [config, schedule, rules]);
  const j = config.store.jurisdiction;
  const place = placeLabel(j?.city, j?.state);
  const week = `${dayDate(schedule.week_start, 0).date} to ${dayDate(schedule.week_start, 6).date}, ${schedule.week_start.slice(0, 4)}`;
  const stale = (schedule.config_version ?? 0) < (config.config_version ?? 0);
  const hard = (validation?.violations ?? []).filter((v) => v.severity === "hard");
  const soft = (validation?.violations ?? []).filter((v) => v.severity === "soft");
  const constraints = (config.constraints ?? []).filter((c) => c.status === "confirmed");
  const notMet = new Map<string, number>();
  for (const s of schedule.soft_violations ?? []) if (s.constraint_id) notMet.set(s.constraint_id, (notMet.get(s.constraint_id) ?? 0) + 1);
  const m = validation?.recomputed_metrics;
  const shown = checks.filter((c) => c.applies && !(c.quiet && c.violations.length === 0));
  const quiet = checks.filter((c) => !c.applies || (c.quiet && c.violations.length === 0));

  return (
    <article className="text-[13px] leading-snug text-ink print:text-[11px]">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-ink pb-3">
        <div>
          <div className="text-xs font-semibold tracking-widest text-muted uppercase">Compliance receipt</div>
          <h1 className="text-2xl font-bold">{storeName}</h1>
          <div className="text-ink-2">
            {place && `${place} · `}Week of {week}
          </div>
        </div>
        <div className="text-right text-xs text-muted">
          <div>Printed {new Date().toLocaleString()}</div>
          {schedule.produced_by && <div>Schedule by {schedule.produced_by}</div>}
        </div>
      </header>

      {stale && (
        <p className="mt-2 text-warn">The store&apos;s setup changed after this week was built. Build again for a current receipt.</p>
      )}

      <section className="mt-4 grid gap-4 break-inside-avoid sm:grid-cols-[14rem_1fr]">
        <div
          className={`rounded-md border-2 p-3 ${
            !validation ? "border-warn text-warn" : validation.passed ? "border-pine text-pine-dark" : "border-gap text-gap"
          }`}
        >
          <div className="text-xs font-semibold tracking-wide uppercase">Independent check</div>
          <div className="text-xl font-bold">{!validation ? "Not run" : validation.passed ? "Passed" : "Did not pass"}</div>
          {validation && (
            <div className="text-sm">
              {plural(validation.hard_count, "firm rule broken", "firm rules broken")} · {plural(soft.length, "preference not met", "preferences not met")}
            </div>
          )}
          <p className="mt-1 text-xs text-ink-2">A separate checker re-reads every shift against the labor rules and store rules.</p>
        </div>
        <MetricsTable claimed={schedule.metrics ?? null} recomputed={m ?? null} />
      </section>

      {hard.length > 0 && (
        <section className="mt-4 break-inside-avoid">
          <H>Firm rules broken</H>
          <ul className="list-disc pl-5 text-gap">
            {hard.map((v, i) => (
              <li key={i}>{describeViolation(v, config)}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-5">
        <H>
          Labor law{place && ` · ${place}`}
          {law && <span className="ml-2 font-normal normal-case text-muted">{COVERAGE[law.coverage]}</span>}
        </H>
        {lawLoading && <p className="text-muted">Loading the labor rules for this location…</p>}
        {lawError && <p className="text-warn">The labor rules didn&apos;t load, so none are listed. {lawError}</p>}
        {(law?.warnings ?? []).map((w, i) => (
          <p key={i} className="text-warn">
            {w}
          </p>
        ))}
        <div className="divide-y divide-rule-soft">
          {shown.map((c) => (
            <RuleBlock key={c.rule.id} c={c} config={config} />
          ))}
        </div>
        {quiet.length > 0 && (
          <div className="mt-2 break-inside-avoid">
            <div className="text-xs font-semibold text-muted">Also checked; nothing in this week triggers them</div>
            <ul className="mt-0.5 space-y-0.5 text-[11px] text-ink-2">
              {quiet.map((c) => (
                <li key={c.rule.id}>
                  <span className="font-medium">{c.rule.summary}</span>{" "}
                  <span className="text-muted">
                    ({c.applies ? c.quiet : c.notApplicable}){" "}
                    <a href={c.rule.citation.url} target="_blank" rel="noreferrer" className="underline">
                      {c.rule.citation.title}
                    </a>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {minors.length > 0 && (
        <section className="mt-5 break-inside-avoid">
          <H>Minors kept off roles the law bars them from</H>
          <ul className="space-y-1.5">
            {minors.map((mp) => (
              <li key={mp.employee.id}>
                <MinorLine m={mp} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-5 break-inside-avoid">
        <H>Store rules</H>
        {constraints.length === 0 ? (
          <p className="text-muted">No confirmed store rules.</p>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1 pr-2 font-medium">Rule</th>
                <th className="py-1 pr-2 font-medium">Strength</th>
                <th className="py-1 pr-2 font-medium">From</th>
                <th className="py-1 text-right font-medium">This week</th>
              </tr>
            </thead>
            <tbody>
              {constraints.map((c) => {
                const vs = (validation?.violations ?? []).filter((v) => v.constraint_id === c.id);
                const misses = notMet.get(c.id) ?? (c.strength === "soft" ? vs.length : 0);
                return (
                  <tr key={c.id} className="border-t border-rule-soft align-top">
                    <td className="py-1 pr-2">{describeConstraint(c, config)}</td>
                    <td className="py-1 pr-2 whitespace-nowrap">{strengthLabel(c)}</td>
                    <td className="py-1 pr-2">{SOURCE_LABEL[c.source] ?? c.source}</td>
                    <td className="py-1 text-right whitespace-nowrap tabular-nums">
                      {c.strength === "hard" ? (
                        vs.length ? (
                          <span className="text-gap">Broken {plural(vs.length, "time")}</span>
                        ) : (
                          "Held"
                        )
                      ) : misses ? (
                        `Not met ${plural(misses, "time")}`
                      ) : (
                        "Met"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="mt-5 break-inside-avoid">
        <H>Premium pay and overtime</H>
        {m ? (
          <p>
            Premium pay {fmtMoney(m.premium_pay_dollars ?? 0, true)} · overtime {fmtHours(m.overtime_hours)}, as the checker counts
            them (both inside the wage cost of {fmtMoney(m.total_wage_cost)}).
          </p>
        ) : (
          <p className="text-warn">This week has no check on record, so premiums aren&apos;t reported.</p>
        )}
      </section>

      {repairs.length > 0 && <Repairs repairs={repairs} config={config} />}

      <footer className="mt-6 border-t border-rule pt-2 text-[11px] text-muted">
        Every number here comes from the independent checker&apos;s recount, the scheduling engine, the store&apos;s setup, or a
        direct count of this week&apos;s shifts. Law text and links come from the labor rules on file; check the linked sources
        before relying on them. This is not legal advice.
      </footer>
    </article>
  );
}

function RuleBlock({ c, config }: { c: RuleCheck; config: StoreConfig }) {
  const r = c.rule;
  const broken = c.violations.some((v) => v.severity === "hard");
  return (
    <div className="grid gap-x-4 gap-y-1 py-2.5 break-inside-avoid sm:grid-cols-[1fr_15rem]">
      <div>
        <div className="flex items-baseline gap-2">
          <span className="rounded bg-rule-soft px-1 text-[10px] font-semibold uppercase">{lawPlace(r)}</span>
          <span className="font-semibold">{r.summary}</span>
        </div>
        <div className="mt-0.5 text-xs text-ink-2">
          <a href={r.citation.url} target="_blank" rel="noreferrer" className="underline">
            {r.citation.title}
          </a>{" "}
          <span className="hidden break-all text-muted print:inline">({r.citation.url})</span>
        </div>
        {r.citation.excerpt && <p className="mt-0.5 text-xs text-muted italic">&ldquo;{r.citation.excerpt}&rdquo;</p>}
        <div className="mt-0.5 text-[11px] text-muted">
          {r.id} · last verified {r.citation.last_verified} · confidence {r.confidence}
          {r.verified === false ? " · not yet verified by a person" : ""}
        </div>
      </div>
      <div className="text-xs">
        <div className={`font-semibold ${broken ? "text-gap" : c.unchecked ? "text-muted" : "text-pine-dark"}`}>
          {c.violations.length ? plural(c.violations.length, "finding") : c.unchecked ? "Not checked here" : "Nothing broken"}
        </div>
        <ul className="mt-0.5 space-y-0.5 text-ink-2">
          {c.facts.map((f, i) => (
            <li key={i}>{f}</li>
          ))}
          {c.violations.slice(0, 4).map((v, i) => (
            <li key={`v${i}`} className="text-gap">
              {describeViolation(v, config)}
            </li>
          ))}
          {c.violations.length > 4 && <li className="text-gap">…and {c.violations.length - 4} more</li>}
          {c.unchecked && <li className="text-muted">{c.unchecked}</li>}
        </ul>
      </div>
    </div>
  );
}

function MetricsTable({ claimed, recomputed }: { claimed: ScheduleMetrics | null; recomputed: ScheduleMetrics | null }) {
  const rows: [string, (x: ScheduleMetrics) => string][] = [
    [
      "Paid hours",
      (x) =>
        x.budget_hours_cap
          ? `${fmtHours(x.budget_hours_used ?? x.total_hours)} of ${fmtHours(x.budget_hours_cap)}`
          : fmtHours(x.total_hours),
    ],
    ["Wage cost", (x) => fmtMoney(x.total_wage_cost)],
    ["Overtime hours", (x) => fmtHours(x.overtime_hours)],
    ["Premium pay", (x) => fmtMoney(x.premium_pay_dollars ?? 0, true)],
    ["Coverage", (x) => fmtPct(x.coverage_pct)],
  ];
  return (
    <table className="w-full self-start">
      <thead>
        <tr className="text-left text-xs text-muted">
          <th className="py-0.5 font-medium" />
          <th className="py-0.5 text-right font-medium">Engine reported</th>
          <th className="py-0.5 text-right font-medium">Checker counted</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, f]) => {
          const a = claimed ? f(claimed) : "—";
          const b = recomputed ? f(recomputed) : "—";
          return (
            <tr key={label} className="border-t border-rule-soft">
              <td className="py-0.5 text-ink-2">{label}</td>
              <td className="py-0.5 text-right tabular-nums">{a}</td>
              <td className={`py-0.5 text-right tabular-nums ${recomputed && a !== b ? "font-semibold text-warn" : ""}`}>{b}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function MinorLine({ m }: { m: MinorProtection }) {
  const trained = [...new Map(m.barred.flatMap((b) => b.roles).map((x) => [x.role.id, x])).values()];
  const tagsFor = (roleId: string) => [
    ...new Set(m.barred.flatMap((b) => b.roles.filter((x) => x.role.id === roleId).flatMap((x) => x.tags))),
  ];
  const scheduled = m.scheduledRoles.map((r) => r.name);
  return (
    <span>
      <span className="font-semibold">
        {m.employee.name}, {m.employee.age}
      </span>{" "}
      — trained for {trained.map((x) => `${x.role.name} (${tagsFor(x.role.id).map(tagLabel).join(", ")})`).join("; ")} —{" "}
      {m.workedBarred.length ? (
        <span className="font-semibold text-gap">scheduled in {m.workedBarred.map((r) => r.name).join(", ")}</span>
      ) : scheduled.length ? (
        <span className="text-pine-dark">scheduled only as {scheduled.join(", ")}</span>
      ) : (
        <span className="text-muted">not scheduled this week</span>
      )}
      ; barred by{" "}
      {m.barred.map((b, i) => (
        <span key={b.rule.id}>
          {i > 0 ? ", " : ""}
          {b.rule.id} (
          <a href={b.rule.citation?.url} target="_blank" rel="noreferrer" className="underline">
            {b.rule.citation?.title ?? "source"}
          </a>
          )
        </span>
      ))}
      .
    </span>
  );
}

/** Call-out fixes applied to this week, from each saved plan (the engine's own amounts). */
function Repairs({ repairs, config }: { repairs: CalloutRow[]; config: StoreConfig }) {
  const names = new Map(config.employees.map((e) => [e.id, e.name]));
  return (
    <section className="mt-5 break-inside-avoid">
      <H>Call-out fixes applied</H>
      <table className="w-full">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="py-1 pr-2 font-medium">When</th>
            <th className="py-1 pr-2 font-medium">Called out</th>
            <th className="py-1 pr-2 font-medium">Changes</th>
            <th className="py-1 text-right font-medium">Added pay</th>
            <th className="py-1 text-right font-medium">Premium</th>
          </tr>
        </thead>
        <tbody>
          {repairs.map((r) => {
            const plan = r.plan!;
            const parts = planParts(plan);
            const money = planMoney(plan, null);
            return (
              <tr key={r.id} className="border-t border-rule-soft align-top">
                <td className="py-1 pr-2 whitespace-nowrap">
                  {dayDate(plan.schedule_if_none_accept.week_start, r.day).weekday} {fmtTime(r.now_minute)}
                </td>
                <td className="py-1 pr-2">{r.people.map((p) => names.get(p.employee_id) ?? p.employee_id).join(", ")}</td>
                <td className="py-1 pr-2">
                  {plural(parts.changes.filter((a) => a.lever === "extend").length, "longer shift")}, {plural(parts.moves.length, "role move")}
                </td>
                <td className="py-1 text-right tabular-nums">{fmtMoney(money.rightAway, true)}</td>
                <td className="py-1 text-right tabular-nums">{fmtMoney(money.premiumRightAway, true)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function H({ children }: { children: ReactNode }) {
  return <h2 className="mb-1.5 border-b border-rule pb-0.5 text-xs font-bold tracking-wide text-ink uppercase">{children}</h2>;
}
