"use client";

import { useState } from "react";
import type { Role } from "@/lib/contracts";
import { uniqueId } from "@/lib/onboarding/draft";
import { decideTags, ROLE_TAGS, tagLabel } from "@/lib/onboarding/equipment";
import { LEVELS, levelOf, PRIORITY_LEVELS, type Level } from "@/lib/onboarding/priorities";
import type { DraftConfig, DraftMeta } from "@/lib/onboarding/types";
import { Card, input, secondary, smallInput } from "./ui";

type Props = {
  config: DraftConfig;
  meta: DraftMeta;
  onChange: (fn: (c: DraftConfig) => DraftConfig) => void;
  onMeta: (fn: (m: DraftMeta) => DraftMeta) => void;
  onBoth: (fn: (c: DraftConfig, m: DraftMeta) => [DraftConfig, DraftMeta]) => void;
};

/** Remove a role everywhere it's used. */
function withoutRole(c: DraftConfig, id: string): DraftConfig {
  const tags = { ...c.role_tags };
  delete tags[id];
  return {
    ...c,
    roles: c.roles.filter((r) => r.id !== id),
    role_tags: tags,
    employees: c.employees.map((e) => ({ ...e, trained_role_ids: e.trained_role_ids.filter((r) => r !== id) })),
    demand: c.demand.filter((d) => d.role_id !== id),
  };
}

