// Hazard and equipment role tagging, ported from the hackathon (apps/api equipment.py).
//
// This classifies role NAMES only. A role whose name looks like forklift / PIT work, a meat slicer,
// a fryer and so on gets that ROLE_TAGS tag right away, so the law pack's minor_prohibited_roles
// rules apply to it. Which tags a law bans, and at which ages, comes only from the engine's law data.
// "clear" tags (the role's whole name is the job, e.g. "Forklift Operator") are kept without asking;
// looser matches are "auto" until the leader keeps or removes them.

import type { DraftConfig, TagReview } from "./types";

export const PIT_TAG = "powered_industrial_truck";

/** contracts ROLE_TAGS -> friendly names. */
export const ROLE_TAG_LABEL: Record<string, string> = {
  powered_industrial_truck: "Forklift / powered industrial truck",
  meat_slicer: "Meat slicer",
  bakery_machine: "Bakery machine",
  baler_compactor: "Baler / compactor",
  motor_vehicle_driving: "Driving",
  cooking: "Cooking",
  fryer: "Fryer",
  power_saw: "Power saw",
  ladder_scaffold: "Ladder / scaffold",
  alcohol_service: "Alcohol service",
};
export const ROLE_TAGS = Object.keys(ROLE_TAG_LABEL);
export const tagLabel = (t: string) => ROLE_TAG_LABEL[t] ?? t.replace(/_/g, " ");

const PATTERNS: Record<string, string[]> = {
  powered_industrial_truck: [
    "fork ?lifts?", "pit", "p i t", "powered industrial", "industrial truck", "lift trucks?",
    "reach (truck|lift)s?", "(electric|powered|motori[sz]ed|ride on|rider) pallet (jack|truck)s?",
    "pallet (jack|truck) (electric|powered|rider)", "rider jacks?", "walkie (rider|stacker)s?",
    "(electric|powered) stackers?", "order picker (lift|truck)s?", "cherry pickers?", "turret trucks?",
    "hi ?lo", "high ?lo", "tow tractor", "sit down rider", "stand up rider", "clamp trucks?", "swing reach",
  ],
  meat_slicer: ["slicers?", "deli", "butcher", "meat (cutter|room|processing|department|dept)", "charcuterie"],
  bakery_machine: ["bakery", "bakers?", "dough", "mixer operator", "bread"],
  baler_compactor: ["balers?", "compactors?", "box crusher", "cardboard"],
  motor_vehicle_driving: ["drivers?", "delivery driver", "courier", "valet", "shuttle", "chauffeur", "van", "delivery"],
  cooking: [
    "cooks?", "line cook", "chef", "sous", "grill", "griddle", "broiler", "saute", "fry cook", "kitchen lead",
    "pizzaiolo", "taquero", "tortillas?",
  ],
  fryer: ["fry", "fryers?", "fries", "fry cook"],
  power_saw: ["saws?", "lumber", "cut (desk|center|shop)", "millwork", "key cutting"],
  ladder_scaffold: ["ladders?", "scaffold(ing)?", "high bay", "rigger"],
  alcohol_service: [
    "bartenders?", "bar", "barback", "sommelier", "liquor", "wine", "beer", "cocktail", "mixologist", "beverage service",
  ],
};

/** Names that contain a keyword but are a different job. */
const NOT: Record<string, RegExp> = {
  motor_vehicle_driving: /\bdrive (up|thru|through)\b|\bdelivery (receiv|clerk|dock)/,
  cooking: /\bdish|\bprep\b(?! cook)/,
  alcohol_service: /\bbar ?code|\bbarista/,
};

const RX = Object.fromEntries(Object.entries(PATTERNS).map(([t, p]) => [t, new RegExp(`\\b(${p.join("|")})\\b`)]));

