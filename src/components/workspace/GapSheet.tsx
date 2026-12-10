"use client";

import { useEffect, useMemo } from "react";
import type { Gap, GapReason, StoreConfig } from "@/lib/contracts";
import { dayDate, fmtRange } from "@/lib/workspace/format";
import { describeConstraint, gapReasonLabel } from "@/lib/workspace/words";

type Props = { gap: Gap; weekStart: string; config: StoreConfig; onClose: () => void };

/**
 * Why a gap is open: the engine's GapReason for each person trained for the role, grouped by
 * reason. Straight from schedule.gaps[].reasons; nothing is inferred here.
 */
export function GapSheet({ gap, weekStart, config, onClose }: Props) {
  const names = useMemo(() => new Map(config.employees.map((e) => [e.id, e.name])), [config.employees]);
  const rules = useMemo(() => new Map((config.constraints ?? []).map((c) => [c.id, c])), [config.constraints]);
  const role = config.roles.find((r) => r.id === gap.role_id);
  const reasons = gap.reasons ?? [];

  const groups = useMemo(() => {
    const m = new Map<string, GapReason[]>();
    for (const r of gap.reasons ?? []) m.set(r.code, [...(m.get(r.code) ?? []), r]);
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [gap]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const day = dayDate(weekStart, gap.day);
  const roleLabel = role?.name ?? gap.role_id;

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/20" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Why this gap is open"
        className="fixed inset-y-0 right-0 z-50 flex w-[26rem] max-w-full flex-col border-l border-rule bg-panel shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-rule px-4 py-3">
          <div>
            <div className="text-xs font-semibold tracking-wide text-gap uppercase">Uncovered</div>
            <h3 className="font-semibold">
              {roleLabel}, {day.weekday} {day.date} {fmtRange(gap.start, gap.end)}
            </h3>
            <p className="text-sm text-ink-2">
              {gap.missing_headcount} {gap.missing_headcount === 1 ? "person" : "people"} short
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded px-2 py-1 text-sm text-muted hover:bg-paper hover:text-ink">
            Close
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm">
          {reasons.length === 0 ? (
            <p className="text-ink-2">
              {config.employees.some((e) => e.trained_role_ids.includes(gap.role_id))
                ? "The engine gave no reasons for this gap."
                : `Nobody on the team is trained for ${roleLabel}, so there was no one to put here.`}
            </p>
          ) : (
            <>
              <p className="text-ink-2">
                Everyone trained for {roleLabel} ({reasons.length}), and why the engine didn&apos;t put them here:
              </p>
              <div className="mt-3 space-y-4">
                {groups.map(([code, rs]) => (
                  <section key={code}>
                    <h4 className="font-medium">
                      {gapReasonLabel(code)} <span className="font-normal text-muted">· {rs.length}</span>
                    </h4>
                    <ul className="mt-1 space-y-1">
                      {rs.map((r, i) => {
                        const rule = r.constraint_id ? rules.get(r.constraint_id) : undefined;
                        return (
                          <li key={i} className="text-ink-2">
                            {names.get(r.employee_id) ?? r.employee_id}
                            {rule && <span className="block text-xs text-muted">Rule: {describeConstraint(rule, config)}</span>}
                            {!rule && r.constraint_id && (
                              <span className="block text-xs text-muted">Rule {r.constraint_id}</span>
                            )}
                            {r.law_rule_id && <span className="block text-xs text-muted">Labor-law rule {r.law_rule_id}</span>}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
