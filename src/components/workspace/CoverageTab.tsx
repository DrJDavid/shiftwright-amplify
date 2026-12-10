"use client";

import { useMemo, useState } from "react";
import type { Gap, Schedule, StoreConfig } from "@/lib/contracts";
import { cellTone, dayCoverage, type CoverageCell } from "@/lib/workspace/coverage";
import { dayDate, fmtHours, fmtRange, fmtTime } from "@/lib/workspace/format";
import { gapHours } from "@/lib/workspace/grid";

type Props = {
  config: StoreConfig;
  schedule: Schedule | null;
  colors: Map<string, string>;
  day: number;
  onDayChange: (d: number) => void;
  onGapClick: (g: Gap) => void;
};

const TONE: Record<ReturnType<typeof cellTone>, string> = {
  gap: "bg-gap text-white",
  covered: "bg-pine/75 text-white",
  extra: "bg-pine/25 text-ink-2",
  empty: "bg-rule-soft text-muted",
};

/**
 * One day, role by time slot: the store's demand against how many people the schedule has in each
 * role. Red cells are the engine's own gaps (schedule.gaps); click one to see why it's open.
 */
export function CoverageTab({ config, schedule, colors, day, onDayChange, onGapClick }: Props) {
  const [hover, setHover] = useState<{ x: number; y: number; role: string; cell: CoverageCell } | null>(null);
  const weekStart = schedule?.week_start ?? config.store.week_start;
  const view = useMemo(
    () =>
      dayCoverage(
        { store: config.store, roles: config.roles, demand: config.demand, shifts: schedule?.shifts ?? [], gaps: schedule?.gaps ?? [] },
        day,
      ),
    [config, schedule, day],
  );
  const roleName = (id: string) => config.roles.find((r) => r.id === id)?.name ?? id;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" onMouseLeave={() => setHover(null)}>
      <div className="flex flex-wrap items-center gap-1 border-b border-rule px-3 py-2" role="group" aria-label="Day">
        {[0, 1, 2, 3, 4, 5, 6].map((d) => {
          const { weekday, date } = dayDate(weekStart, d);
          const short = gapHours((schedule?.gaps ?? []).filter((g) => g.day === d));
          const on = day === d;
          return (
            <button
              key={d}
              type="button"
              onClick={() => onDayChange(d)}
              aria-pressed={on}
              className={`rounded-md border px-2.5 py-1 text-left text-sm ${
                on ? "border-ink bg-ink text-panel" : "border-rule hover:border-ink"
              }`}
            >
              <span className="font-semibold">{weekday}</span>{" "}
              <span className={on ? "opacity-70" : "text-muted"}>{date}</span>
              {schedule && (
                <span className={`block text-xs ${short > 0 ? (on ? "text-gap-wash" : "text-gap") : on ? "opacity-70" : "text-muted"}`}>
                  {short > 0 ? `${fmtHours(short)} short` : "Covered"}
                </span>
              )}
            </button>
          );
        })}
        <span className="ml-auto flex flex-wrap items-center gap-3 text-xs text-ink-2">
          <Legend cls={TONE.covered} label="Demand met" />
          <Legend cls={TONE.gap} label="Gap" />
          <Legend cls={TONE.extra} label="Staffed, no demand" />
          <Legend cls={TONE.empty} label="No demand" />
        </span>
      </div>

      {!schedule && (
        <p className="px-4 py-3 text-sm text-muted">Build the week to see coverage. Showing what the store needs only.</p>
      )}
      {!view || view.rows.length === 0 ? (
        <p className="p-6 text-muted">Nothing needed or scheduled on this day.</p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto px-3 py-3">
          {view.gaps.length > 0 && (
            <p className="mb-2 text-sm text-ink-2">
              {view.gaps.length} uncovered {view.gaps.length === 1 ? "stretch" : "stretches"}, {fmtHours(gapHours(view.gaps))}{" "}
              short. Click a red cell to see why.
            </p>
          )}
          <table
            className="w-full table-fixed border-separate border-spacing-px text-xs"
            style={{ minWidth: `${9 + view.times.length * 1.6}rem` }}
          >
            <colgroup>
              <col className="w-36" />
            </colgroup>
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-panel" />
                {view.times.map((t) => (
                  <th key={t} className="px-0 text-left font-normal text-muted">
                    {t % 120 === 0 ? <span className="block w-0 overflow-visible whitespace-nowrap">{fmtTime(t)}</span> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.rows.map((row) => (
                <tr key={row.roleId}>
                  <th
                    scope="row"
                    className="sticky left-0 z-10 truncate bg-panel pr-2 text-left font-medium whitespace-nowrap text-ink"
                  >
                    <span className="mr-1.5 inline-block size-2.5 rounded-sm align-middle" style={{ background: colors.get(row.roleId) }} />
                    {roleName(row.roleId)}
                  </th>
                  {row.cells.map((c) => {
                    const tone = cellTone(c);
                    const label = `${roleName(row.roleId)} ${fmtRange(c.start, c.start + view.slot)}: need ${c.required}, scheduled ${c.staffed}`;
                    const body = (
                      <span className="block text-center text-[10px] leading-7 tabular-nums">
                        {c.required > 0 || c.staffed > 0 ? `${c.staffed}/${c.required}` : ""}
                      </span>
                    );
                    return (
                      <td key={c.start} className="p-0">
                        {tone === "gap" ? (
                          <button
                            type="button"
                            aria-label={`${label}. Gap: why?`}
                            onClick={() => onGapClick(c.gaps[0])}
                            onMouseMove={(ev) => setHover({ x: ev.clientX, y: ev.clientY, role: row.roleId, cell: c })}
                            className={`block h-7 w-full cursor-pointer overflow-hidden hover:outline-2 hover:outline-ink ${TONE[tone]}`}
                          >
                            {body}
                          </button>
                        ) : (
                          <div
                            aria-label={label}
                            onMouseMove={(ev) => setHover({ x: ev.clientX, y: ev.clientY, role: row.roleId, cell: c })}
                            className={`block h-7 w-full overflow-hidden ${TONE[tone]}`}
                          >
                            {body}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted">
            Each cell is scheduled / needed for one {view.slot}-minute block, read at its middle.
          </p>
        </div>
      )}

      {hover && (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-50 max-w-xs rounded-md border border-rule bg-panel px-3 py-2 text-sm shadow-lg"
          style={{ left: Math.min(hover.x + 14, window.innerWidth - 300), top: Math.min(hover.y + 14, window.innerHeight - 140) }}
        >
          <div className="font-semibold">
            {roleName(hover.role)}, {fmtRange(hover.cell.start, hover.cell.start + (view?.slot ?? 30))}
          </div>
          <div className="text-ink-2">
            Need {hover.cell.required}, scheduled {hover.cell.staffed}
          </div>
          {hover.cell.gaps.map((g, i) => (
            <div key={i} className="text-gap">
              Gap {fmtRange(g.start, g.end)}: {g.missing_headcount} short
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Legend({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`inline-block size-3 rounded-sm ${cls}`} />
      {label}
    </span>
  );
}
