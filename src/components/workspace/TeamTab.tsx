"use client";

import type { ReactNode } from "react";
import type { AvailabilityEntry, Constraint, StoreConfig } from "@/lib/contracts";
import { fmtHours, fmtMoney, fmtRange, WEEKDAYS } from "@/lib/workspace/format";
import {
  AVAILABILITY_LABEL,
  SOURCE_LABEL,
  STATUS_LABEL,
  availabilityLines,
  describeConstraint,
  priorityLabel,
  strengthLabel,
} from "@/lib/workspace/words";

type Props = { config: StoreConfig; colors: Map<string, string> };

/** Read-only review of the team, roles and rules the engine is given. Edits go through the chat. */
export function TeamTab({ config, colors }: Props) {
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <p className="border-b border-rule-soft px-4 py-2 text-xs text-muted">
        Read-only for now. To change anything, tell the assistant.
      </p>
      <div className="grid gap-6 p-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <People config={config} />
          <Roles config={config} colors={colors} />
          <StoreFacts config={config} />
        </div>
        <Rules config={config} />
      </div>
    </div>
  );
}

function Heading({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <h2 className="mb-2 flex items-baseline justify-between gap-3 text-sm font-semibold">
      {children}
      {aside && <span className="text-xs font-normal text-muted">{aside}</span>}
    </h2>
  );
}

const th = "border-b border-rule px-3 py-2 text-left text-xs font-semibold text-muted whitespace-nowrap";
const td = "border-b border-rule-soft px-3 py-1.5 align-top";

// ---------------------------------------------------------------- people

