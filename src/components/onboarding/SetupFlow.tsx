"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { backend } from "@/lib/backend";
import { emptyDraft, emptyMeta, SECTOR_LABEL, storeIdFor } from "@/lib/onboarding/draft";
import { autoTag, tagLabel } from "@/lib/onboarding/equipment";
import type { ImportResult } from "@/lib/onboarding/importers";
import type { ImportKind } from "@/lib/onboarding/mapping";
import { placeLabel, readiness as computeReadiness, type LawState } from "@/lib/onboarding/readiness";
import type { DraftConfig, DraftMeta, LawPack } from "@/lib/onboarding/types";
import { dayDate } from "@/lib/workspace/format";
import { AvailabilityStep } from "./AvailabilityStep";
import { BasicsStep, basicsErrors } from "./BasicsStep";
import { BudgetStep } from "./BudgetStep";
import { EventsStep } from "./EventsStep";
import { ImportCard, type ImportRecord } from "./ImportCard";
import { ReadinessMeter } from "./ReadinessMeter";
import { RolesStep } from "./RolesStep";
import { StaffingStep } from "./StaffingStep";
import { TeamStep } from "./TeamStep";
import { Card, primary, secondary } from "./ui";

// /stores/new/setup: set up a store step by step. Everything stays a draft in this browser
// (localStorage) until "Create store", which saves it as one of the signed-in leader's stores
// (POST /api/stores, row-level security) and opens its workspace.

type StepId = "basics" | "files" | "roles" | "team" | "budget" | "events" | "staffing" | "availability" | "create";
const STEPS: { id: StepId; label: string; checks: string[] }[] = [
  { id: "basics", label: "Store basics", checks: ["store_basics", "jurisdiction", "business_type"] },
  { id: "files", label: "Import your files", checks: [] },
  { id: "roles", label: "Roles", checks: ["roles", "equipment_roles", "priorities"] },
  { id: "team", label: "Team and training", checks: ["employees", "training", "minors_on_tagged_roles", "minimum_wage"] },
  { id: "budget", label: "Hours budget", checks: ["budget"] },
  { id: "events", label: "Trucks and events", checks: [] },
  { id: "staffing", label: "Staffing", checks: ["demand", "roles_without_demand"] },
  { id: "availability", label: "Availability", checks: [] },
  { id: "create", label: "Create the store", checks: ["provisional_rules"] },
];

type Draft = { config: DraftConfig; meta: DraftMeta; imports: Partial<Record<ImportKind, ImportRecord>>; step: StepId };
const KEY = "shiftwright.newStoreDraft.v1";
const fresh = (): Draft => ({ config: emptyDraft(), meta: emptyMeta(), imports: {}, step: "basics" });

function loadDraft(): Draft {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw) as Draft;
      if (d?.config?.store && d.meta) return { ...fresh(), ...d, meta: { ...emptyMeta(), ...d.meta } };
    }
  } catch {
    // A draft from an older version or a full disk: start fresh.
  }
  return fresh();
}

type User = { id: string; email: string; name?: string };

