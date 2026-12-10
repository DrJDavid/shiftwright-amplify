import "server-only";

import { tool } from "ai";
import { z } from "zod";
import type { SignedIn } from "@/lib/server/session";
import { putRequest, readJob } from "@/lib/server/jobs";
import { DAYS, gapReasonWords, span } from "./format";
import { levelOf, RULE_KINDS, STRENGTHS, LEVELS } from "./rules";
import { findPerson, findRole, latestSchedule, loadStore, saveConfig, type Config } from "./store";

// The store assistant's tools. Server tools run here with the caller's own data access (RLS).
// Two tools have no `execute` and run in the browser instead (src/components/chat/Chat.tsx):
//   propose_rule  shows a rule card; only the leader's click saves it (POST /api/stores/[id]/rules)
//   build_week    starts a build the same way the Build button does
// Numbers the assistant states come from these results, never from its own arithmetic.

const dayArg = z.number().int().min(0).max(6).describe("0 = Monday … 6 = Sunday");
const minutesArg = (what: string) => z.number().int().min(0).max(2880).describe(`${what}, minutes after midnight (6am = 360)`);

function roleName(config: Config, id: string) {
  return (config.roles ?? []).find((r: Config) => r.id === id)?.name ?? id;
}
function personName(config: Config, id: string) {
  return (config.employees ?? []).find((p: Config) => p.id === id)?.name ?? id;
}

/** Ask the solver Lambda for something quick (law lookups) and wait for its answer. */
async function quickJob(me: SignedIn, storeId: string, job: Record<string, unknown>, waitS = 25) {
  const jobId = crypto.randomUUID();
  await putRequest(me.uid, jobId, job, storeId);
  const until = Date.now() + waitS * 1000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 1000));
    const files = await readJob(me.uid, jobId);
    const result = files?.result as { ok?: boolean; result?: unknown; error?: string } | null;
    if (result) {
      if (!result.ok) throw new Error(result.error ?? "The engine couldn't answer that.");
      return result.result;
    }
  }
  throw new Error("The engine didn't answer in time. Try again in a moment.");
}

