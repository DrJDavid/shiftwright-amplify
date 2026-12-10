"use client";

import { useState } from "react";
import type { DayHours } from "@/lib/contracts";
import { SECTOR_LABEL, US_STATES, type Sector } from "@/lib/onboarding/draft";
import { isMonday } from "@/lib/onboarding/parse";
import { closeAfter, fromHHMM, toHHMM } from "@/lib/onboarding/time";
import type { DraftConfig } from "@/lib/onboarding/types";
import { WEEKDAYS } from "@/lib/workspace/format";
import { Card, Field, input, smallInput } from "./ui";

type Props = { config: DraftConfig; onChange: (fn: (c: DraftConfig) => DraftConfig) => void };

const ZONES = [
  ["America/New_York", "Eastern"],
  ["America/Chicago", "Central"],
  ["America/Denver", "Mountain"],
  ["America/Phoenix", "Arizona"],
  ["America/Los_Angeles", "Pacific"],
  ["America/Anchorage", "Alaska"],
  ["Pacific/Honolulu", "Hawaii"],
];

/** What's wrong with the basics, by field. Empty when they're complete. */
export function basicsErrors(c: DraftConfig): Record<string, string> {
  const s = c.store;
  const e: Record<string, string> = {};
  if (!s.name.trim()) e.name = "Give the store a name.";
  else if (s.name.trim().length > 120) e.name = "Keep the name under 120 characters.";
  if (!s.jurisdiction.state) e.state = "Pick the state.";
  if (!isMonday(s.week_start)) e.week = "Pick a Monday. Weeks run Monday to Sunday.";
  const slot = s.slot_minutes ?? 30;
  if (!s.hours.length) e.hours = "Open at least one day.";
  else if (s.hours.some((h) => h.open % slot || h.close % slot))
    e.hours = `Open and close times need to fall on the ${slot}-minute blocks (for example 9:00 or 9:${slot === 15 ? "15" : "30"}).`;
  return e;
}