export function RolesStep({ config, meta, onChange, onMeta, onBoth }: Props) {
  const [newDept, setNewDept] = useState("");
  const [adding, setAdding] = useState<Record<string, string>>({});
  const setRole = (id: string, patch: Partial<Role>) =>
    onChange((c) => ({ ...c, roles: c.roles.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
  const setTags = (id: string, tags: string[]) =>
    onChange((c) => {
      const rt = { ...c.role_tags };
      if (tags.length) rt[id] = tags;
      else delete rt[id];
      return { ...c, role_tags: rt };
    });
  const pending = Object.entries(meta.review).filter(([id, v]) => v.status === "auto" && config.roles.some((r) => r.id === id));
  const roleName = (id: string) => config.roles.find((r) => r.id === id)?.name ?? id;
  const minorsOn = (id: string) => config.employees.filter((e) => e.age < 18 && e.trained_role_ids.includes(id));

  function addRole(departmentId: string) {
    const name = (adding[departmentId] ?? "").trim();
    if (!name) return;
    onChange((c) => ({
      ...c,
      roles: [
        ...c.roles,
        { id: uniqueId(c.roles.map((r) => r.id), name), department_id: departmentId, name, min_age: 0, gap_penalty_per_hour: PRIORITY_LEVELS.important.value, description: "", tipped: false },
      ],
    }));
    setAdding((a) => ({ ...a, [departmentId]: "" }));
  }

  return (
    <Card
      title="Departments and roles"
      intro="Priority decides what stays covered when you're short on hours or people: Nice to have goes first, Must cover goes last."
    >
      {pending.length > 0 && (
        <div className="rounded-md border border-warn/40 bg-warn-wash p-3">
          <p className="text-sm font-semibold text-warn">Check the equipment tags</p>
          <p className="mt-0.5 text-sm text-ink-2">
            We tagged these roles from their names, so the labor-law rules about minors and that equipment apply to them. Keep a tag if the
            role uses that equipment.
          </p>
          <ul className="mt-2 space-y-2">
            {pending.map(([id, v]) => {
              const minors = minorsOn(id);
              return (
                <li key={id} className="flex flex-wrap items-center gap-2 rounded-md bg-panel px-3 py-2 text-sm">
                  <span className="font-semibold">{roleName(id)}</span>
                  <span className="text-ink-2">{v.tags.map(tagLabel).join(", ")}</span>
                  {minors.length > 0 && (
                    <span className="text-warn">Under 18 and trained here: {minors.map((e) => `${e.name} (${e.age})`).join(", ")}</span>
                  )}
                  <span className="ml-auto flex gap-2">
                    <button type="button" className={secondary} onClick={() => onBoth((c, m) => {
                      const r = decideTags(c, m.review, id, "confirm");
                      return [r.config, { ...m, review: r.review }];
                    })}>
                      Keep
                    </button>
                    <button type="button" className={secondary} onClick={() => onBoth((c, m) => {
                      const r = decideTags(c, m.review, id, "reject");
                      return [r.config, { ...m, review: r.review }];
                    })}>
                      Remove
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {config.departments.length === 0 && (
        <p className="text-sm text-muted">No departments yet. Import your roster (it names them), or add one below.</p>
      )}

      {config.departments.map((d) => {
        const roles = config.roles.filter((r) => r.department_id === d.id);
        return (
          <div key={d.id} className="rounded-md border border-rule">
            <div className="flex items-center gap-2 border-b border-rule-soft bg-paper px-3 py-1.5">
              <input
                aria-label="Department name"
                className="flex-1 bg-transparent text-sm font-semibold focus:outline-none"
                value={d.name}
                onChange={(e) => onChange((c) => ({ ...c, departments: c.departments.map((x) => (x.id === d.id ? { ...x, name: e.target.value } : x)) }))}
              />
              {roles.length === 0 && !config.employees.some((e) => e.home_department_id === d.id) && (
                <button type="button" className="text-xs text-muted hover:text-gap" onClick={() => onChange((c) => ({ ...c, departments: c.departments.filter((x) => x.id !== d.id) }))}>
                  Remove
                </button>
              )}
            </div>
            <div className="divide-y divide-rule-soft">
              {roles.map((r) => {
                const level = levelOf(r.gap_penalty_per_hour);
                const auto = meta.autoPriority.includes(r.id);
                const tags = config.role_tags[r.id] ?? [];
                return (
                  <div key={r.id} className="grid items-center gap-2 px-3 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_9rem_6rem_auto_auto]">
                    <input aria-label="Role name" className={input} value={r.name} onChange={(e) => setRole(r.id, { name: e.target.value })} />
                    <div>
                      <select
                        aria-label={`${r.name} priority`}
                        className={`${input} py-1`}
                        value={level ?? "custom"}
                        onChange={(e) => {
                          if (e.target.value === "custom") return;
                          setRole(r.id, { gap_penalty_per_hour: PRIORITY_LEVELS[e.target.value as Level].value });
                          onMeta((m) => ({ ...m, autoPriority: m.autoPriority.filter((x) => x !== r.id) }));
                        }}
                      >
                        {LEVELS.map((l) => (
                          <option key={l} value={l}>
                            {PRIORITY_LEVELS[l].label}
                          </option>
                        ))}
                        {!level && <option value="custom">{r.gap_penalty_per_hour > 0 ? "As set" : "Pick…"}</option>}
                      </select>
                      {auto && <span className="text-xs text-muted">Default, check it</span>}
                    </div>
                    <select
                      aria-label={`${r.name} minimum age`}
                      className={`${input} py-1`}
                      value={r.min_age ?? 0}
                      onChange={(e) => setRole(r.id, { min_age: Number(e.target.value) })}
                    >
                      {[0, 16, 18, 21].includes(r.min_age ?? 0) ? null : <option value={r.min_age}>{r.min_age}+</option>}
                      <option value={0}>Any age</option>
                      <option value={16}>16+</option>
                      <option value={18}>18+</option>
                      <option value={21}>21+</option>
                    </select>
                    <details className="relative">
                      <summary className={`${smallInput} cursor-pointer list-none text-xs`}>
                        {tags.length ? `Equipment: ${tags.map(tagLabel).join(", ")}` : "Equipment: none"}
                      </summary>
                      <div className="absolute right-0 z-10 mt-1 w-64 space-y-1 rounded-md border border-rule bg-panel p-2 shadow-lg">
                        <p className="text-xs text-muted">Labor law limits some of this work for minors. Tick what this role uses.</p>
                        {ROLE_TAGS.map((t) => (
                          <label key={t} className="flex items-center gap-2 text-xs">
                            <input
                              type="checkbox"
                              checked={tags.includes(t)}
                              onChange={(e) => setTags(r.id, e.target.checked ? [...tags, t] : tags.filter((x) => x !== t))}
                            />
                            {tagLabel(t)}
                          </label>
                        ))}
                        <label className="flex items-center gap-2 border-t border-rule-soft pt-1 text-xs">
                          <input type="checkbox" checked={Boolean(r.tipped)} onChange={(e) => setRole(r.id, { tipped: e.target.checked })} />
                          Tips are a regular part of pay
                        </label>
                      </div>
                    </details>
                    <button
                      type="button"
                      aria-label={`Remove ${r.name}`}
                      className="justify-self-end text-muted hover:text-gap"
                      onClick={() => {
                        const used = config.employees.filter((e) => e.trained_role_ids.includes(r.id)).length + config.demand.filter((x) => x.role_id === r.id).length;
                        if (used && !window.confirm(`Remove ${r.name}? It also comes off ${used} training and staffing records.`)) return;
                        onChange((c) => withoutRole(c, r.id));
                      }}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
              <div className="flex gap-2 px-3 py-2">
                <input
                  aria-label={`New role in ${d.name}`}
                  className={input}
                  placeholder="New role, e.g. Cashier"
                  value={adding[d.id] ?? ""}
                  onChange={(e) => setAdding((a) => ({ ...a, [d.id]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addRole(d.id);
                    }
                  }}
                />
                <button type="button" className={secondary} onClick={() => addRole(d.id)}>
                  Add role
                </button>
              </div>
            </div>
          </div>
        );
      })}

      <div className="flex gap-2">
        <input className={input} placeholder="New department" value={newDept} onChange={(e) => setNewDept(e.target.value)} />
        <button
          type="button"
          className={secondary}
          onClick={() => {
            const name = newDept.trim();
            if (!name) return;
            onChange((c) => ({ ...c, departments: [...c.departments, { id: uniqueId(c.departments.map((x) => x.id), name), name }] }));
            setNewDept("");
          }}
        >
          Add department
        </button>
      </div>
    </Card>
  );
}
