// What's still missing before a first build, ported from the hackathon's readiness checks
// (apps/api readiness.py) and grouped into setup steps (apps/web lib/setupSteps.ts).
//
// Law facts (minimum wage, which tags a law bars minors from) come only from the engine's law pack
// for the store's location; when it isn't loaded, those checks say so instead of guessing.

import { ROLE_TAG_LABEL } from "./equipment";
import type { DraftConfig, LawPack, LawRule, TagReview } from "./types";

export type Severity = "ok" | "warn" | "block";
export type Check = { id: string; label: string; ok: boolean; detail: string; severity: Severity };
export type Readiness = { ready: boolean; checks: Check[] };

/** The law lookup for the store's location: loading, found, or couldn't be reached. */
export type LawState = { status: "idle" | "loading" } | { status: "ok"; pack: LawPack } | { status: "error"; message: string };

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const NON_BLOCKING = new Set(["provisional_rules"]);
const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const money = (n: number) => `$${n.toFixed(2)}`;
const titleCity = (s: string) => s.replace(/\b\w/g, (ch) => ch.toUpperCase());

export function placeLabel(c: DraftConfig): string {
  const j = c.store.jurisdiction;
  return j.city ? `${titleCity(j.city)}, ${j.state}` : j.state;
}

/** Highest rule of `type` in effect on `on` (most protective wins), as [rate, rule]. */
export function minimumWage(pack: LawPack, on: string, type = "minimum_wage", key = "dollars_per_hour"): [number, LawRule] | null {
  let best: [number, LawRule] | null = null;
  for (const r of pack.rules) {
    if (r.type !== type) continue;
    const eff = r.params.effective;
    if (typeof eff === "string" && eff > on) continue;
    const rate = Number(r.params[key]);
    if (!Number.isFinite(rate)) continue;
    if (!best || rate > best[0]) best = [rate, r];
  }
  return best;
}

