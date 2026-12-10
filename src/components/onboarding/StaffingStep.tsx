"use client";

import { useState } from "react";
import type { Role } from "@/lib/contracts";
import { applyStaffing, isStaffingRow, openHours, type RoleStaffing } from "@/lib/onboarding/draft";
import { fromHHMM, toHHMM } from "@/lib/onboarding/time";
import type { DraftConfig, DraftMeta } from "@/lib/onboarding/types";
import { WEEKDAYS } from "@/lib/workspace/format";
import { Card, primary, secondary, smallInput } from "./ui";

type Props = {
  config: DraftConfig;
  meta: DraftMeta;
  onBoth: (fn: (c: DraftConfig, m: DraftMeta) => [DraftConfig, DraftMeta]) => void;
};

function dayList(days: number[]) {
  const s = [...new Set(days)].sort();
  if (s.length === 7) return "every day";
  return s.map((d) => WEEKDAYS[d]).join(", ");
}

/** How many people each role needs and when, for roles the forecast didn't cover (or to replace it). */
export function StaffingStep({ config, meta, onBoth }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const trained = (id: string) => config.employees.filter((e) => e.trained_role_ids.includes(id)).length;

  if (!config.roles.length) {
    return (
      <Card title="Staffing" intro="How many people each role needs, and when.">
        <p className="text-sm text-muted">Add roles first (import a file or use the Roles step).</p>
      </Card>
    );
  }

  return (
    <Card
      title="Staffing"
      intro="How many people each role needs, and when. A corporate forecast fills this in; set the rest here. Events add their extra people on top."
    >
      {config.departments.map((d) => {
        const roles = config.roles.filter((r) => r.department_id === d.id);
        if (!roles.length) return null;
        return (
          <div key={d.id}>
            <p className="mb-1 text-xs font-semibold tracking-wide text-muted uppercase">{d.name}</p>
            <div className="divide-y divide-rule-soft rounded-md border border-rule">
              {roles.map((r) => {
                const rows = config.demand.filter((x) => x.role_id === r.id && !x.event_id);
                const corporate = rows.filter((x) => x.source === "corporate");
                const mine = rows.filter((x) => isStaffingRow(x, r.id));
                const n = trained(r.id);
                const status = corporate.length
                  ? `From your forecast: ${corporate.length} blocks, ${dayList(corporate.map((x) => x.day))}.`
                  : mine.length
                    ? `${describe(meta.staffing[r.id])}`
                    : "No staffing set.";
                return (
                  <div key={r.id} className="px-3 py-2 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{r.name}</span>
                      <span className={rows.length ? "text-ink-2" : "text-warn"}>{status}</span>
                      <span className={`text-xs ${n ? "text-muted" : "text-gap"}`}>{n ? `${n} trained` : "Nobody trained yet"}</span>
                      <button type="button" className={`${secondary} ml-auto py-1`} onClick={() => setOpen(open === r.id ? null : r.id)}>
                        {open === r.id ? "Close" : rows.length ? "Change" : "Set staffing"}
                      </button>
                    </div>
                    {open === r.id && (
                      <StaffingForm
                        role={r}
                        config={config}
                        initial={meta.staffing[r.id]}
                        replacesForecast={corporate.length > 0}
                        onSave={(s) => {
                          onBoth((c, m) => {
                            const base = { ...c, demand: c.demand.filter((x) => !(x.role_id === r.id && x.source === "corporate")) };
                            return [applyStaffing(base, r.id, s), { ...m, staffing: { ...m.staffing, [r.id]: s } }];
                          });
                          setOpen(null);
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </Card>
  );
}

function describe(s: RoleStaffing | undefined): string {
  if (!s) return "Set by you.";
  const parts = [`${s.base} ${s.base === 1 ? "person" : "people"} while open, ${dayList(s.days)}`];
  if (s.peak) parts.push(`${s.peak.headcount} from ${toHHMM(s.peak.start)} to ${toHHMM(s.peak.end)}, ${dayList(s.peak.days)}`);
  return `${parts.join("; ")}.`;
}

function StaffingForm({
  role,
  config,
  initial,
  replacesForecast,
  onSave,
}: {
  role: Role;
  config: DraftConfig;
  initial?: RoleStaffing;
  replacesForecast: boolean;
  onSave: (s: RoleStaffing) => void;
}) {
  const hours = openHours(config);
  const openDays = [...hours.keys()].sort();
  const slot = config.store.slot_minutes ?? 30;
  const [base, setBase] = useState(initial?.base ?? 1);
  const [days, setDays] = useState<number[]>(initial?.days ?? openDays);
  const [peakOn, setPeakOn] = useState(Boolean(initial?.peak));
  const [peak, setPeak] = useState(initial?.peak ?? { headcount: base + 1, start: 660, end: 840, days: openDays });
  const peakBad = peakOn && (peak.end <= peak.start || peak.start % slot !== 0 || peak.end % slot !== 0);
  const toggle = (xs: number[], d: number) => (xs.includes(d) ? xs.filter((x) => x !== d) : [...xs, d]);

  return (
    <div className="mt-2 space-y-2 rounded-md bg-paper p-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="number"
          min={0}
          aria-label={`${role.name}: people while open`}
          className={`${smallInput} w-16`}
          value={base}
          onChange={(e) => setBase(Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
        />
        <span>{base === 1 ? "person" : "people"} whenever the store is open, on</span>
        {openDays.map((d) => (
          <label key={d} className="flex items-center gap-1">
            <input type="checkbox" checked={days.includes(d)} onChange={() => setDays(toggle(days, d))} />
            {WEEKDAYS[d]}
          </label>
        ))}
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={peakOn} onChange={(e) => setPeakOn(e.target.checked)} />
        A busier stretch needs a different number
      </label>
      {peakOn && (
        <div className="flex flex-wrap items-center gap-2 pl-6">
          <input
            type="number"
            min={0}
            aria-label="People during the busy stretch"
            className={`${smallInput} w-16`}
            value={peak.headcount}
            onChange={(e) => setPeak({ ...peak, headcount: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })}
          />
          <span>people from</span>
          <input type="time" step={slot * 60} aria-label="Busy from" className={smallInput} value={toHHMM(peak.start)} onChange={(e) => setPeak({ ...peak, start: fromHHMM(e.target.value) })} />
          <span>to</span>
          <input type="time" step={slot * 60} aria-label="Busy until" className={smallInput} value={toHHMM(peak.end)} onChange={(e) => setPeak({ ...peak, end: fromHHMM(e.target.value) })} />
          <span>on</span>
          {openDays.map((d) => (
            <label key={d} className="flex items-center gap-1">
              <input type="checkbox" checked={peak.days.includes(d)} onChange={() => setPeak({ ...peak, days: toggle(peak.days, d) })} />
              {WEEKDAYS[d]}
            </label>
          ))}
          {peakBad && <span className="w-full text-xs text-gap">Pick a start before the end, on the {slot}-minute blocks.</span>}
        </div>
      )}
      {replacesForecast && <p className="text-xs text-warn">Saving replaces the forecast&apos;s numbers for {role.name}.</p>}
      <button type="button" className={`${primary} py-1`} disabled={peakBad || !days.length} onClick={() => onSave({ base, days, peak: peakOn ? peak : null })}>
        Save staffing for {role.name}
      </button>
    </div>
  );
}
