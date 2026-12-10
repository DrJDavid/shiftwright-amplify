"use client";

import { useMemo, type ReactNode } from "react";
import type { FixAction, FixPlan, LawPack, LawRule, StoreConfig } from "@/lib/contracts";
import { lawLabel } from "@/components/receipt/use-law-pack";
import { fmtMoney, fmtPct, fmtRange } from "@/lib/workspace/format";
import { callInList, humanizer, planMoney, planParts, type CallInOffer, type PlanSummary } from "@/lib/workspace/repair";

type Props = {
  plan: FixPlan;
  summary: PlanSummary | null;
  config: StoreConfig;
  dayName: string;
  lawPack: LawPack | null;
  /** Call-in candidates who said no: already left out of this plan, or marked here. */
  declined: Set<string>;
  onToggleDeclined: (employeeId: string) => void;
  applied: boolean;
};

/**
 * The engine's plan for the day: what changes right away (no one's yes needed), who called out,
 * what stays open, and the ranked call-in list. Every amount and percent is the engine's, or
 * coverage arithmetic on the engine's schedules (repair.ts daySteps).
 */
export function PlanView({ plan, summary, config, dayName, lawPack, declined, onToggleDeclined, applied }: Props) {
  const h = useMemo(() => humanizer(config), [config]);
  const names = useMemo(() => new Map(config.employees.map((e) => [e.id, e.name])), [config.employees]);
  const roles = useMemo(() => new Map(config.roles.map((r) => [r.id, r.name])), [config.roles]);
  const lawById = useMemo(() => new Map((lawPack?.rules ?? []).map((r) => [r.id, r])), [lawPack]);
  const parts = planParts(plan);
  const money = planMoney(plan, summary?.wage_before ?? null);
  const offers = callInList(plan.outreach_queue, config, declined);
  const who = (id?: string | null) => (id ? (names.get(id) ?? id) : "");
  const role = (id?: string | null) => (id ? (roles.get(id) ?? id) : "");
  const noSchedulingLaw = lawPack !== null && !lawPack.rules.some((r) => r.type === "predictive_scheduling");
  const d = summary?.day;

  return (
    <div className="space-y-5 p-4">
      <section>
        <H>{dayName} coverage</H>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-4">
          <Big label="Before the call-outs" value={pct(d?.before)} tone="text-ink-2" />
          <Big label="After the call-outs" value={pct(d?.afterCallouts)} tone="text-gap" />
          <Big label="With this plan" value={pct(d?.withPlan)} tone="text-ink" />
          <Big label="If the first choices say yes" value={pct(d?.ifAllAccept)} tone="text-pine-dark" />
        </div>
        <p className="mt-1 text-xs text-muted">
          {dayName} only: the share of needed staff-time covered. For the week, the engine has {fmtPct(plan.coverage_before_pct)} after
          the call-outs, {fmtPct(plan.coverage_after_worst_pct)} with this plan, and {fmtPct(plan.coverage_after_best_pct)} if the first
          choices say yes.
        </p>
      </section>

      <section>
        <H>Cost</H>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-ink-2">Added pay right away</dt>
          <dd className="font-semibold tabular-nums">
            {fmtMoney(money.rightAway, true)}
            {money.premiumRightAway > 0 && (
              <span className="ml-2 font-normal text-warn">includes {fmtMoney(money.premiumRightAway, true)} premium pay</span>
            )}
          </dd>
          {money.wageBefore != null && money.wageAfter != null && (
            <>
              <dt className="text-ink-2">Week&apos;s wage cost</dt>
              <dd className="tabular-nums">
                {fmtMoney(money.wageBefore, true)} before → {fmtMoney(money.wageAfter, true)} with this plan
                <span className="text-muted"> (the called-out hours come off)</span>
              </dd>
            </>
          )}
          {money.wageIfAllAccept != null && offers.length > 0 && (
            <>
              <dt className="text-ink-2">If the first choices say yes</dt>
              <dd className="tabular-nums">{fmtMoney(money.wageIfAllAccept, true)} for the week</dd>
            </>
          )}
        </dl>
      </section>

      <section>
        <H>Right away, no one&apos;s yes needed</H>
        {parts.changes.length === 0 && parts.moves.length === 0 && (
          <p className="text-sm text-muted">No shifts change for people already working.</p>
        )}
        <ul className="space-y-1.5">
          {parts.changes.map((a, i) => (
            <ActionRow key={i} a={a} label={a.lever === "extend" ? "Longer shift" : "Call in"} who={who} role={role} h={h} lawById={lawById} />
          ))}
        </ul>
        {parts.moves.length > 0 && (
          <details className="mt-1.5 rounded-md border border-rule px-3 py-2 text-sm">
            <summary className="cursor-pointer">
              <Tag tone="pine">Role moves</Tag>
              {parts.moves.length} {parts.moves.length === 1 ? "move" : "moves"} for{" "}
              {new Set(parts.moves.map((a) => a.employee_id)).size} people already on shift, no added pay
            </summary>
            <ul className="mt-1.5 space-y-0.5 text-xs text-ink-2">
              {parts.moves.map((a, i) => (
                <li key={i}>{h(a.rationale)}</li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {parts.calledOut.length > 0 && (
        <section>
          <H>Called out</H>
          <ul className="space-y-1 text-sm text-ink-2">
            {parts.calledOut.map((a, i) => (
              <li key={i}>{h(a.rationale)}</li>
            ))}
          </ul>
        </section>
      )}

      {parts.uncovered.length > 0 && (
        <section>
          <details className="rounded-md border border-rule px-3 py-2 text-sm">
            <summary className="cursor-pointer">
              <Tag tone="gap">Still open</Tag>
              {parts.uncovered.length} {parts.uncovered.length === 1 ? "stretch stays" : "stretches stay"} uncovered unless someone
              says yes
            </summary>
            <ul className="mt-1.5 space-y-0.5 text-xs text-ink-2">
              {parts.uncovered.map((a, i) => (
                <li key={i}>
                  {role(a.role_id)} {fmtRange(a.start, a.end)}
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}

      <section>
        <H>Who to ask to come in, best first</H>
        <p className="mb-1.5 text-xs text-muted">
          {plan.outreach_mode === "group_offer"
            ? "Priced as one group offer: several people get it at once and the first yes gets the shift."
            : "Priced as offers sent one person at a time, best match first."}
          {noSchedulingLaw && " This location's labor rules have no predictive-scheduling rule, so a change today carries no premium."}
          {" "}Ranked by the open time each person can cover for the pay, and how often they&apos;ve said yes before.
        </p>
        {offers.length === 0 ? (
          <p className="text-sm text-muted">Nobody to call in: the plan covers what it can without call-ins.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1 pr-2 font-medium">#</th>
                  <th className="py-1 pr-2 font-medium">Person</th>
                  <th className="py-1 pr-2 font-medium">Shift it would be</th>
                  <th className="py-1 pr-2 text-right font-medium">Added pay</th>
                  <th className="py-1 pr-2 text-right font-medium">Likely yes</th>
                  <th className="py-1 pr-2 font-medium">Premium</th>
                  <th className="py-1 font-medium" />
                </tr>
              </thead>
              <tbody>
                {offers.map((c) => (
                  <OfferRow
                    key={c.employee_id}
                    c={c}
                    role={role}
                    h={h}
                    lawById={lawById}
                    disabled={applied}
                    onToggle={() => onToggleDeclined(c.employee_id)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {[...declined].some((id) => !offers.some((o) => o.employee_id === id)) && (
          <p className="mt-1 text-xs text-muted">
            Left out because they said no:{" "}
            {[...declined]
              .filter((id) => !offers.some((o) => o.employee_id === id))
              .map(who)
              .join(", ")}
            .
          </p>
        )}
      </section>
    </div>
  );
}

function OfferRow({
  c,
  role,
  h,
  lawById,
  disabled,
  onToggle,
}: {
  c: CallInOffer;
  role: (id: string) => string;
  h: (t: string) => string;
  lawById: Map<string, LawRule>;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <tr className={`border-t border-rule-soft align-top ${c.declined ? "text-muted" : ""}`}>
      <td className="py-1.5 pr-2 font-semibold tabular-nums">{c.rank}</td>
      <td className="py-1.5 pr-2">
        <span className={`font-medium ${c.declined ? "line-through" : ""}`}>{c.name}</span>
        <span className="block text-xs text-muted">{h(c.why)}</span>
      </td>
      <td className="py-1.5 pr-2 whitespace-nowrap text-ink-2">
        {c.shift.role_ids.map(role).join(", ")} {fmtRange(c.shift.start, c.shift.end)}
      </td>
      <td className="py-1.5 pr-2 text-right tabular-nums">{fmtMoney(c.added_cost_dollars, true)}</td>
      <td className="py-1.5 pr-2 text-right tabular-nums">{Math.round(c.est_accept_prob * 100)}%</td>
      <td className="py-1.5 pr-2 text-xs">
        <Premium dollars={c.premium_pay_dollars} ids={c.law_rule_ids} note={c.premium_note} lawById={lawById} h={h} />
      </td>
      <td className="py-1.5 text-right">
        <button
          type="button"
          aria-pressed={c.declined}
          disabled={disabled}
          onClick={onToggle}
          className={`rounded-md border px-2 py-0.5 text-xs font-semibold whitespace-nowrap disabled:opacity-40 ${
            c.declined ? "border-ink bg-ink text-panel" : "border-rule hover:border-ink"
          }`}
        >
          {c.declined ? "Said no" : "Mark said no"}
        </button>
      </td>
    </tr>
  );
}

function ActionRow({
  a,
  label,
  who,
  role,
  h,
  lawById,
}: {
  a: FixAction;
  label: string;
  who: (id?: string | null) => string;
  role: (id?: string | null) => string;
  h: (t: string) => string;
  lawById: Map<string, LawRule>;
}) {
  return (
    <li className="flex items-start gap-3 rounded-md border border-rule px-3 py-2 text-sm">
      <Tag tone="pine">{label}</Tag>
      <span className="min-w-0 flex-1">
        <span className="font-medium">
          {who(a.employee_id)}
          {a.employee_id && a.role_id ? ", " : ""}
          {role(a.role_id)} {fmtRange(a.start, a.end)}
        </span>
        <span className="block text-xs text-muted">{h(a.rationale)}</span>
        {((a.premium_pay_dollars ?? 0) > 0 || (a.law_rule_ids ?? []).length > 0) && (
          <span className="mt-0.5 block text-xs">
            <Premium dollars={a.premium_pay_dollars ?? 0} ids={a.law_rule_ids ?? []} note="" lawById={lawById} h={h} />
          </span>
        )}
      </span>
      <span className="shrink-0 tabular-nums">{a.added_cost_dollars ? `+${fmtMoney(a.added_cost_dollars, true)}` : "—"}</span>
    </li>
  );
}

/** A premium as the engine priced it, with the law rule that set (or exempted) it. Never computed here. */
function Premium({
  dollars,
  ids,
  note,
  lawById,
  h,
}: {
  dollars: number;
  ids: string[];
  note: string;
  lawById: Map<string, LawRule>;
  h: (t: string) => string;
}) {
  const rules = ids.map((id) => ({ id, rule: lawById.get(id) }));
  const label = rules.map(({ id, rule }) => lawLabel(rule, id)).join(", ");
  const sources = rules.filter((r) => r.rule?.citation?.url);
  const links = sources.length > 0 && (
    <>
      {" "}
      {sources.map(({ id, rule }) => (
        <a key={id} href={rule!.citation.url} target="_blank" rel="noreferrer" className="underline">
          source
        </a>
      ))}
    </>
  );
  if (dollars > 0) {
    return (
      <span title={note ? h(note) : undefined}>
        <span className="rounded bg-warn-wash px-1.5 py-0.5 font-semibold whitespace-nowrap text-warn">
          +{fmtMoney(dollars, true)} {label || "premium"}
        </span>
        {links}
      </span>
    );
  }
  if (ids.length > 0) {
    return (
      <span title={note ? h(note) : undefined}>
        <span className="rounded bg-pine-wash px-1.5 py-0.5 font-semibold whitespace-nowrap text-pine-dark">No premium</span>
        <span className="block text-muted">
          {label} checked{links}
        </span>
      </span>
    );
  }
  return <span className="text-muted">—</span>;
}

function H({ children }: { children: ReactNode }) {
  return <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-muted uppercase">{children}</h3>;
}

function Tag({ tone, children }: { tone: "pine" | "gap"; children: ReactNode }) {
  const cls = tone === "pine" ? "bg-pine-wash text-pine-dark" : "bg-gap-wash text-gap";
  return <span className={`mr-2 shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold ${cls}`}>{children}</span>;
}

function Big({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="bg-panel px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className={`text-2xl font-semibold tabular-nums ${tone}`}>{value}</div>
    </div>
  );
}

const pct = (v: number | null | undefined) => (v == null ? "—" : fmtPct(v));