export function readiness(c: DraftConfig, law: LawState, review: TagReview = {}): Readiness {
  const checks: Check[] = [];
  const add = (id: string, label: string, ok: boolean, detail: string, severity?: Severity) =>
    checks.push({ id, label, ok, detail, severity: severity ?? (ok ? "ok" : NON_BLOCKING.has(id) ? "warn" : "block") });
  const s = c.store;
  const names = new Map(c.roles.map((r) => [r.id, r.name]));
  const openDays = [...new Set(s.hours.filter((h) => h.close > h.open).map((h) => h.day))].sort();

  add(
    "store_basics",
    "Store name, place and hours",
    Boolean(s.name.trim()) && Boolean(s.jurisdiction.state) && openDays.length > 0,
    !s.name.trim()
      ? "Give the store a name."
      : !s.jurisdiction.state
        ? "Pick the state the store is in."
        : openDays.length
          ? `${s.name}, ${placeLabel(c)}. Open ${openDays.length} days a week.`
          : "Set the store's open hours.",
  );

  const pack = law.status === "ok" ? law.pack : null;
  if (!s.jurisdiction.state) add("jurisdiction", "Labor law for your location", false, "Pick the state first.");
  else if (pack) {
    const where = pack.coverage === "full" ? "city, state and federal" : pack.coverage === "state_only" ? "state and federal" : "federal";
    const warn = (pack.warnings ?? []).join(" ");
    add("jurisdiction", "Labor law for your location", true, `${pack.rules.length} ${where} rules for ${placeLabel(c)}.${warn ? ` ${warn}` : ""}`, pack.coverage === "federal_fallback" ? "warn" : "ok");
  } else if (law.status === "error") {
    add("jurisdiction", "Labor law for your location", true, `We couldn't look it up just now (${law.message}). The engine still applies it when it builds.`, "warn");
  } else add("jurisdiction", "Labor law for your location", false, "Looking up the rules for your location…");

  add(
    "business_type",
    "Kind of business",
    true,
    s.sector ? "Set." : "Not set, so every kind of business's labor rules are applied to be safe.",
    s.sector ? "ok" : "warn",
  );

  add("budget", "Weekly hours budget", c.budget.weekly_hours_cap > 0, c.budget.weekly_hours_cap > 0 ? `${c.budget.weekly_hours_cap} hours a week.` : "Set the weekly hours budget.");

  add("roles", "Roles", c.roles.length > 0, c.roles.length ? `${c.roles.length} roles.` : "No roles yet. Import a file that names them, or add them.");
  add("employees", "Team", c.employees.length > 0, c.employees.length ? `${c.employees.length} people.` : "No one on the team yet. Import your roster or add people.");

  const trained = new Set(c.employees.flatMap((e) => e.trained_role_ids));
  const untrained = c.roles.filter((r) => !trained.has(r.id)).map((r) => r.name);
  add(
    "training",
    "Someone trained for every role",
    c.roles.length > 0 && untrained.length === 0,
    !c.roles.length ? "No roles yet." : untrained.length ? `Nobody is trained for ${list(untrained)}.` : "Every role has someone trained.",
  );

  // Hazard and equipment roles. ok either way: the protective tags are already applied; this lists
  // the automatic ones for the leader to keep or remove.
  const tagged = Object.fromEntries(Object.entries(c.role_tags).filter(([r, t]) => t.length && names.has(r)));
  const auto = Object.entries(review).filter(([r, v]) => v.status === "auto" && names.has(r));
  const tagText = (tags: string[]) => tags.map((t) => ROLE_TAG_LABEL[t] ?? t).join(", ");
  add(
    "equipment_roles",
    "Equipment and hazard roles",
    true,
    auto.length
      ? `We tagged these from their names so minor-labor rules apply: ${auto.map(([r, v]) => `${names.get(r)} (${tagText(v.tags)})`).join("; ")}. Keep or remove each tag.`
      : Object.keys(tagged).length
        ? `Tagged: ${Object.entries(tagged).map(([r, t]) => `${names.get(r)} (${tagText(t)})`).join("; ")}.`
        : "No equipment or hazard roles tagged.",
    auto.length ? "warn" : "ok",
  );

  const bans = (pack?.rules ?? []).filter((r) => r.type === "minor_prohibited_roles");
  const bannedBy = (age: number, tags: string[]) =>
    bans.filter((r) => {
      const rt = (r.params.role_tags as string[] | undefined) ?? [];
      const lo = Number(r.params.age_min ?? 0) || 0;
      const hi = Number(r.params.age_below ?? 0) || 0;
      return rt.some((t) => tags.includes(t)) && lo <= age && age < hi;
    });
  const minors = Object.entries(tagged)
    .map(([r, tags]) => ({ r, tags, people: c.employees.filter((e) => e.age < 18 && e.trained_role_ids.includes(r)) }))
    .filter((x) => x.people.length);
  add(
    "minors_on_tagged_roles",
    "Minors trained on equipment roles",
    true,
    minors.length
      ? `The schedule keeps these people off work the law bars at their age: ${minors
          .map(
            (x) =>
              `${names.get(x.r)}: ${x.people
                .map((e) => {
                  const by = bannedBy(e.age, x.tags);
                  return `${e.name} (${e.age}${by.length ? `; ${by.map((b) => b.summary || b.id).join(" ")}` : ""})`;
                })
                .join(", ")}`,
          )
          .join("; ")}.`
      : "No minors trained on equipment roles.",
    minors.length ? "warn" : "ok",
  );

  if (!pack) {
    add("minimum_wage", "Pay at or above minimum wage", law.status === "error", law.status === "error" ? "Couldn't check without the labor-law lookup." : "Checked once the labor law for your location loads.", law.status === "error" ? "warn" : "block");
  } else {
    const floor = minimumWage(pack, s.week_start);
    if (!floor) add("minimum_wage", "Pay at or above minimum wage", true, "The labor-law data has no minimum wage for this location.", "warn");
    else {
      const [rate, rule] = floor;
      const low = c.employees.filter((e) => e.wage_per_hour < rate);
      const tippedRoles = new Set(c.roles.filter((r) => r.tipped).map((r) => r.id));
      const tip = minimumWage(pack, s.week_start, "tipped_minimum_wage", "cash_wage_per_hour");
      const [tRate] = tip ?? [rate];
      const lowTip = c.employees.filter(
        (e) => e.tipped_wage_per_hour != null && e.trained_role_ids.some((r) => tippedRoles.has(r)) && e.tipped_wage_per_hour < tRate,
      );
      const parts: string[] = [];
      if (low.length) parts.push(`Below the ${money(rate)} an hour minimum here: ${low.map((e) => `${e.name} (${money(e.wage_per_hour)})`).join(", ")}.`);
      if (lowTip.length) parts.push(`Tipped cash wage below ${money(tRate)} an hour: ${lowTip.map((e) => `${e.name} (${money(e.tipped_wage_per_hour ?? 0)})`).join(", ")}.`);
      add(
        "minimum_wage",
        "Pay at or above minimum wage",
        parts.length === 0,
        parts.length ? parts.join(" ") : `Everyone is paid at least ${money(rate)} an hour (${rule.summary || rule.id}).`,
      );
    }
  }

  const demandDays = new Set(c.demand.filter((d) => d.headcount > 0).map((d) => d.day));
  const missingDays = openDays.filter((d) => !demandDays.has(d));
  add(
    "demand",
    "Staffing for every open day",
    openDays.length > 0 && missingDays.length === 0,
    !openDays.length ? "Set the store's hours first." : missingDays.length ? `No staffing set for ${list(missingDays.map((d) => DAY_NAMES[d]))}.` : "Every open day has staffing.",
  );

  const demandRoles = new Set(c.demand.filter((d) => d.headcount > 0).map((d) => d.role_id));
  const unpriced = c.roles.filter((r) => demandRoles.has(r.id) && !(r.gap_penalty_per_hour > 0)).map((r) => r.name);
  add(
    "priorities",
    "A priority for every staffed role",
    demandRoles.size > 0 && unpriced.length === 0,
    !demandRoles.size ? "No staffing yet." : unpriced.length ? `Pick a priority for ${list(unpriced)}. Without one, the schedule leaves them empty.` : "Every staffed role has a priority.",
  );

  const noDemand = c.roles.filter((r) => !demandRoles.has(r.id) && trained.has(r.id)).map((r) => r.name);
  add(
    "roles_without_demand",
    "Staffing for every role with people",
    true,
    noDemand.length ? `People are trained for ${list(noDemand)}, but no staffing is set, so the schedule won't use those roles.` : "Every role with people has staffing.",
    noDemand.length ? "warn" : "ok",
  );

  const prov = (c.constraints ?? []).filter((r) => r.status === "provisional").map((r) => r.note || r.kind.replace(/_/g, " "));
  add("provisional_rules", "No unconfirmed rules", prov.length === 0, prov.length ? `${prov.length} unconfirmed, not used until confirmed: ${prov.join("; ")}` : "None.");

  return { ready: checks.every((x) => x.ok || NON_BLOCKING.has(x.id)), checks };
}

export type StepId = "basics" | "team" | "budget" | "staffing" | "rules";
export const STEP_CHECKS: Record<StepId, string[]> = {
  basics: ["store_basics", "jurisdiction", "business_type"],
  team: ["roles", "employees", "training", "equipment_roles", "minors_on_tagged_roles", "minimum_wage"],
  budget: ["budget"],
  staffing: ["demand", "priorities", "roles_without_demand"],
  rules: ["provisional_rules"],
};

/** Without these a build has nobody to place or nothing to cover. */
export const BUILD_NEEDS: [string, string][] = [
  ["employees", "your team"],
  ["training", "who can work each role"],
  ["demand", "how many people you need, and when"],
];
