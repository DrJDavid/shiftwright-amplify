"use client";

import { useState } from "react";
import type { AvailabilityEntry, AvailabilityKind } from "@/lib/contracts";
import { fromHHMM, toHHMM } from "@/lib/onboarding/time";
import type { DraftConfig } from "@/lib/onboarding/types";
import { fmtRange, WEEKDAYS } from "@/lib/workspace/format";
import { Card, input, linkButton, smallInput } from "./ui";

type Props = { config: DraftConfig; onChange: (fn: (c: DraftConfig) => DraftConfig) => void; importer: React.ReactNode };

const KIND: Record<AvailabilityKind, string> = { unavailable: "Can't work", preferred_off: "Prefers off", preferred_on: "Prefers to work" };

function when(a: AvailabilityEntry) {
  const day = a.on_date ? a.on_date : a.weekday != null ? WEEKDAYS[a.weekday] : "";
  return a.start <= 0 && a.end >= 1440 ? `${day}, all day` : `${day}, ${fmtRange(a.start, a.end)}`;
}

export function AvailabilityStep({ config, onChange, importer }: Props) {
  const [who, setWho] = useState("");
  const person = config.employees.find((e) => e.id === who);
  const limited = config.employees.filter((e) => (e.availability ?? []).length > 0);
  const setEntries = (entries: AvailabilityEntry[]) =>
    onChange((c) => ({ ...c, employees: c.employees.map((e) => (e.id === who ? { ...e, availability: entries } : e)) }));
  const entries = person?.availability ?? [];
  const set = (i: number, patch: Partial<AvailabilityEntry>) => setEntries(entries.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const slot = config.store.slot_minutes ?? 30;

  return (
    <div className="space-y-6">
      <Card title="Availability" intro="When people can't work. The schedule never puts anyone in a time they can't work.">
        {importer}
        {!config.employees.length ? (
          <p className="text-sm text-muted">Add your team first.</p>
        ) : (
          <>
            <p className="text-sm text-ink-2">
              {limited.length ? `${limited.length} of ${config.employees.length} people have limits.` : "Nobody has limits yet: everyone can work any time."}
            </p>
            <select aria-label="Person" className={input} value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Pick a person to see or change their availability</option>
              {[...config.employees]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                    {(e.availability ?? []).length ? ` (${(e.availability ?? []).length} limits)` : ""}
                  </option>
                ))}
            </select>
            {person && (
              <div className="space-y-2">
                {entries.length === 0 && <p className="text-sm text-muted">{person.name} can work any time.</p>}
                {entries.map((a, i) => {
                  const allDay = a.start <= 0 && a.end >= 1440;
                  return (
                    <div key={i} className="flex flex-wrap items-center gap-2 rounded-md border border-rule p-2 text-sm">
                      <span className="font-medium">{KIND[a.kind]}</span>
                      {a.on_date ? (
                        <span>{a.on_date}</span>
                      ) : (
                        <select aria-label="Day" className={smallInput} value={a.weekday ?? 0} onChange={(e) => set(i, { weekday: Number(e.target.value) })}>
                          {WEEKDAYS.map((d, j) => (
                            <option key={d} value={j}>
                              {d}
                            </option>
                          ))}
                        </select>
                      )}
                      <label className="flex items-center gap-1">
                        <input type="checkbox" checked={allDay} onChange={(e) => set(i, e.target.checked ? { start: 0, end: 1440 } : { start: 540, end: 1020 })} />
                        All day
                      </label>
                      {!allDay && (
                        <>
                          <input type="time" step={slot * 60} aria-label="From" className={smallInput} value={toHHMM(a.start)} onChange={(e) => set(i, { start: fromHHMM(e.target.value) })} />
                          <span className="text-muted">to</span>
                          <input
                            type="time"
                            step={slot * 60}
                            aria-label="To"
                            className={smallInput}
                            value={toHHMM(Math.min(a.end, 1439))}
                            onChange={(e) => set(i, { end: fromHHMM(e.target.value) || 1440 })}
                          />
                        </>
                      )}
                      {a.end <= a.start && <span className="text-xs text-gap">Ends before it starts</span>}
                      <span className="text-xs text-muted">{when(a)}</span>
                      <button type="button" aria-label="Remove" className="ml-auto text-muted hover:text-gap" onClick={() => setEntries(entries.filter((_, j) => j !== i))}>
                        ×
                      </button>
                    </div>
                  );
                })}
                <button
                  type="button"
                  className={linkButton}
                  onClick={() => setEntries([...entries, { weekday: 0, start: 0, end: 1440, kind: "unavailable", source: "leader", note: "" }])}
                >
                  + Add a time {person.name} can&apos;t work
                </button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