export function SetupFlow() {
  const router = useRouter();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [law, setLaw] = useState<LawState>({ status: "idle" });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<{ message: string; details?: string[] } | null>(null);
  const lawCache = useRef(new Map<string, LawPack>());
  const mainRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // The saved draft is read after the first render (here, with the session) so server and browser HTML match.
    backend()
      .auth.getSession()
      .then(({ data }) => setUser((data?.session?.user as User) ?? null))
      .catch(() => setUser(null))
      .finally(() => setDraft(loadDraft()));
  }, []);

  useEffect(() => {
    if (!draft) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(draft));
    } catch {
      // Storage full or blocked: the draft still lives in this tab.
    }
  }, [draft]);

  // The labor law for the store's location, from the engine's dataset, for the readiness checks.
  const state = draft?.config.store.jurisdiction.state ?? "";
  const city = (draft?.config.store.jurisdiction.city ?? "").trim();
  useEffect(() => {
    if (!state || !user) return;
    const key = `${state}|${city}`;
    const cached = lawCache.current.get(key);
    let live = true;
    const timer = setTimeout(
      async () => {
        if (cached) {
          setLaw({ status: "ok", pack: cached });
          return;
        }
        setLaw({ status: "loading" });
        try {
          const res = await fetch("/api/onboarding/law", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ state, city: city || null }),
          });
          const body = await res.json().catch(() => ({}));
          if (!live) return;
          if (!res.ok) {
            setLaw({ status: "error", message: body.error ?? "it didn't answer" });
            return;
          }
          lawCache.current.set(key, body as LawPack);
          setLaw({ status: "ok", pack: body as LawPack });
        } catch {
          if (live) setLaw({ status: "error", message: "no connection" });
        }
      },
      cached ? 0 : 700,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [state, city, user]);

  const onChange = useCallback((fn: (c: DraftConfig) => DraftConfig) => setDraft((d) => (d ? { ...d, config: fn(d.config) } : d)), []);
  const onMeta = useCallback((fn: (m: DraftMeta) => DraftMeta) => setDraft((d) => (d ? { ...d, meta: fn(d.meta) } : d)), []);
  const onBoth = useCallback(
    (fn: (c: DraftConfig, m: DraftMeta) => [DraftConfig, DraftMeta]) =>
      setDraft((d) => {
        if (!d) return d;
        const [config, meta] = fn(d.config, d.meta);
        return { ...d, config, meta };
      }),
    [],
  );
  const go = useCallback((step: string) => {
    setDraft((d) => (d ? { ...d, step: step as StepId } : d));
    mainRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, []);

  const onImported = useCallback((kind: ImportKind, result: ImportResult, record: ImportRecord) => {
    setDraft((d) => {
      if (!d) return d;
      const t = autoTag(result.config, d.meta.review);
      const notes = t.tagged.map(
        (x) =>
          `${x.name} is tagged ${x.tags.map(tagLabel).join(" and ")} from its name, so the labor-law rules for minors and that equipment apply.${
            t.review[x.roleId]?.status === "auto" ? " Keep or remove the tag on the Roles step." : ""
          }`,
      );
      return {
        ...d,
        config: t.config,
        meta: { ...d.meta, review: t.review, autoPriority: [...new Set([...d.meta.autoPriority, ...result.newRoles])] },
        imports: { ...d.imports, [kind]: { ...record, problems: [...notes, ...record.problems] } },
      };
    });
  }, []);

  const readiness = useMemo(() => (draft ? computeReadiness(draft.config, law, draft.meta.review) : null), [draft, law]);

  if (user === undefined || !draft || !readiness) return <div className="flex min-h-dvh items-center justify-center text-muted">Loading…</div>;
  if (user === null) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-8">
        <div className="max-w-md">
          <h1 className="text-xl font-semibold">Sign in to set up a store</h1>
          <p className="mt-2 text-ink-2">Your stores are private to your account.</p>
          <Link href="/" className={`mt-4 inline-block ${primary}`}>
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  const { config, meta, step, imports } = draft;
  const index = STEPS.findIndex((s) => s.id === step);
  const stepOf = (checkId: string) => STEPS.find((s) => s.checks.includes(checkId))?.id;
  const basicsOk = Object.keys(basicsErrors(config)).length === 0;

  async function create() {
    if (!draft) return;
    setCreating(true);
    setCreateError(null);
    const name = draft.config.store.name.trim();
    const config: DraftConfig = {
      ...draft.config,
      config_version: 1,
      store: {
        ...draft.config.store,
        id: storeIdFor(name),
        name,
        jurisdiction: { state: draft.config.store.jurisdiction.state, city: draft.config.store.jurisdiction.city?.trim() || null },
      },
    };
    try {
      const res = await fetch("/api/stores", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, config }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.id) {
        setCreateError({ message: body.error ?? "We couldn't save the store. Try again.", details: body.details });
        setCreating(false);
        return;
      }
      localStorage.removeItem(KEY);
      router.push(`/stores/${body.id}`);
    } catch {
      setCreateError({ message: "We couldn't reach the app. Check your connection and try again." });
      setCreating(false);
    }
  }

  const stepState = (s: (typeof STEPS)[number]) => {
    const mine = readiness.checks.filter((c) => s.checks.includes(c.id));
    if (s.id === "files") return Object.keys(imports).length ? "done" : "todo";
    if (!mine.length) return "todo";
    if (mine.every((c) => c.ok)) return mine.some((c) => c.severity === "warn") ? "attention" : "done";
    return "todo";
  };

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-rule bg-panel px-4 py-2.5">
        <Link href="/" className="text-sm text-muted hover:text-ink">
          ← Your stores
        </Link>
        <h1 className="font-semibold">{config.store.name.trim() || "New store"}</h1>
        {config.store.jurisdiction.state && <span className="text-sm text-muted">{placeLabel(config)}</span>}
        <button
          type="button"
          className="ml-auto text-sm text-muted underline hover:text-ink"
          onClick={() => {
            if (!window.confirm("Start over? This clears everything you've set up here.")) return;
            localStorage.removeItem(KEY);
            setDraft(fresh());
            setLaw({ status: "idle" });
          }}
        >
          Start over
        </button>
      </header>

      <div className="grid flex-1 gap-6 p-4 lg:grid-cols-[18rem_minmax(0,1fr)] lg:p-6">
        <aside className="space-y-5 lg:sticky lg:top-6 lg:self-start" aria-label="Setup steps">
          <nav>
            <ol className="space-y-0.5">
              {STEPS.map((s, i) => {
                const st = stepState(s);
                const current = s.id === step;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => go(s.id)}
                      aria-current={current ? "step" : undefined}
                      className={`flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm ${current ? "bg-panel font-semibold shadow-sm ring-1 ring-rule" : "hover:bg-panel"}`}
                    >
                      <span
                        aria-hidden
                        className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          st === "done" ? "bg-pine text-white" : st === "attention" ? "bg-warn-wash text-warn ring-1 ring-warn/40" : current ? "bg-ink text-panel" : "border border-rule text-muted"
                        }`}
                      >
                        {st === "done" ? "✓" : st === "attention" ? "!" : i + 1}
                      </span>
                      {s.label}
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
          <div className="rounded-lg border border-rule bg-panel p-4">
            <ReadinessMeter readiness={readiness} stepOf={stepOf} onGo={go} />
          </div>
        </aside>

        <main ref={mainRef} className="min-w-0 space-y-4">
          {step === "basics" && <BasicsStep config={config} onChange={onChange} />}
          {step === "files" && (
            <Card
              title="Import your files"
              intro={
                <>
                  Exports from your scheduling or HR system work as they are: we match the columns for you to check. Import the roster first,
                  since training and availability rows find people by employee ID. No files? Skip this and add people on the Team step.
                </>
              }
            >
              {(["roster", "training", "forecast"] as ImportKind[]).map((k) => (
                <ImportCard key={k} kind={k} config={config} done={imports[k]} onImported={(r, rec) => onImported(k, r, rec)} />
              ))}
              <p className="text-sm text-ink-2">Availability files go on the Availability step.</p>
            </Card>
          )}
          {step === "roles" && <RolesStep config={config} meta={meta} onChange={onChange} onMeta={onMeta} onBoth={onBoth} />}
          {step === "team" && <TeamStep config={config} onChange={onChange} />}
          {step === "budget" && <BudgetStep config={config} onChange={onChange} />}
          {step === "events" && <EventsStep config={config} onChange={onChange} />}
          {step === "staffing" && <StaffingStep config={config} meta={meta} onBoth={onBoth} />}
          {step === "availability" && (
            <AvailabilityStep
              config={config}
              onChange={onChange}
              importer={<ImportCard kind="availability" config={config} done={imports.availability} onImported={(r, rec) => onImported("availability", r, rec)} />}
            />
          )}
          {step === "create" && (
            <Card title="Create the store" intro="It saves to your account and opens the store, where you can build the week and ask the assistant.">
              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
                <dt className="text-muted">Store</dt>
                <dd>
                  {config.store.name.trim() || "No name yet"}
                  {config.store.jurisdiction.state ? `, ${placeLabel(config)}` : ""}
                  {config.store.sector ? ` · ${SECTOR_LABEL[config.store.sector]}` : ""}
                </dd>
                <dt className="text-muted">First week</dt>
                <dd>Week of Monday {dayDate(config.store.week_start, 0).date || config.store.week_start}</dd>
                <dt className="text-muted">Team</dt>
                <dd>
                  {config.employees.length} people, {config.roles.length} roles in {config.departments.length} departments
                </dd>
                <dt className="text-muted">Staffing</dt>
                <dd>{config.demand.length} blocks{config.events.length ? `, ${config.events.length} events` : ""}</dd>
                <dt className="text-muted">Budget</dt>
                <dd>{config.budget.weekly_hours_cap ? `${config.budget.weekly_hours_cap} hours a week` : "Not set"}</dd>
              </dl>
              {!readiness.ready && basicsOk && (
                <p className="rounded-md bg-warn-wash px-3 py-2 text-sm text-warn">
                  Some steps aren&apos;t done, so a build may leave parts of the week uncovered or not start. You can still create the store now and
                  finish later.
                </p>
              )}
              {!basicsOk && <p className="text-sm text-gap">Finish Store basics first: {Object.values(basicsErrors(config)).join(" ")}</p>}
              {createError && (
                <div role="alert" className="rounded-md bg-gap-wash px-3 py-2 text-sm text-gap">
                  <p>{createError.message}</p>
                  {createError.details && (
                    <ul className="mt-1 list-disc pl-5 text-xs">
                      {createError.details.map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <button type="button" className={primary} disabled={!basicsOk || creating} onClick={() => void create()}>
                {creating ? "Creating…" : "Create store"}
              </button>
            </Card>
          )}

          <div className="flex justify-between">
            {index > 0 ? (
              <button type="button" className={secondary} onClick={() => go(STEPS[index - 1].id)}>
                Back
              </button>
            ) : (
              <span />
            )}
            {index < STEPS.length - 1 && (
              <button type="button" className={primary} onClick={() => go(STEPS[index + 1].id)}>
                Next: {STEPS[index + 1].label}
              </button>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