export function storeTools(me: SignedIn, storeId: string) {
  return {
    get_store_summary: tool({
      description:
        "The store as it is set up now: hours, hours budget, roles, every team member (roles they're trained for, hours limits, pay) and the rules. Call before answering questions about setup.",
      inputSchema: z.object({}),
      execute: async () => {
        const { name, config } = await loadStore(me, storeId);
        const s = config.store ?? {};
        return {
          name,
          location: s.jurisdiction,
          week_start: s.week_start,
          hours: (s.hours ?? []).map((h: Config) => `${DAYS[h.day]} ${span(h.open, h.close)}`),
          budget: config.budget,
          roles: (config.roles ?? []).map((r: Config) => ({ id: r.id, name: r.name, min_age: r.min_age || undefined })),
          team: (config.employees ?? []).map((p: Config) => ({
            id: p.id,
            name: p.name,
            roles: (p.trained_role_ids ?? []).map((r: string) => roleName(config, r)),
            hours: `${p.min_hours_week ?? 0}–${p.max_hours_week ?? 40} h/week`,
            wage_per_hour: p.wage_per_hour,
            age: p.age < 18 ? p.age : undefined,
            status: p.status,
          })),
          rules: (config.constraints ?? []).map((c: Config) => ({
            id: c.id,
            kind: c.kind,
            says: c.note || undefined,
            strength: STRENGTHS[levelOf(c.strength, c.weight_dollars)].label,
            status: c.status,
            source: c.source,
          })),
          things_the_engine_cant_model: (config.unmodeled ?? []).map((u: Config) => u.text),
        };
      },
    }),

    get_employee: tool({
      description: "One team member in full: availability windows, hours limits, roles, and their shifts in the latest built week.",
      inputSchema: z.object({ person: z.string().describe("Their name as the leader said it, or their id") }),
      execute: async ({ person }) => {
        const { config } = await loadStore(me, storeId);
        const p = findPerson(config, person);
        const latest = await latestSchedule(me, storeId);
        const shifts = (latest?.schedule.shifts ?? [])
          .filter((sh: Config) => sh.employee_id === p.id)
          .map((sh: Config) => `${DAYS[sh.day]} ${span(sh.start, sh.end)}`);
        return {
          id: p.id,
          name: p.name,
          roles: (p.trained_role_ids ?? []).map((r: string) => roleName(config, r)),
          min_hours_week: p.min_hours_week,
          max_hours_week: p.max_hours_week,
          wage_per_hour: p.wage_per_hour,
          age: p.age,
          availability: (p.availability ?? []).map((a: Config) => ({
            when: a.weekday != null ? DAYS[a.weekday] : a.on_date,
            time: span(a.start, a.end),
            kind: a.kind,
          })),
          this_week: latest ? shifts : "No week has been built yet.",
        };
      },
    }),

    get_schedule_summary: tool({
      description:
        "The latest built week: totals, rule checks, why the engine stopped, the biggest open gaps, and the engine's tradeoffs. Use its numbers exactly; never compute your own.",
      inputSchema: z.object({}),
      execute: async () => {
        const latest = await latestSchedule(me, storeId);
        if (!latest) return { built: false, note: "No week has been built yet." };
        const { config } = await loadStore(me, storeId);
        const sched = latest.schedule;
        const gaps = [...(sched.gaps ?? [])].sort((a: Config, b: Config) => b.penalty_dollars - a.penalty_dollars);
        return {
          built: true,
          built_at: latest.created_at,
          status: sched.status,
          metrics: sched.metrics,
          hard_rule_breaks: latest.validation.hard_count,
          rule_check_passed: latest.validation.passed,
          rule_check_findings: (latest.validation.violations ?? []).slice(0, 10).map((v: Config) => v.message ?? v.code),
          stop_reason: sched.solver_stats?.stop_reason,
          open_gaps: gaps.length,
          biggest_gaps: gaps.slice(0, 12).map((g: Config) => ({
            role: roleName(config, g.role_id),
            role_id: g.role_id,
            day: DAYS[g.day],
            day_index: g.day,
            time: span(g.start, g.end),
            start: g.start,
            missing_people: g.missing_headcount,
          })),
          tradeoffs: sched.solver_stats?.tradeoffs ?? [],
          note: "Building again uses the current setup; the latest build may predate recent changes.",
        };
      },
    }),

    explain_gap: tool({
      description:
        "Why a stretch of a role went uncovered, in the engine's own reasons: one per person trained for the role. Explain gaps only with these reasons.",
      inputSchema: z.object({
        role: z.string().describe("Role name or id"),
        day: dayArg,
        at: minutesArg("A time inside the gap").optional(),
      }),
      execute: async ({ role, day, at }) => {
        const latest = await latestSchedule(me, storeId);
        if (!latest) return { error: "No week has been built yet." };
        const { config } = await loadStore(me, storeId);
        const r = findRole(config, role);
        const gaps = (latest.schedule.gaps ?? []).filter(
          (g: Config) => g.role_id === r.id && g.day === day && (at == null || (g.start <= at && at < g.end)),
        );
        if (!gaps.length) return { found: false, note: `No open gap for ${r.name} on ${DAYS[day]}${at != null ? " at that time" : ""}.` };
        const rules: Config[] = config.constraints ?? [];
        return {
          found: true,
          gaps: gaps.slice(0, 4).map((g: Config) => ({
            time: span(g.start, g.end),
            missing_people: g.missing_headcount,
            why: (g.reasons ?? []).map((why: Config) => {
              const rule = why.constraint_id ? rules.find((c) => c.id === why.constraint_id) : undefined;
              return {
                person: personName(config, why.employee_id),
                reason: gapReasonWords(why.code, rule?.kind, Boolean(why.law_rule_id)),
                rule: why.constraint_id ? rule?.note || why.constraint_id : undefined,
                law_rule_id: why.law_rule_id ?? undefined,
              };
            }),
          })),
        };
      },
    }),

    lookup_law: tool({
      description:
        "The labor-law rules that apply to this store, from Shiftwright's cited dataset (federal, state and city). Call before saying anything about labor law, and cite the rule id.",
      inputSchema: z.object({
        topic: z.string().optional().describe("Optional filter, e.g. 'minor', 'overtime', 'break', 'notice'"),
      }),
      execute: async ({ topic }) => {
        const { config } = await loadStore(me, storeId);
        const pack = (await quickJob(me, storeId, { op: "law", jurisdiction: config.store?.jurisdiction })) as Config;
        const words = topic?.toLowerCase();
        const rules = (pack.rules ?? []).filter(
          (r: Config) => !words || `${r.type} ${r.summary}`.toLowerCase().includes(words),
        );
        return {
          coverage: pack.coverage,
          warnings: pack.warnings,
          rules: rules.slice(0, 25).map((r: Config) => ({
            id: r.id,
            level: r.level,
            type: r.type,
            summary: r.summary,
            source: r.citation?.url,
          })),
        };
      },
    }),

    update_employee: tool({
      description:
        "Change a team member's weekly hours limits or the roles they're trained for, exactly as the leader said. Saved at once.",
      inputSchema: z.object({
        person: z.string(),
        min_hours_week: z.number().min(0).max(80).optional(),
        max_hours_week: z.number().min(0).max(80).optional(),
        add_roles: z.array(z.string()).optional().describe("Role names or ids they're now trained for"),
        remove_roles: z.array(z.string()).optional(),
      }),
      execute: async ({ person, min_hours_week, max_hours_week, add_roles, remove_roles }) => {
        const { config } = await loadStore(me, storeId);
        const p = findPerson(config, person);
        const changed: string[] = [];
        if (min_hours_week != null) {
          p.min_hours_week = min_hours_week;
          changed.push(`at least ${min_hours_week} h/week`);
        }
        if (max_hours_week != null) {
          p.max_hours_week = max_hours_week;
          changed.push(`at most ${max_hours_week} h/week`);
        }
        if ((p.min_hours_week ?? 0) > (p.max_hours_week ?? 40)) {
          return { error: `That would give ${p.name} a minimum above their maximum. Ask which is right.` };
        }
        const trained = new Set<string>(p.trained_role_ids ?? []);
        for (const name of add_roles ?? []) {
          const role = findRole(config, name);
          trained.add(role.id);
          changed.push(`trained for ${role.name}`);
        }
        for (const name of remove_roles ?? []) {
          const role = findRole(config, name);
          trained.delete(role.id);
          changed.push(`no longer on ${role.name}`);
        }
        p.trained_role_ids = [...trained];
        if (!changed.length) return { error: "Nothing to change." };
        await saveConfig(me, storeId, config);
        return { saved: true, person: p.name, changed, note: "Build the week again for this to take effect." };
      },
    }),

    set_availability: tool({
      description:
        "Record when a team member can't work (or would rather not) on a weekday. kind 'unavailable' is never scheduled; 'preferred_off' is avoided when possible. Replaces their earlier entries for those days unless keep_existing.",
      inputSchema: z.object({
        person: z.string(),
        days: z.array(dayArg).min(1),
        start: minutesArg("Start").default(0),
        end: minutesArg("End").default(1440),
        kind: z.enum(["unavailable", "preferred_off"]),
        note: z.string().optional().describe("Their words, e.g. 'school until 3'"),
        keep_existing: z.boolean().optional(),
      }),
      execute: async ({ person, days, start, end, kind, note, keep_existing }) => {
        if (end <= start) return { error: "The end time has to be after the start time." };
        const { config } = await loadStore(me, storeId);
        const p = findPerson(config, person);
        const daySet = new Set(days);
        const kept = (p.availability ?? []).filter((a: Config) => keep_existing || a.weekday == null || !daySet.has(a.weekday));
        const added = days.map((d) => ({
          weekday: d,
          start,
          end,
          kind,
          weight_dollars: kind === "preferred_off" ? STRENGTHS.preference.weight : 0,
          source: "leader",
          note: note ?? "",
        }));
        p.availability = [...kept, ...added];
        await saveConfig(me, storeId, config);
        return {
          saved: true,
          person: p.name,
          recorded: days.map((d) => `${DAYS[d]} ${span(start, end)}: ${kind === "unavailable" ? "can't work" : "would rather not"}`),
          note: "Build the week again for this to take effect.",
        };
      },
    }),

    clear_availability: tool({
      description: "Remove a team member's availability entries for some weekdays (they can work any time those days again).",
      inputSchema: z.object({ person: z.string(), days: z.array(dayArg).min(1) }),
      execute: async ({ person, days }) => {
        const { config } = await loadStore(me, storeId);
        const p = findPerson(config, person);
        const before = (p.availability ?? []).length;
        p.availability = (p.availability ?? []).filter((a: Config) => a.weekday == null || !days.includes(a.weekday));
        await saveConfig(me, storeId, config);
        return { saved: true, person: p.name, removed: before - p.availability.length };
      },
    }),

    log_unmodeled: tool({
      description:
        "Record something the leader said that no rule kind can express, so it shows in the rulebook instead of being lost. Say so in one sentence.",
      inputSchema: z.object({ text: z.string().describe("What they said, in their words"), reason: z.string() }),
      execute: async ({ text, reason }) => {
        const { config } = await loadStore(me, storeId);
        config.unmodeled = [
          ...(config.unmodeled ?? []),
          { id: `note-${crypto.randomUUID().slice(0, 8)}`, text, reason, created_at: new Date().toISOString() },
        ];
        await saveConfig(me, storeId, config);
        return { saved: true };
      },
    }),

    // Browser tools: no execute. The leader's click decides (src/components/chat/Chat.tsx).
    propose_rule: tool({
      description:
        "Show the leader a rule card for a rule they stated. The card shows the strength their words imply; only their click saves it. Name people and roles as they did; the save matches them to the team.",
      inputSchema: z.object({
        kind: z.enum(RULE_KINDS),
        params: z.record(z.string(), z.unknown()).describe("Per kind, e.g. {minutes: 600}; people and roles by name"),
        applies_to: z.array(z.string()).optional().describe("People it covers; omit for everyone"),
        wording: z.string().describe("The leader's exact words for the rule"),
        level: z.enum(LEVELS as [string, ...string[]]).optional().describe("Your reading of their wording"),
        summary: z.string().describe("One plain sentence for the rulebook"),
      }),
    }),

    build_week: tool({
      description:
        "Build the week with the current setup. It takes several minutes; the schedule appears on its own when done. Offer it after changes; don't wait for it.",
      inputSchema: z.object({}),
    }),
  };
}