function People({ config }: { config: StoreConfig }) {
  const roleName = new Map(config.roles.map((r) => [r.id, r.name]));
  const deptName = new Map(config.departments.map((d) => [d.id, d.name]));
  const order = new Map(config.departments.map((d, i) => [d.id, i]));
  const people = [...config.employees].sort(
    (a, b) =>
      (order.get(a.home_department_id) ?? 99) - (order.get(b.home_department_id) ?? 99) || a.name.localeCompare(b.name),
  );
  const minors = config.employees.filter((e) => e.age < 18).length;
  const ft = config.employees.filter((e) => e.status === "full_time").length;

  return (
    <section>
      <Heading aside={`${config.employees.length} people · ${ft} full-time · ${minors} under 18`}>Team</Heading>
      {people.length === 0 ? (
        <p className="text-sm text-muted">No one on the team yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-rule">
          <table className="w-full min-w-[48rem] border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className={th}>Name</th>
                <th className={th}>Trained for</th>
                <th className={`${th} text-right`}>Pay</th>
                <th className={th}>Hours a week</th>
                <th className={th}>Availability</th>
              </tr>
            </thead>
            <tbody>
              {people.map((e) => (
                <tr key={e.id} className="hover:bg-paper">
                  <td className={td}>
                    <div className="font-medium whitespace-nowrap">
                      {e.name}
                      {e.age < 18 && (
                        <span className="ml-1.5 rounded bg-warn-wash px-1 text-[10px] font-semibold text-warn">
                          Minor, {e.age}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted whitespace-nowrap">
                      {deptName.get(e.home_department_id) ?? e.home_department_id} · {STATUS_LABEL[e.status] ?? e.status}
                    </div>
                  </td>
                  <td className={`${td} text-xs text-ink-2`}>
                    {e.trained_role_ids.length === 0 ? (
                      <span className="text-gap">Not trained yet</span>
                    ) : (
                      e.trained_role_ids.map((r) => roleName.get(r) ?? r).join(", ")
                    )}
                  </td>
                  <td className={`${td} text-right whitespace-nowrap tabular-nums`}>
                    {fmtMoney(e.wage_per_hour, true)}/h
                    {e.tipped_wage_per_hour != null && (
                      <span className="block text-[11px] text-warn">{fmtMoney(e.tipped_wage_per_hour, true)}/h tipped</span>
                    )}
                  </td>
                  <td className={`${td} whitespace-nowrap text-ink-2 tabular-nums`}>
                    {e.min_hours_week ? `${fmtHours(e.min_hours_week)} to ` : "Up to "}
                    {fmtHours(e.max_hours_week ?? 40)}
                  </td>
                  <td className={td}>
                    <Availability entries={e.availability ?? []} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const AV_TONE: Record<AvailabilityEntry["kind"], string> = {
  unavailable: "bg-gap-wash text-gap",
  preferred_off: "bg-warn-wash text-warn",
  preferred_on: "bg-pine-wash text-pine-dark",
};

function Availability({ entries }: { entries: AvailabilityEntry[] }) {
  if (entries.length === 0) return <span className="text-xs text-muted">Any time</span>;
  const rank = { unavailable: 3, preferred_off: 2, preferred_on: 1 } as const;
  return (
    <div className="space-y-1">
      <div className="flex gap-0.5" aria-hidden>
        {WEEKDAYS.map((w, d) => {
          const top = entries
            .filter((a) => !a.on_date && (a.weekday == null || a.weekday === d))
            .sort((a, b) => rank[b.kind] - rank[a.kind])[0];
          return (
            <span
              key={w}
              title={top ? `${w}: ${AVAILABILITY_LABEL[top.kind]}` : w}
              className={`flex size-4 items-center justify-center rounded-sm text-[9px] font-semibold ${
                top ? AV_TONE[top.kind] : "bg-rule-soft text-muted"
              }`}
            >
              {w[0]}
            </span>
          );
        })}
      </div>
      <ul className="space-y-0.5 text-xs text-ink-2">
        {availabilityLines(entries).map((a, i) => (
          <li key={i}>
            <span className={`mr-1 rounded px-1 font-semibold ${AV_TONE[a.kind]}`}>{AVAILABILITY_LABEL[a.kind]}</span>
            {a.when}
            {a.note && <span className="text-muted"> · {a.note}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- roles

function Roles({ config, colors }: { config: StoreConfig; colors: Map<string, string> }) {
  const deptName = new Map(config.departments.map((d) => [d.id, d.name]));
  return (
    <section>
      <Heading aside="Higher priority is covered first when hours or people run short">Roles</Heading>
      {config.roles.length === 0 ? (
        <p className="text-sm text-muted">No roles yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-rule">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className={th}>Role</th>
                <th className={th}>Department</th>
                <th className={th}>Priority</th>
                <th className={th}>Min age</th>
                <th className={`${th} text-right`}>Trained</th>
              </tr>
            </thead>
            <tbody>
              {config.roles.map((r) => {
                const trained = config.employees.filter((e) => e.trained_role_ids.includes(r.id)).length;
                return (
                  <tr key={r.id} className="hover:bg-paper">
                    <td className={`${td} whitespace-nowrap`}>
                      <span className="mr-1.5 inline-block size-2.5 rounded-sm" style={{ background: colors.get(r.id) }} />
                      {r.name}
                      {r.tipped && (
                        <span className="ml-1.5 rounded bg-warn-wash px-1 text-[10px] font-semibold text-warn">Tipped</span>
                      )}
                    </td>
                    <td className={`${td} text-ink-2`}>{deptName.get(r.department_id) ?? r.department_id}</td>
                    <td className={`${td} text-ink-2`}>{priorityLabel(r, config.roles)}</td>
                    <td className={`${td} text-ink-2`}>{r.min_age ? `${r.min_age}+` : "Any"}</td>
                    <td
                      className={`${td} text-right tabular-nums ${trained === 0 ? "font-semibold text-gap" : trained < 3 ? "text-warn" : ""}`}
                    >
                      {trained}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- store facts

function StoreFacts({ config }: { config: StoreConfig }) {
  const b = config.budget;
  return (
    <section>
      <Heading>Hours and budget</Heading>
      <div className="grid grid-cols-4 gap-1.5 text-sm sm:grid-cols-7">
        {WEEKDAYS.map((w, d) => {
          const h = config.store.hours.find((x) => x.day === d);
          return (
            <div key={w} className="rounded-md bg-paper px-2 py-1.5">
              <div className="font-semibold">{w}</div>
              <div className="text-xs text-ink-2">{h ? fmtRange(h.open, h.close) : "Closed"}</div>
            </div>
          );
        })}
      </div>
      {b && (
        <p className="mt-2 text-sm text-ink-2">
          Weekly hours cap {b.weekly_hours_cap ? fmtHours(b.weekly_hours_cap) : "not set"} · dollar cap{" "}
          {b.weekly_dollar_cap != null ? fmtMoney(b.weekly_dollar_cap) : "none"} · overtime{" "}
          {b.overtime_allowed ? "allowed" : "not allowed"}
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- rules

function Rules({ config }: { config: StoreConfig }) {
  const all = config.constraints ?? [];
  const active = all.filter((c) => c.status !== "rejected");
  const rejected = all.length - active.length;
  const unmodeled = config.unmodeled ?? [];
  const groups: { label: string; rules: Constraint[] }[] = [
    { label: "Law", rules: active.filter((c) => c.source === "law") },
    { label: "Corporate", rules: active.filter((c) => c.source === "corporate") },
    { label: "Store rules", rules: active.filter((c) => ["leader", "inferred", "default"].includes(c.source)) },
    { label: "Employee preferences", rules: active.filter((c) => c.source === "employee") },
  ];

  return (
    <aside aria-label="Rules" className="min-w-0 space-y-4 xl:border-l xl:border-rule xl:pl-5">
      <Heading aside={`${active.length} in use`}>Rules</Heading>
      {active.length === 0 && <p className="text-sm text-muted">No store rules yet.</p>}
      {groups
        .filter((g) => g.rules.length > 0)
        .map((g) => (
          <section key={g.label}>
            <h3 className="mb-1.5 flex items-baseline justify-between text-xs font-semibold tracking-wide text-muted uppercase">
              {g.label}
              <span className="font-normal normal-case">{g.rules.length}</span>
            </h3>
            <ul className="space-y-1.5">
              {g.rules.map((c) => (
                <RuleLine key={c.id} c={c} config={config} />
              ))}
            </ul>
          </section>
        ))}
      {unmodeled.length > 0 && (
        <section>
          <h3 className="mb-1.5 flex items-baseline justify-between text-xs font-semibold tracking-wide text-muted uppercase">
            Noted, not modeled
            <span className="font-normal normal-case">{unmodeled.length}</span>
          </h3>
          <ul className="space-y-1.5 text-sm">
            {unmodeled.map((u) => (
              <li key={u.id}>
                <span className="text-ink-2">{u.text}</span>
                <span className="block text-xs text-muted">{u.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {rejected > 0 && (
        <p className="text-xs text-muted">
          {rejected} rejected {rejected === 1 ? "rule" : "rules"} not shown.
        </p>
      )}
      <p className="text-xs text-muted">
        Labor law for the store&apos;s state and city is applied by the engine from its law data at build time.
      </p>
    </aside>
  );
}

function RuleLine({ c, config }: { c: Constraint; config: StoreConfig }) {
  const provisional = c.status === "provisional";
  const firm = c.strength === "hard";
  return (
    <li className={`text-sm ${provisional ? "rounded border border-dashed border-rule p-1.5" : ""}`}>
      <div className="flex items-start gap-1.5">
        <span
          className={`mt-0.5 shrink-0 rounded border px-1 py-px text-[10px] leading-tight font-semibold ${
            firm ? "border-ink/70 text-ink" : "border-pine/50 text-pine-dark"
          }`}
        >
          {strengthLabel(c)}
        </span>
        <span className={`min-w-0 flex-1 ${provisional ? "text-muted" : "text-ink-2"}`}>{describeConstraint(c, config)}</span>
        <span className="shrink-0 rounded bg-rule-soft px-1 text-[10px] leading-4 text-ink-2">{SOURCE_LABEL[c.source] ?? c.source}</span>
      </div>
      {provisional && <p className="mt-0.5 pl-1 text-xs text-warn">Unconfirmed: the engine doesn&apos;t use it yet.</p>}
      {c.evidence && <p className="mt-0.5 pl-1 text-xs text-muted">Why: {c.evidence}</p>}
      {c.citation && (
        <a href={c.citation.url} target="_blank" rel="noreferrer" className="mt-0.5 block pl-1 text-xs text-pine-dark underline">
          {c.citation.title}
        </a>
      )}
    </li>
  );
}
