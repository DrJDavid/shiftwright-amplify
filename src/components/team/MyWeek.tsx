"use client";

import { useState, type FormEvent } from "react";
import { DAYS, span } from "@/lib/agent/format";
import { dayDate, paidMinutes, type TeamShift, type TeamWeek } from "@/lib/team/week";
import { describeRequest, type RequestKind } from "@/lib/team/requests";

// The team member's phone view of one store: their posted week (each shift opens to its "why"
// and who else is on), and their requests to the leader.

export type MyRequest = {
  id: string;
  kind: RequestKind;
  details: unknown;
  note: string | null;
  state: "pending" | "approved" | "declined" | "withdrawn";
  decided_note: string | null;
  created_at: string;
};

export type MyTeam = {
  store_id: string;
  employee_id: string;
  week: TeamWeek | null;
  published_at: string | null;
  requests: MyRequest[];
};

const hours = (m: number) => {
  const h = m / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)}h`;
};

export function MyWeek({ team, onChanged }: { team: MyTeam; onChanged: () => void }) {
  const { week } = team;
  const me = week?.people.find((p) => p.id === team.employee_id);
  const mine = (week?.shifts ?? []).filter((s) => s.employee_id === team.employee_id).sort((a, b) => a.day - b.day || a.start - b.start);
  const total = mine.reduce((t, s) => t + paidMinutes(s), 0);

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs uppercase tracking-wide text-muted">{week?.store_name ?? "Your store"}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{me ? `Hi, ${me.name.split(" ")[0]}` : "Your week"}</h1>
        {week ? (
          <p className="mt-1 text-sm text-muted">
            Week of {dayDate(week.week_start, 0)} · {mine.length} shift{mine.length === 1 ? "" : "s"} · {hours(total)} paid
          </p>
        ) : (
          <p className="mt-1 text-sm text-muted">Your leader hasn&apos;t posted a week yet. It shows up here when they do.</p>
        )}
      </header>

      {week && (
        <section className="space-y-2">
          {DAYS.map((_, day) => {
            const shifts = mine.filter((s) => s.day === day);
            return (
              <div key={day} className="rounded-lg border border-rule bg-panel">
                <p className="border-b border-rule-soft px-3 py-1.5 text-xs font-semibold text-ink-2">{dayDate(week.week_start, day)}</p>
                {shifts.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-muted">Off</p>
                ) : (
                  shifts.map((s) => <ShiftRow key={s.id} shift={s} week={week} />)
                )}
              </div>
            );
          })}
        </section>
      )}

      <Requests team={team} onChanged={onChanged} />
    </div>
  );
}

function ShiftRow({ shift, week }: { shift: TeamShift; week: TeamWeek }) {
  const [open, setOpen] = useState(false);
  const role = (id: string) => week.roles.find((r) => r.id === id)?.name ?? id;
  const name = (id: string) => week.people.find((p) => p.id === id)?.name ?? "Someone";
  const roles = [...new Set(shift.segments.map((g) => g.role_id))].map(role);
  const alongside = week.shifts
    .filter((o) => o.day === shift.day && o.employee_id !== shift.employee_id && o.start < shift.end && shift.start < o.end)
    .map((o) => name(o.employee_id))
    .sort();

  return (
    <div className="px-3 py-2">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-baseline justify-between gap-3 text-left" aria-expanded={open}>
        <span>
          <span className="font-semibold">{span(shift.start, shift.end)}</span>
          <span className="ml-2 text-sm text-ink-2">{roles.join(", ")}</span>
        </span>
        <span className="text-xs text-muted">{open ? "Less" : "Why?"}</span>
      </button>
      {open && (
        <div className="mt-2 space-y-2 text-sm">
          {shift.segments.length > 1 && (
            <ul className="text-ink-2">
              {shift.segments.map((g, i) => (
                <li key={i}>
                  {span(g.start, g.end)} · {role(g.role_id)}
                </li>
              ))}
            </ul>
          )}
          {shift.breaks.length > 0 && (
            <p className="text-ink-2">
              Breaks: {shift.breaks.map((b) => `${span(b.start, b.end)} ${b.kind === "meal" ? "meal" : "rest"}${b.paid ? "" : " (unpaid)"}`).join("; ")}
            </p>
          )}
          {shift.why.length > 0 ? (
            <ul className="list-disc space-y-0.5 pl-4 text-ink-2">
              {shift.why.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">No reason was recorded for this shift.</p>
          )}
          {alongside.length > 0 && <p className="text-xs text-muted">Also on: {alongside.join(", ")}</p>}
        </div>
      )}
    </div>
  );
}

const STATE_WORDS: Record<MyRequest["state"], string> = {
  pending: "Waiting on your leader",
  approved: "Approved",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

function Requests({ team, onChanged }: { team: MyTeam; onChanged: () => void }) {
  const [kind, setKind] = useState<"availability" | "time_off">("time_off");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const toMin = (v: FormDataEntryValue | null) => {
      const [h, m] = String(v ?? "").split(":").map(Number);
      return Number.isFinite(h) ? h * 60 + (m || 0) : NaN;
    };
    let details: unknown;
    if (kind === "time_off") {
      const from = String(f.get("from") ?? "");
      details = { from, to: String(f.get("to") || from) };
    } else {
      const allDay = f.get("allDay") === "on";
      const end = toMin(f.get("end"));
      details = {
        weekdays: f.getAll("weekday").map(Number),
        start: allDay ? 0 : toMin(f.get("start")),
        end: allDay ? 1440 : end === 0 ? 1440 : end,
        kind: String(f.get("avkind")),
      };
    }
    setBusy(true);
    setError(null);
    const res = await fetch("/api/me/requests", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ store_id: team.store_id, kind, details, note: String(f.get("note") ?? "") }),
    });
    setBusy(false);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(body.error ?? "We couldn't send that request just now. Try again.");
      return;
    }
    (e.target as HTMLFormElement).reset();
    onChanged();
  }

  async function withdraw(id: string) {
    const res = await fetch("/api/me/requests", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
    if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? "We couldn't withdraw that just now.");
    onChanged();
  }

  const input = "rounded border border-rule bg-transparent px-2 py-1.5 text-sm";
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold">Ask your leader</h2>
      <div className="flex gap-2 text-sm">
        {(["time_off", "availability"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={`rounded-full border px-3 py-1 ${kind === k ? "border-pine bg-pine-wash text-pine-dark" : "border-rule text-ink-2"}`}
          >
            {k === "time_off" ? "Time off" : "When I can work"}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="space-y-3 rounded-lg border border-rule bg-panel p-3">
        {kind === "time_off" ? (
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-muted">
              First day off
              <input name="from" type="date" required className={`${input} mt-1 block w-full`} />
            </label>
            <label className="text-xs text-muted">
              Last day off
              <input name="to" type="date" className={`${input} mt-1 block w-full`} />
            </label>
          </div>
        ) : (
          <>
            <fieldset>
              <legend className="text-xs text-muted">Every week, on</legend>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {DAYS.map((d, i) => (
                  <label key={d} className="flex items-center gap-1 rounded border border-rule px-2 py-1 text-xs">
                    <input type="checkbox" name="weekday" value={i} /> {d.slice(0, 3)}
                  </label>
                ))}
              </div>
            </fieldset>
            <select name="avkind" className={`${input} w-full`} defaultValue="unavailable">
              <option value="unavailable">I can&apos;t work</option>
              <option value="preferred_off">I&apos;d rather not work</option>
            </select>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="allDay" defaultChecked /> All day
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-muted">
                From
                <input name="start" type="time" defaultValue="06:00" className={`${input} mt-1 block w-full`} />
              </label>
              <label className="text-xs text-muted">
                Until
                <input name="end" type="time" defaultValue="15:00" className={`${input} mt-1 block w-full`} />
              </label>
            </div>
          </>
        )}
        <input name="note" maxLength={500} placeholder="A note for your leader (optional)" className={`${input} w-full`} />
        {error && (
          <p role="alert" className="text-sm text-gap">
            {error}
          </p>
        )}
        <button disabled={busy} className="w-full rounded bg-pine px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? "Sending…" : "Send request"}
        </button>
      </form>

      {team.requests.length > 0 && (
        <ul className="space-y-2">
          {team.requests.map((r) => (
            <li key={r.id} className="rounded-lg border border-rule bg-panel px-3 py-2 text-sm">
              <p className="font-medium">{describeRequest(r.kind, r.details)}</p>
              {r.note && <p className="text-ink-2">“{r.note}”</p>}
              <p className={`text-xs ${r.state === "approved" ? "text-pine" : r.state === "declined" ? "text-gap" : "text-muted"}`}>
                {STATE_WORDS[r.state]}
                {r.decided_note ? ` · ${r.decided_note}` : ""}
              </p>
              {r.state === "pending" && (
                <button type="button" onClick={() => withdraw(r.id)} className="mt-1 text-xs underline">
                  Withdraw
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
