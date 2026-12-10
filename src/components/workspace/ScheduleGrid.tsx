"use client";

import { Fragment, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import type { Employee, Gap, Schedule, Shift, StoreConfig } from "@/lib/contracts";
import { dayDate, fmtHours, fmtRange } from "@/lib/workspace/format";
import { gapHours, gridAxis, paidHours, place, rosterGroups, shiftsByCell } from "@/lib/workspace/grid";
import { humanizer } from "@/lib/workspace/repair";
import { describeConstraint } from "@/lib/workspace/words";

type Props = {
  schedule: Schedule;
  config: StoreConfig;
  colors: Map<string, string>;
  onGapClick: (g: Gap) => void;
  onDayClick: (day: number) => void;
};

type Hover = { x: number; y: number; content: ReactNode } | null;
const DAYS = [0, 1, 2, 3, 4, 5, 6];

/**
 * The week: one row per person, one column per day. Each shift is a bar on a time axis shared by
 * every cell, split into its role segments (colored by role) with breaks cut out. The footer row
 * shows the engine's gaps; click one to see why it's open.
 */
export function ScheduleGrid({ schedule, config, colors, onGapClick, onDayClick }: Props) {
  const [groupBy, setGroupBy] = useState<"department" | "hours">("department");
  const [hover, setHover] = useState<Hover>(null);
  const [pinned, setPinned] = useState<{ x: number; y: number; e: Employee; s: Shift } | null>(null);
  const roleName = useMemo(() => new Map(config.roles.map((r) => [r.id, r.name])), [config.roles]);
  // The engine's "why" lines name people, roles and rules by id; show their names instead.
  const h = useMemo(
    () =>
      humanizer(
        config,
        new Map((config.constraints ?? []).map((c) => [c.id, `rule: ${describeConstraint(c, config).replace(/\.$/, "")}`])),
      ),
    [config],
  );
  const shifts = schedule.shifts;
  const gaps = schedule.gaps ?? [];

  const axis = useMemo(() => gridAxis(config.store, shifts), [config.store, shifts]);
  const groups = useMemo(
    () => rosterGroups(config.employees, config.departments, shifts, groupBy),
    [config.employees, config.departments, shifts, groupBy],
  );
  const byCell = useMemo(() => shiftsByCell(shifts), [shifts]);
  const gapsByDay = DAYS.map((d) => gaps.filter((g) => g.day === d));
  const rows = groups.flatMap((g) => g.rows);

  useEffect(() => {
    if (!pinned) return;
    const close = (ev: KeyboardEvent) => ev.key === "Escape" && setPinned(null);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [pinned]);

  const show = (ev: MouseEvent, content: ReactNode) => setHover({ x: ev.clientX, y: ev.clientY, content });
  const bar = (start: number, end: number) => {
    const p = place(axis, start, end);
    return { left: `${p.left}%`, width: `${p.width}%` };
  };
  // Inside one shift's bar: a share of the shift's own span.
  const inShift = (s: Shift, a: number, b: number) => {
    const span = Math.max(1, s.end - s.start);
    return { left: `${((a - s.start) / span) * 100}%`, width: `${((b - a) / span) * 100}%` };
  };

  const shiftDetail = (e: Employee, s: Shift, full = false) => (
    <div className="space-y-1">
      <div className="font-semibold">{e.name}</div>
      {(s.why ?? []).length > 0 &&
        (full ? (
          <ul className="space-y-0.5 rounded bg-pine-wash px-2 py-1.5 text-pine-dark">
            {(s.why ?? []).map((w, i) => (
              <li key={i} className={i === 0 ? "font-semibold" : ""}>
                {h(w)}
              </li>
            ))}
          </ul>
        ) : (
          <div className="font-medium text-pine-dark">
            {h(s.why![0])}
            {s.why!.length > 1 && <span className="font-normal text-muted"> · click for {s.why!.length - 1} more</span>}
          </div>
        ))}
      <div className="text-ink-2">
        {dayDate(schedule.week_start, s.day).weekday} {fmtRange(s.start, s.end)}, {fmtHours(paidHours(s))} paid
      </div>
      <ul>
        {s.segments.map((g, i) => (
          <li key={i} className="flex items-center gap-2">
            <span className="inline-block size-2.5 rounded-sm" style={{ background: colors.get(g.role_id) }} />
            {roleName.get(g.role_id) ?? g.role_id}, {fmtRange(g.start, g.end)}
          </li>
        ))}
        {(s.breaks ?? []).map((b, i) => (
          <li key={`b${i}`} className="text-muted">
            {b.kind === "meal" ? "Meal" : "Rest"} break {fmtRange(b.start, b.end)} ({b.paid ? "paid" : "unpaid"})
          </li>
        ))}
      </ul>
    </div>
  );

  const gapDetail = (g: Gap) => (
    <div className="space-y-1">
      <div className="font-semibold text-gap">
        {roleName.get(g.role_id) ?? g.role_id} uncovered, {fmtRange(g.start, g.end)}
      </div>
      <div className="text-ink-2">
        {g.missing_headcount} {g.missing_headcount === 1 ? "person" : "people"} short
      </div>
      <div className="text-xs text-muted">Click to see why.</div>
    </div>
  );

  return (
    <div className="relative min-h-0 flex-1 overflow-auto" onMouseLeave={() => setHover(null)}>
      <table className="w-full min-w-[56rem] table-fixed border-separate border-spacing-0 text-sm">
        <colgroup>
          <col className="w-40" />
          {DAYS.map((d) => (
            <col key={d} />
          ))}
        </colgroup>
        <thead className="sticky top-0 z-10 bg-panel">
          <tr>
            <th className="border-b border-rule px-3 py-2 text-left align-bottom font-normal text-muted">
              <div>
                {rows.filter((r) => r.hours > 0).length} of {rows.length} scheduled
              </div>
              <label className="mt-0.5 flex items-center gap-1 text-xs">
                Group by
                <select
                  className="rounded border border-rule bg-panel px-0.5 text-xs text-ink"
                  value={groupBy}
                  onChange={(e) => setGroupBy(e.target.value as "department" | "hours")}
                >
                  <option value="department">Department</option>
                  <option value="hours">Hours</option>
                </select>
              </label>
            </th>
            {DAYS.map((d) => {
              const { weekday, date } = dayDate(schedule.week_start, d);
              const dayGaps = gapsByDay[d];
              const closed = !config.store.hours.some((h) => h.day === d);
              return (
                <th key={d} className="border-b border-l border-rule px-2 py-2 text-left align-bottom font-normal">
                  <div className="truncate">
                    <span className="font-semibold text-ink">{weekday}</span> <span className="text-muted">{date}</span>
                  </div>
                  {dayGaps.length ? (
                    <button
                      type="button"
                      onClick={() => onDayClick(d)}
                      className="block max-w-full truncate text-xs font-medium text-gap hover:underline"
                      title="See this day's coverage by role"
                    >
                      {fmtHours(gapHours(dayGaps))} short
                    </button>
                  ) : (
                    <div className="truncate text-xs text-muted">{closed ? "Closed" : "Covered"}</div>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <Fragment key={g.id}>
              {g.name && (
                <tr>
                  <th
                    colSpan={8}
                    className="border-b border-rule bg-paper px-3 py-1 text-left text-xs font-semibold tracking-wide text-ink-2 uppercase"
                  >
                    {g.name}
                    <span className="ml-2 font-normal normal-case text-muted">
                      {g.rows.filter((r) => r.hours > 0).length} of {g.rows.length} scheduled ·{" "}
                      {fmtHours(g.rows.reduce((h, r) => h + r.hours, 0))}
                    </span>
                  </th>
                </tr>
              )}
              {g.rows.map(({ employee: e, hours }) => (
                <tr key={e.id} className="group">
                  <th
                    scope="row"
                    className="border-b border-rule-soft bg-panel px-3 py-1.5 text-left font-normal group-hover:bg-paper"
                  >
                    <div className="truncate font-medium text-ink">{e.name}</div>
                    <div className="text-xs text-muted tabular-nums">
                      {hours > 0 ? fmtHours(hours) : "Off all week"}
                      {e.max_hours_week ? ` of ${fmtHours(e.max_hours_week)}` : ""}
                    </div>
                  </th>
                  {DAYS.map((d) => {
                    const cell = byCell.get(`${e.id}|${d}`) ?? [];
                    return (
                      <td
                        key={d}
                        className="border-b border-l border-rule-soft px-1.5 py-1.5 align-middle group-hover:bg-paper"
                      >
                        {cell.length > 0 && (
                          <>
                            <div className="relative h-3">
                              {cell.map((s) => (
                                <button
                                  type="button"
                                  key={s.id}
                                  aria-label={`${e.name}, ${fmtRange(s.start, s.end)}: details`}
                                  className="absolute top-0 h-full cursor-pointer"
                                  style={bar(s.start, s.end)}
                                  onMouseMove={(ev) => !pinned && show(ev, shiftDetail(e, s))}
                                  onMouseLeave={() => setHover(null)}
                                  onClick={(ev) => {
                                    setHover(null);
                                    setPinned({ x: ev.clientX, y: ev.clientY, e, s });
                                  }}
                                >
                                  {s.segments.map((seg, i) => (
                                    <span
                                      key={i}
                                      className="absolute top-0 h-full first:rounded-l-sm last:rounded-r-sm"
                                      style={{ ...inShift(s, seg.start, seg.end), background: colors.get(seg.role_id) }}
                                    />
                                  ))}
                                  {(s.breaks ?? []).map((b, i) => (
                                    <span
                                      key={`b${i}`}
                                      className="absolute -top-px h-[calc(100%+2px)] bg-panel group-hover:bg-paper"
                                      style={{ ...inShift(s, b.start, b.end), minWidth: 2 }}
                                    />
                                  ))}
                                </button>
                              ))}
                            </div>
                            <div className="mt-0.5 truncate text-xs text-ink-2 tabular-nums">
                              {cell.map((s) => fmtRange(s.start, s.end)).join(", ")}
                            </div>
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
        <tfoot className="sticky bottom-0 z-10 bg-panel">
          <tr>
            <th className="border-t-2 border-gap/60 px-3 py-2 text-left font-semibold text-gap">Uncovered</th>
            {DAYS.map((d) => (
              <td key={d} className="border-t-2 border-l border-t-gap/60 border-l-rule-soft px-1.5 py-2">
                <div className="relative h-3 rounded-sm bg-rule-soft">
                  {gapsByDay[d].map((g, i) => (
                    <button
                      type="button"
                      key={i}
                      aria-label={`${roleName.get(g.role_id) ?? g.role_id} uncovered ${fmtRange(g.start, g.end)}: why?`}
                      className="absolute top-0 h-full cursor-pointer bg-gap hover:outline-2 hover:outline-ink"
                      style={{ ...bar(g.start, g.end), opacity: Math.min(1, 0.45 + 0.25 * g.missing_headcount) }}
                      onMouseMove={(ev) => show(ev, gapDetail(g))}
                      onMouseLeave={() => setHover(null)}
                      onClick={() => {
                        setHover(null);
                        onGapClick(g);
                      }}
                    />
                  ))}
                </div>
              </td>
            ))}
          </tr>
        </tfoot>
      </table>

      {pinned && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setPinned(null)} aria-hidden />
          <div
            role="dialog"
            aria-label={`${pinned.e.name}'s shift`}
            className="fixed z-50 w-80 max-w-[calc(100vw-1rem)] rounded-md border border-rule bg-panel px-3 py-2.5 text-sm shadow-xl"
            style={{
              left: Math.max(8, Math.min(pinned.x + 10, window.innerWidth - 336)),
              top: Math.max(8, Math.min(pinned.y + 10, window.innerHeight - 280)),
            }}
          >
            {shiftDetail(pinned.e, pinned.s, true)}
            {(pinned.s.why ?? []).length === 0 && (
              <p className="mt-1 text-xs text-muted">The engine recorded no reasons for this shift.</p>
            )}
            <button type="button" onClick={() => setPinned(null)} className="mt-2 text-xs text-muted hover:text-ink">
              Close
            </button>
          </div>
        </>
      )}

      {hover && !pinned && (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-50 max-w-xs rounded-md border border-rule bg-panel px-3 py-2 text-sm shadow-lg"
          style={{ left: Math.min(hover.x + 14, window.innerWidth - 330), top: Math.min(hover.y + 14, window.innerHeight - 170) }}
        >
          {hover.content}
        </div>
      )}
    </div>
  );
}
