"use client";

import type { DraftConfig } from "@/lib/onboarding/types";
import { Card, Field, input } from "./ui";

type Props = { config: DraftConfig; onChange: (fn: (c: DraftConfig) => DraftConfig) => void };

export function BudgetStep({ config, onChange }: Props) {
  const b = config.budget;
  const set = (patch: Partial<DraftConfig["budget"]>) => onChange((c) => ({ ...c, budget: { ...c.budget, ...patch } }));
  const wanted = config.employees.reduce((n, e) => n + (e.min_hours_week ?? 0), 0);
  return (
    <Card title="Payroll budget" intro="The hours budget is a hard limit: the schedule never goes over it.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Weekly hours budget" hint="From corporate's payroll allocation." error={b.weekly_hours_cap > 0 ? null : "Needed before a first build."}>
          {(a) => (
            <div className="relative">
              <input
                {...a}
                type="number"
                min={0}
                step="0.5"
                inputMode="decimal"
                className={`${input} pr-14`}
                value={b.weekly_hours_cap || ""}
                onChange={(e) => set({ weekly_hours_cap: Math.max(0, Number(e.target.value) || 0) })}
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted">hours</span>
            </div>
          )}
        </Field>
        <Field label="Weekly dollar budget" hint="Optional. Leave blank for none.">
          {(a) => (
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted">$</span>
              <input
                {...a}
                type="number"
                min={0}
                step="1"
                inputMode="decimal"
                className={`${input} pl-6`}
                value={b.weekly_dollar_cap ?? ""}
                onChange={(e) => set({ weekly_dollar_cap: e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
          )}
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={Boolean(b.overtime_allowed)} onChange={(e) => set({ overtime_allowed: e.target.checked })} />
        Allow overtime
      </label>
      {wanted > 0 && b.weekly_hours_cap > 0 && wanted > b.weekly_hours_cap && (
        <p className="text-sm text-warn">
          Your team&apos;s minimum hours add up to {wanted} a week, more than the {b.weekly_hours_cap}-hour budget, so some people may get fewer
          hours than their minimum.
        </p>
      )}
    </Card>
  );
}
