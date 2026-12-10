"use client";

import { BUILD_NEEDS, type Check, type Readiness } from "@/lib/onboarding/readiness";

type Props = { readiness: Readiness; stepOf: (checkId: string) => string | undefined; onGo: (step: string) => void };

const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** How close the store is to a first build, and what's still missing. */
export function ReadinessMeter({ readiness, stepOf, onGo }: Props) {
  const { checks, ready } = readiness;
  const passed = checks.filter((c) => c.ok).length;
  const pct = checks.length ? Math.round((passed / checks.length) * 100) : 0;
  const blockers = checks.filter((c) => !c.ok);
  const warnings = checks.filter((c) => c.ok && c.severity === "warn");
  const needs = BUILD_NEEDS.filter(([id]) => !checks.find((c) => c.id === id)?.ok).map(([, what]) => what);

  return (
    <div className="space-y-3">
      <div>
        <div className="flex items-baseline justify-between text-sm">
          <span className="font-semibold">{ready ? "Ready for a first build" : "Before a first build"}</span>
          <span className="text-xs text-muted">
            {passed} of {checks.length}
          </span>
        </div>
        <div
          className="mt-1 h-2 overflow-hidden rounded-full bg-rule-soft"
          role="meter"
          aria-label="Setup readiness"
          aria-valuemin={0}
          aria-valuemax={checks.length}
          aria-valuenow={passed}
        >
          <div className={`h-full rounded-full ${ready ? "bg-pine" : "bg-ink"}`} style={{ width: `${pct}%` }} />
        </div>
        {needs.length > 0 && <p className="mt-1 text-xs text-ink-2">To build a schedule, first add {list(needs)}.</p>}
      </div>
      {blockers.length > 0 && <CheckList title="Still missing" checks={blockers} tone="text-gap" mark="○" stepOf={stepOf} onGo={onGo} />}
      {warnings.length > 0 && <CheckList title="Worth a look" checks={warnings} tone="text-warn" mark="!" stepOf={stepOf} onGo={onGo} />}
    </div>
  );
}

function CheckList({
  title,
  checks,
  tone,
  mark,
  stepOf,
  onGo,
}: {
  title: string;
  checks: Check[];
  tone: string;
  mark: string;
  stepOf: Props["stepOf"];
  onGo: Props["onGo"];
}) {
  return (
    <div>
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">{title}</p>
      <ul className="mt-1 space-y-1.5">
        {checks.map((c) => {
          const step = stepOf(c.id);
          return (
            <li key={c.id} className="flex gap-2 text-sm">
              <span className={tone} aria-hidden>
                {mark}
              </span>
              <span className="min-w-0">
                {step ? (
                  <button type="button" className="text-left font-medium hover:underline" onClick={() => onGo(step)}>
                    {c.label}
                  </button>
                ) : (
                  <span className="font-medium">{c.label}</span>
                )}
                <span className="block text-xs text-ink-2">{c.detail}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
