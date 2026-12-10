"use client";

import { useState, type ReactNode } from "react";
import type { Schedule, StoreConfig, ValidationReport } from "@/lib/contracts";
import { clock, fmtHours, fmtMoney, fmtPct, fmtRange, WEEKDAYS } from "@/lib/workspace/format";
import { gapHours } from "@/lib/workspace/grid";
import { builtSeconds, stopReason } from "@/lib/workspace/words";

type Props = {
  schedule: Schedule;
  validation: ValidationReport | null;
  config: StoreConfig;
  build: { started_at: string; finished_at: string | null } | null;
};

/** Shifts, hours, wage cost against budget, hard rule breaks, coverage; then how the build went. */
export function ScheduleStats({ schedule, validation, config, build }: Props) {
  const [open, setOpen] = useState(false);
  const m = schedule.metrics ?? validation?.recomputed_metrics ?? null;
  const names = new Map(config.employees.map((e) => [e.id, e.name]));

  const hoursCap = m?.budget_hours_cap ?? config.budget?.weekly_hours_cap ?? 0;
  const hoursUsed = m?.budget_hours_used ?? m?.total_hours ?? 0;
  const dollarCap = config.budget?.weekly_dollar_cap ?? null;
  const hasDemand = config.demand.some((d) => d.headcount > 0);
  const short = gapHours(schedule.gaps ?? []);
  const seconds = builtSeconds(build, schedule.solver_stats);
  const why = stopReason(schedule.solver_stats);

  return (
    <div className="relative border-b border-rule">
      <dl className="flex flex-wrap gap-px bg-rule">
        <Stat label="Shifts">
          <Big>{schedule.shifts.length}</Big>
        </Stat>
        <Stat label="Hours">
          {m ? (
            <>
              <Big>
                {fmtHours(hoursUsed)}
                {hoursCap > 0 && <Small> of {fmtHours(hoursCap)}</Small>}
              </Big>
              {hoursCap > 0 && <Meter frac={hoursUsed / hoursCap} />}
            </>
          ) : (
            <Big>—</Big>
          )}
        </Stat>
        <Stat label="Wage cost">
          {m ? (
            <>
              <Big>
                {fmtMoney(m.total_wage_cost)}
                <Small>{dollarCap != null ? ` of ${fmtMoney(dollarCap)}` : " · no dollar cap"}</Small>
              </Big>
              {dollarCap != null && dollarCap > 0 && <Meter frac={m.total_wage_cost / dollarCap} />}
            </>
          ) : (
            <Big>—</Big>
          )}
        </Stat>
        <Stat label="Hard rule breaks">
          {validation ? (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              className={`text-left text-xl font-semibold tabular-nums underline-offset-4 hover:underline ${
                validation.hard_count > 0 ? "text-gap" : "text-pine"
              }`}
            >
              {validation.hard_count}
              <Small>{validation.hard_count === 0 ? " · passed the check" : " · see which"}</Small>
            </button>
          ) : (
            <Big>
              <span className="text-warn">Not checked</span>
            </Big>
          )}
        </Stat>
        <Stat label="Coverage">
          <Big>
            {m && hasDemand ? fmtPct(m.coverage_pct) : "—"}
            {short > 0 && <Small className="text-gap"> · {fmtHours(short)} short</Small>}
          </Big>
        </Stat>
      </dl>

      <p className="flex flex-wrap gap-x-3 bg-panel px-4 py-1.5 text-xs text-muted">
        <span className="font-medium text-ink-2">{seconds != null ? `Built in ${clock(seconds)}` : "Build time not recorded"}</span>
        {why ? <span>{why}</span> : <span>The engine didn&apos;t say why it stopped.</span>}
      </p>

      {open && validation && (
        <div className="absolute top-full right-2 left-2 z-30 mt-1 rounded-lg border border-rule bg-panel p-4 shadow-lg sm:left-auto sm:w-[28rem]">
          <div className="mb-2 flex items-baseline justify-between">
            <h3 className="font-semibold">Compliance check</h3>
            <button type="button" className="text-sm text-muted hover:text-ink" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
          <p className="text-sm text-ink-2">
            A separate checker re-reads every shift, independently of the engine.{" "}
            {validation.passed ? "This week passed." : "This week did not pass."}
          </p>
          {validation.violations.length === 0 ? (
            <p className="mt-2 text-sm text-muted">Nothing broken, firm rules or preferences.</p>
          ) : (
            <ul className="mt-2 max-h-72 space-y-1.5 overflow-auto text-sm">
              {[...validation.violations]
                .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "hard" ? -1 : 1))
                .map((v, i) => (
                  <li key={i} className="flex gap-2">
                    <span className={`shrink-0 font-semibold ${v.severity === "hard" ? "text-gap" : "text-warn"}`}>
                      {v.severity === "hard" ? "Hard" : "Preference"}
                    </span>
                    <span className="text-ink-2">
                      {v.message}
                      {v.employee_id && (
                        <span className="text-muted">
                          {" "}
                          ({names.get(v.employee_id) ?? v.employee_id}
                          {v.day != null ? `, ${WEEKDAYS[v.day]}` : ""}
                          {v.start != null && v.end != null ? ` ${fmtRange(v.start, v.end)}` : ""})
                        </span>
                      )}
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 basis-40 flex-col justify-center bg-panel px-4 py-2.5">
      <dt className="truncate text-xs text-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

const Big = ({ children }: { children: ReactNode }) => (
  <span className="block text-xl font-semibold tabular-nums">{children}</span>
);

const Small = ({ children, className = "text-muted" }: { children: ReactNode; className?: string }) => (
  <span className={`text-sm font-normal ${className}`}>{children}</span>
);

function Meter({ frac }: { frac: number }) {
  const over = frac > 1;
  return (
    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-rule-soft" aria-hidden>
      <div className={`h-full ${over ? "bg-gap" : "bg-ink"}`} style={{ width: `${Math.min(1, Math.max(0, frac)) * 100}%` }} />
    </div>
  );
}
