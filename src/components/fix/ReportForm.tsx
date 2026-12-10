"use client";

import { useMemo, useState } from "react";
import type { Schedule, StoreConfig } from "@/lib/contracts";
import { dayDate, fmtRange, fmtTime } from "@/lib/workspace/format";
import { REASONS, workingAt, type CalloutPerson, type FixInput } from "@/lib/workspace/repair";

type Props = {
  config: StoreConfig;
  schedule: Schedule;
  colors: Map<string, string>;
  busy: boolean;
  onSubmit: (input: FixInput) => void;
};

const FULL_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// The hackathon demo: three call-outs at 6:04a on truck-day Saturday (Store #0417's e034, e052, e053).
const DEMO = { day: 5, now: 364, ids: ["e034", "e052", "e053"] };

/** Today's weekday (0 = Monday) and minute in the store's time zone. */
function storeNow(timezone: string | undefined): { day: number; minute: number } {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "America/Chicago",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date());
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday"));
    return { day: Math.max(0, day), minute: Number(get("hour")) * 60 + Number(get("minute")) };
  } catch {
    const d = new Date();
    return { day: (d.getDay() + 6) % 7, minute: d.getHours() * 60 + d.getMinutes() };
  }
}

const toInput = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromInput = (v: string) => {
  const [h, m] = v.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

function initial(config: StoreConfig, schedule: Schedule) {
  const demoWorks = DEMO.ids.every((id) => workingAt(schedule.shifts, DEMO.day, DEMO.now).some((s) => s.employee_id === id));
  if (demoWorks) {
    return {
      day: DEMO.day,
      now: DEMO.now,
      people: DEMO.ids.map((id) => ({ employee_id: id, from_minute: DEMO.now, reason: "Sick" })),
      demo: true,
    };
  }
  const { day, minute } = storeNow(config.store.timezone);
  return { day, now: minute, people: [] as CalloutPerson[], demo: false };
}

/** Who called out, from when, and why. Only people still due to work that day can be picked. */
export function ReportForm({ config, schedule, colors, busy, onSubmit }: Props) {
  const [start] = useState(() => initial(config, schedule));
  const [day, setDay] = useState(start.day);
  const [now, setNow] = useState(start.now);
  const [people, setPeople] = useState<CalloutPerson[]>(start.people);
  const names = useMemo(() => new Map(config.employees.map((e) => [e.id, e.name])), [config.employees]);

  const working = useMemo(() => workingAt(schedule.shifts, day, now), [schedule.shifts, day, now]);
  const workingIds = new Set(working.map((s) => s.employee_id));
  const chosen = people.filter((p) => workingIds.has(p.employee_id));
  const picked = new Set(chosen.map((p) => p.employee_id));
  const { weekday, date } = dayDate(schedule.week_start, day);

  const toggle = (id: string) =>
    setPeople((ps) =>
      ps.some((p) => p.employee_id === id)
        ? ps.filter((p) => p.employee_id !== id)
        : [...ps, { employee_id: id, from_minute: now, reason: "Sick" }],
    );
  const edit = (id: string, patch: Partial<CalloutPerson>) =>
    setPeople((ps) => ps.map((p) => (p.employee_id === id ? { ...p, ...patch } : p)));

  return (
    <section className="space-y-3 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <h2 className="mr-2 text-lg font-semibold">Who called out?</h2>
        <label className="text-sm">
          <span className="block text-xs text-muted">Day</span>
          <select
            className="rounded-md border border-rule bg-panel px-2 py-1"
            value={day}
            onChange={(e) => setDay(Number(e.target.value))}
          >
            {FULL_DAYS.map((w, d) => (
              <option key={w} value={d}>
                {w} {dayDate(schedule.week_start, d).date}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-xs text-muted">Time now</span>
          <input
            type="time"
            className="rounded-md border border-rule bg-panel px-2 py-1"
            value={toInput(now)}
            onChange={(e) => setNow(fromInput(e.target.value))}
          />
        </label>
        <button
          type="button"
          disabled={chosen.length === 0 || busy}
          onClick={() =>
            onSubmit({
              day,
              now,
              people: chosen.map((p) => ({ ...p, from_minute: Math.min(p.from_minute, now) })),
            })
          }
          className="ml-auto rounded-md bg-ink px-4 py-2 text-sm font-semibold text-panel disabled:opacity-40"
        >
          {busy ? "Sending…" : chosen.length ? `Find coverage for ${chosen.length}` : "Find coverage"}
        </button>
      </div>

      <p className="text-xs text-muted">
        {working.length
          ? `${working.length} ${working.length === 1 ? "person works" : "people work"} ${weekday} ${date} after ${fmtTime(now)}. Tap everyone who called out.`
          : `Nobody works ${weekday} ${date} after ${fmtTime(now)}.`}
        {" "}Nothing before the time now changes. Planning ahead? Set the time to before the day starts.
        {start.demo && day === DEMO.day && " Filled in with the demo: three call-outs at 6:04a Saturday."}
      </p>

      <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
        {working.map((s) => {
          const on = picked.has(s.employee_id);
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(s.employee_id)}
              className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-left text-xs ${
                on ? "border-gap bg-gap-wash text-gap" : "border-rule hover:border-ink"
              }`}
            >
              <span className="inline-block h-3 w-1 rounded-sm" style={{ background: colors.get(s.segments[0]?.role_id ?? "") }} />
              <span className="font-semibold">{names.get(s.employee_id) ?? s.employee_id}</span>
              <span className={on ? "" : "text-muted"}>{fmtRange(s.start, s.end)}</span>
            </button>
          );
        })}
      </div>

      {chosen.length > 0 && (
        <table className="w-full max-w-2xl text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 pr-2 font-medium">Called out</th>
              <th className="py-1 pr-2 font-medium">Out from</th>
              <th className="py-1 font-medium">Reason</th>
            </tr>
          </thead>
          <tbody>
            {chosen.map((p) => (
              <tr key={p.employee_id} className="border-t border-rule-soft">
                <td className="py-1.5 pr-2 font-medium">{names.get(p.employee_id) ?? p.employee_id}</td>
                <td className="py-1.5 pr-2">
                  <input
                    type="time"
                    aria-label={`${names.get(p.employee_id)} is out from`}
                    className="rounded-md border border-rule bg-panel px-2 py-0.5"
                    value={toInput(Math.min(p.from_minute, now))}
                    max={toInput(now)}
                    onChange={(e) => edit(p.employee_id, { from_minute: fromInput(e.target.value) })}
                  />
                  {p.from_minute < now && <span className="ml-1.5 text-xs text-muted">left early</span>}
                </td>
                <td className="py-1.5">
                  <select
                    aria-label={`Why ${names.get(p.employee_id)} called out`}
                    className="rounded-md border border-rule bg-panel px-2 py-0.5"
                    value={p.reason}
                    onChange={(e) => edit(p.employee_id, { reason: e.target.value })}
                  >
                    {REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