const STRONG: Record<string, string[]> = {
  powered_industrial_truck: [
    "fork ?lifts?( (operator|driver)s?)?", "powered industrial truck( operator)?", "reach (truck|lift)( operator)?",
    "order picker", "cherry picker", "lift truck( operator)?", "hi ?lo( driver)?", "pit (operator|driver)",
  ],
  meat_slicer: ["(deli )?slicer( operator)?", "butchers?", "meat cutters?"],
  bakery_machine: ["bakers?", "mixer operators?"],
  baler_compactor: ["baler( operator)?", "compactor( operator)?"],
  motor_vehicle_driving: ["(delivery |truck |van |shuttle )?drivers?", "couriers?", "chauffeurs?", "valets?"],
  cooking: ["(line |prep |grill |fry |fryer |short order |head )?cooks?", "(sous |head |executive )?chefs?", "pizzaiolo", "grill (cook|chef)"],
  fryer: ["fry cooks?", "fryer( operator| cook)?"],
  power_saw: ["saw operators?", "lumber cutters?"],
  ladder_scaffold: ["riggers?", "scaffold(er|ing)"],
  alcohol_service: ["bartenders?", "barbacks?", "sommeliers?", "mixologists?"],
};
const STRONG_RX = Object.fromEntries(Object.entries(STRONG).map(([t, p]) => [t, new RegExp(`^(${p.join("|")})$`)]));

const tnorm = (s: string) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Tags a role's name or id suggests. */
export function tagsFor(roleId: string, name: string): string[] {
  const texts = [tnorm(name), tnorm(roleId)];
  return Object.entries(RX)
    .filter(([tag, rx]) => texts.some((t) => rx.test(t) && !(NOT[tag]?.test(t) ?? false)))
    .map(([tag]) => tag);
}

/** Is the role's whole name an unambiguous job title for `tag` (e.g. "Line Cook", "Bartender")? */
export function clearTag(name: string, tag: string): boolean {
  const n = tnorm(name);
  const rx = STRONG_RX[tag];
  return Boolean(rx && rx.test(n)) && !(NOT[tag]?.test(n) ?? false);
}

export type Tagged = { roleId: string; name: string; tags: string[] };

/**
 * Tag roles not seen before (not in `review`). Returns the new config, the new review state and
 * what was tagged. Never removes a tag; only the leader does that.
 */
export function autoTag(config: DraftConfig, review: TagReview): { config: DraftConfig; review: TagReview; tagged: Tagged[] } {
  const roleTags = { ...config.role_tags };
  const next = { ...review };
  const tagged: Tagged[] = [];
  for (const r of config.roles) {
    if (r.id in review) continue;
    const have = roleTags[r.id] ?? [];
    const fresh = tagsFor(r.id, r.name).filter((t) => !have.includes(t));
    if (!fresh.length) continue;
    roleTags[r.id] = [...have, ...fresh];
    next[r.id] = { status: fresh.every((t) => clearTag(r.name, t)) ? "clear" : "auto", tags: fresh };
    tagged.push({ roleId: r.id, name: r.name, tags: fresh });
  }
  return { config: tagged.length ? { ...config, role_tags: roleTags } : config, review: next, tagged };
}

/** The leader keeps (confirm) or removes (reject) the automatic tags on one role. */
export function decideTags(
  config: DraftConfig,
  review: TagReview,
  roleId: string,
  decision: "confirm" | "reject",
): { config: DraftConfig; review: TagReview } {
  const entry = review[roleId] ?? { status: "auto", tags: config.role_tags[roleId] ?? [] };
  const others = (config.role_tags[roleId] ?? []).filter((t) => !entry.tags.includes(t));
  const tags = decision === "confirm" ? [...others, ...entry.tags] : others;
  const roleTags = { ...config.role_tags };
  if (tags.length) roleTags[roleId] = tags;
  else delete roleTags[roleId];
  return {
    config: { ...config, role_tags: roleTags },
    review: { ...review, [roleId]: { status: decision === "confirm" ? "confirmed" : "rejected", tags: entry.tags } },
  };
}

export const pendingTags = (review: TagReview) => Object.keys(review).filter((r) => review[r].status === "auto");
