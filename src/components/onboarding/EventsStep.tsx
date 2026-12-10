"use client";

import type { DemandRequirement } from "@/lib/contracts";
import { openHours, uniqueId } from "@/lib/onboarding/draft";
import { fromHHMM, toHHMM } from "@/lib/onboarding/time";
import type { DraftConfig, EventKind, StoreEvent } from "@/lib/onboarding/types";
import { fmtRange, WEEKDAYS } from "@/lib/workspace/format";
import { Card, input, linkButton, smallInput } from "./ui";

type Props = { config: DraftConfig; onChange: (fn: (c: DraftConfig) => DraftConfig) => void };

const EVENT_LABEL: Record<EventKind, string> = {
  truck: "Truck",
  floor_set: "Floor set",
  promo: "Promo",
  online_surge: "Online surge",
  delivery: "Delivery",
  private_event: "Private event",
  catering: "Catering",
  other: "Something else",
};
/** Kinds that fit the business first; every kind stays available. */
function kindsFor(sector: string | null | undefined): EventKind[] {
  const food: EventKind[] = ["delivery", "private_event", "catering", "promo", "other"];
  const retail: EventKind[] = ["truck", "floor_set", "promo", "online_surge", "delivery", "other"];
  const first = sector === "food" || sector === "hospitality" ? food : retail;
  return [...first, ...(Object.keys(EVENT_LABEL) as EventKind[]).filter((k) => !first.includes(k))];
}

/** The extra people an event needs, kept as demand rows that point back at the event. */
const eventRows = (c: DraftConfig, id: string) => c.demand.filter((d) => d.event_id === id);

export function EventsStep({ config, onChange }: Props) {
  const kinds = kindsFor(config.store.sector);
  const hours = openHours(config);
  const pre = config.store.pre_open_minutes ?? 60;
  const post = config.store.post_close_minutes ?? 60;

  const setEvent = (id: string, patch: Partial<StoreEvent>) =>
    onChange((c) => {
      const ev = { ...c.events.find((e) => e.id === id)!, ...patch };
      // Keep the event's staffing on the event's day and times.
      const demand = c.demand.map((d) => (d.event_id === id ? { ...d, day: ev.day, start: ev.start, end: ev.end } : d));
      return { ...c, events: c.events.map((e) => (e.id === id ? ev : e)), demand };
    });
  const setCrew = (ev: StoreEvent, roleId: string, headcount: number) =>
    onChange((c) => {
      const others = c.demand.filter((d) => !(d.event_id === ev.id && d.role_id === roleId));
      const row: DemandRequirement[] =
        headcount > 0
          ? [{ id: `ev_${ev.id}_${roleId}`, role_id: roleId, day: ev.day, start: ev.start, end: ev.end, headcount, source: "event", event_id: ev.id, note: ev.label || EVENT_LABEL[ev.kind] }]
          : [];
      return { ...c, demand: [...others, ...row] };
    });

  return (
    <Card title="Trucks and events" intro="Trucks, floor sets and promos change how many people you need. Add the ones in your first week.">
      {config.events.length === 0 && <p className="text-sm text-muted">No events yet.</p>}
      {config.events.map((ev) => {
        const h = hours.get(ev.day);
        const early = h && ev.start < h.open - pre;
        const late = h && ev.end > h.close + post;
        const crew = eventRows(config, ev.id);
        return (
          <div key={ev.id} className="space-y-2 rounded-md border border-rule p-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <select aria-label="Kind of event" className={smallInput} value={ev.kind} onChange={(e) => setEvent(ev.id, { kind: e.target.value as EventKind })}>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {EVENT_LABEL[k]}
                  </option>
                ))}
              </select>
              <select aria-label="Day" className={smallInput} value={ev.day} onChange={(e) => setEvent(ev.id, { day: Number(e.target.value) })}>
                {WEEKDAYS.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </select>
              <input
                type="time"
                aria-label="Starts"
                step={(config.store.slot_minutes ?? 30) * 60}
                className={smallInput}
                value={toHHMM(ev.start)}
                onChange={(e) => {
                  const start = fromHHMM(e.target.value);
                  setEvent(ev.id, { start, end: Math.max(ev.end, start + (config.store.slot_minutes ?? 30)) });
                }}
              />
              <span className="text-muted">to</span>
              <input
                type="time"
                aria-label="Ends"
                step={(config.store.slot_minutes ?? 30) * 60}
                className={smallInput}
                value={toHHMM(ev.end)}
                onChange={(e) => setEvent(ev.id, { end: fromHHMM(e.target.value) })}
              />
              <button
                type="button"
                className="ml-auto text-muted hover:text-gap"
                aria-label="Remove event"
                onClick={() => onChange((c) => ({ ...c, events: c.events.filter((x) => x.id !== ev.id), demand: c.demand.filter((d) => d.event_id !== ev.id) }))}
              >
                ×
              </button>
            </div>
            {ev.end <= ev.start && <p className="text-xs text-gap">It ends before it starts.</p>}
            {(early || late) && h && (
              <p className="text-xs text-warn">
                Staff can only be in from {fmtRange(h.open - pre, h.close + post)} on {WEEKDAYS[ev.day]}. Change &quot;staff can start before open&quot; on
                Store basics to cover this.
              </p>
            )}
            {!h && <p className="text-xs text-warn">The store is closed on {WEEKDAYS[ev.day]}.</p>}
            <input
              className={input}
              aria-label="Name"
              placeholder={ev.kind === "truck" ? "Name, e.g. Tuesday truck" : "Name (optional)"}
              value={ev.label ?? ""}
              onChange={(e) => setEvent(ev.id, { label: e.target.value })}
            />
            {config.roles.length > 0 && (
              <div className="text-sm">
                <p className="mb-1 text-ink-2">Extra people it needs</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {config.roles.map((r) => (
                    <label key={r.id} className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        className={`${smallInput} w-14`}
                        aria-label={`${r.name} for this event`}
                        value={crew.find((d) => d.role_id === r.id)?.headcount ?? 0}
                        onChange={(e) => setCrew(ev, r.id, Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
                      />
                      {r.name}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
      <button
        type="button"
        className={linkButton}
        onClick={() =>
          onChange((c) => ({
            ...c,
            events: [...c.events, { id: uniqueId(c.events.map((e) => e.id), `ev_${c.events.length + 1}`), kind: kinds[0], day: 1, start: 360, end: 600, note: "", label: "" }],
          }))
        }
      >
        + Add an event
      </button>
    </Card>
  );
}