export function BasicsStep({ config, onChange }: Props) {
  const s = config.store;
  const errors = basicsErrors(config);
  const slot = s.slot_minutes ?? 30;
  const setStore = (patch: Partial<DraftConfig["store"]>) => onChange((c) => ({ ...c, store: { ...c.store, ...patch } }));
  const byDay = new Map(s.hours.map((h) => [h.day, h]));
  const setDay = (day: number, h: DayHours | null) =>
    setStore({
      hours: [...s.hours.filter((x) => x.day !== day), ...(h ? [h] : [])].sort((a, b) => a.day - b.day),
    });
  const first = s.hours[0] ?? { open: 540, close: 1260 };
  const [allOpen, setAllOpen] = useState(first.open);
  const [allClose, setAllClose] = useState(first.close);

  return (
    <Card title="Store basics" intro="Where the store is decides which labor laws apply. You can change any of this later.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Store name" error={s.name ? errors.name : null}>
          {(a) => (
            <input {...a} className={input} maxLength={120} placeholder="Store #0417 Austin" value={s.name} onChange={(e) => setStore({ name: e.target.value })} />
          )}
        </Field>
        <Field label="What kind of business?" hint="Only used to decide which labor laws apply.">
          {(a) => (
            <select {...a} className={input} value={s.sector ?? ""} onChange={(e) => setStore({ sector: (e.target.value || null) as Sector | null })}>
              <option value="">Not sure yet</option>
              {(Object.keys(SECTOR_LABEL) as Sector[]).map((k) => (
                <option key={k} value={k}>
                  {SECTOR_LABEL[k]}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-[1fr_7rem_1fr]">
        <Field label="City" hint="Some cities have their own scheduling laws.">
          {(a) => (
            <input
              {...a}
              className={input}
              placeholder="Austin"
              autoComplete="address-level2"
              value={s.jurisdiction.city ?? ""}
              onChange={(e) => setStore({ jurisdiction: { ...s.jurisdiction, city: e.target.value ? e.target.value.toLowerCase() : null } })}
            />
          )}
        </Field>
        <Field label="State" error={errors.state && s.name ? errors.state : null}>
          {(a) => (
            <select {...a} className={input} value={s.jurisdiction.state} onChange={(e) => setStore({ jurisdiction: { ...s.jurisdiction, state: e.target.value } })}>
              <option value="">Pick</option>
              {US_STATES.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Time zone">
          {(a) => (
            <select {...a} className={input} value={s.timezone ?? "America/Chicago"} onChange={(e) => setStore({ timezone: e.target.value })}>
              {ZONES.map(([z, label]) => (
                <option key={z} value={z}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="First week to schedule" hint="A Monday." error={errors.week}>
          {(a) => <input {...a} type="date" className={input} value={s.week_start} onChange={(e) => setStore({ week_start: e.target.value })} />}
        </Field>
        <Field label="Time blocks" hint="Shifts start and end on these.">
          {(a) => (
            <select
              {...a}
              className={input}
              value={slot}
              onChange={(e) => setStore({ slot_minutes: Number(e.target.value) as 15 | 30 | 60 })}
            >
              <option value={15}>15 minutes</option>
              <option value={30}>30 minutes</option>
              <option value={60}>60 minutes</option>
            </select>
          )}
        </Field>
        <Field label="School in session that week?" hint="Sets which hour limits apply to minors.">
          {(a) => (
            <select
              {...a}
              className={input}
              value={s.school_week === true ? "yes" : s.school_week === false ? "no" : ""}
              onChange={(e) => setStore({ school_week: e.target.value === "" ? null : e.target.value === "yes" })}
            >
              <option value="">Not sure (strictest)</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          )}
        </Field>
      </div>

      <div>
        <p className="mb-1 text-sm font-medium">Open hours</p>
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-md bg-paper px-3 py-2 text-sm">
          <span className="text-ink-2">Same hours every open day:</span>
          <input
            type="time"
            step={slot * 60}
            aria-label="Every day opens"
            className={smallInput}
            value={toHHMM(allOpen)}
            onChange={(e) => setAllOpen(fromHHMM(e.target.value))}
          />
          <span className="text-muted">to</span>
          <input type="time" step={slot * 60} aria-label="Every day closes" className={smallInput} value={toHHMM(allClose)} onChange={(e) => setAllClose(fromHHMM(e.target.value))} />
          <button
            type="button"
            className="rounded border border-rule px-2 py-0.5 text-xs font-semibold hover:border-ink"
            onClick={() => {
              const cl = closeAfter(allOpen, allClose % 1440);
              setStore({ hours: s.hours.map((h) => ({ ...h, open: allOpen, close: cl })) });
            }}
          >
            Apply
          </button>
        </div>
        <div className="divide-y divide-rule-soft rounded-md border border-rule">
          {WEEKDAYS.map((name, day) => {
            const h = byDay.get(day);
            return (
              <div key={name} className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-sm">
                <label className="flex w-20 items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={Boolean(h)}
                    onChange={(e) => setDay(day, e.target.checked ? { day, open: allOpen, close: closeAfter(allOpen, allClose % 1440) } : null)}
                  />
                  {name}
                </label>
                {h ? (
                  <>
                    <input
                      type="time"
                      step={slot * 60}
                      aria-label={`${name} opens`}
                      className={smallInput}
                      value={toHHMM(h.open)}
                      onChange={(e) => {
                        const open = fromHHMM(e.target.value);
                        setDay(day, { day, open, close: closeAfter(open, h.close % 1440) });
                      }}
                    />
                    <span className="text-muted">to</span>
                    <input
                      type="time"
                      step={slot * 60}
                      aria-label={`${name} closes`}
                      className={smallInput}
                      value={toHHMM(h.close)}
                      onChange={(e) => setDay(day, { day, open: h.open, close: closeAfter(h.open, fromHHMM(e.target.value)) })}
                    />
                    {h.close > 1440 && <span className="text-xs text-muted">(next day)</span>}
                  </>
                ) : (
                  <span className="text-muted">Closed</span>
                )}
              </div>
            );
          })}
        </div>
        {errors.hours && <p className="mt-1 text-xs text-gap">{errors.hours}</p>}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Staff can start before open" hint="Minutes, for setup and trucks.">
          {(a) => (
            <input
              {...a}
              type="number"
              min={0}
              step={slot}
              className={input}
              value={s.pre_open_minutes ?? 60}
              onChange={(e) => setStore({ pre_open_minutes: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })}
            />
          )}
        </Field>
        <Field label="And stay after close" hint="Minutes, for closing work.">
          {(a) => (
            <input
              {...a}
              type="number"
              min={0}
              step={slot}
              className={input}
              value={s.post_close_minutes ?? 60}
              onChange={(e) => setStore({ post_close_minutes: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })}
            />
          )}
        </Field>
        <Field label="People in the whole company" hint="Optional. Some city scheduling laws depend on it; blank means they're applied.">
          {(a) => (
            <input
              {...a}
              type="number"
              min={1}
              className={input}
              value={s.employer_employee_count ?? ""}
              onChange={(e) => setStore({ employer_employee_count: e.target.value === "" ? null : Math.max(1, Math.trunc(Number(e.target.value) || 1)) })}
            />
          )}
        </Field>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={(s.max_shifts_per_day ?? 1) > 1} onChange={(e) => setStore({ max_shifts_per_day: e.target.checked ? 2 : 1 })} />
        Split shifts allowed (someone can work lunch and dinner on the same day)
      </label>
      <Field label="In a few words (optional)">
        {(a) => (
          <input
            {...a}
            className={input}
            maxLength={200}
            placeholder="e.g. big-box store with a grocery side"
            value={s.business_description ?? ""}
            onChange={(e) => setStore({ business_description: e.target.value })}
          />
        )}
      </Field>
    </Card>
  );
}
