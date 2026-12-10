"use client";

import { useState } from "react";
import type { Employee } from "@/lib/contracts";
import { uniqueId } from "@/lib/onboarding/draft";
import { parsePhone, phoneOk } from "@/lib/onboarding/parse";
import type { DraftConfig } from "@/lib/onboarding/types";
import { Card, input, primary, smallInput } from "./ui";

type Props = { config: DraftConfig; onChange: (fn: (c: DraftConfig) => DraftConfig) => void };

const STATUS: Record<Employee["status"], string> = { full_time: "Full time", part_time: "Part time", seasonal: "Seasonal" };
const PLACEHOLDER_PHONE = "+10000000000";

export function TeamStep({ config, onChange }: Props) {
  const [filter, setFilter] = useState("");
  const set = (id: string, patch: Partial<Employee>) =>
    onChange((c) => ({ ...c, employees: c.employees.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
  const people = config.employees.filter((e) => e.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const trainedCount = new Map(config.roles.map((r) => [r.id, config.employees.filter((e) => e.trained_role_ids.includes(r.id)).length]));

  return (
    <div className="space-y-6">
      <Card
        title="Your team"
        intro={
          config.employees.length
            ? `${config.employees.length} people. Fix anything the import got wrong; changes save as you type.`
            : "Import your roster on the Files step, or add people here."
        }
      >
        {config.employees.length > 8 && (
          <input className={input} placeholder="Find a person" aria-label="Find a person" value={filter} onChange={(e) => setFilter(e.target.value)} />
        )}
        {config.employees.length > 0 && (
          <div className="max-h-[28rem] overflow-auto rounded-md border border-rule">
            <table className="w-full min-w-[52rem] border-separate border-spacing-0 text-sm">
              <thead className="sticky top-0 z-10 bg-panel">
                <tr className="text-left text-xs text-muted">
                  {["Name", "Department", "Age", "Status", "Pay / hour", "Hours a week", "Phone", ""].map((h) => (
                    <th key={h} className="border-b border-rule px-2 py-1.5 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {people.map((e) => (
                  <tr key={e.id} className="align-top">
                    <td className="border-b border-rule-soft px-2 py-1">
                      <input aria-label="Name" className={`${smallInput} w-full`} value={e.name} onChange={(ev) => set(e.id, { name: ev.target.value })} />
                      <span className="text-xs text-muted">ID {e.id}</span>
                    </td>
                    <td className="border-b border-rule-soft px-2 py-1">
                      <select aria-label={`${e.name} department`} className={smallInput} value={e.home_department_id} onChange={(ev) => set(e.id, { home_department_id: ev.target.value })}>
                        {config.departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="border-b border-rule-soft px-2 py-1">
                      <input
                        aria-label={`${e.name} age`}
                        type="number"
                        min={14}
                        max={99}
                        className={`${smallInput} w-16 ${e.age < 14 || e.age > 90 ? "border-gap" : ""}`}
                        value={e.age}
                        onChange={(ev) => set(e.id, { age: Math.trunc(Number(ev.target.value) || 0) })}
                      />
                      {e.age < 18 && e.age >= 14 && <span className="block text-xs text-warn">Minor</span>}
                    </td>
                    <td className="border-b border-rule-soft px-2 py-1">
                      <select aria-label={`${e.name} status`} className={smallInput} value={e.status} onChange={(ev) => set(e.id, { status: ev.target.value as Employee["status"] })}>
                        {Object.entries(STATUS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="border-b border-rule-soft px-2 py-1">
                      <input
                        aria-label={`${e.name} pay per hour`}
                        type="number"
                        min={0}
                        step="0.25"
                        className={`${smallInput} w-20`}
                        value={e.wage_per_hour}
                        onChange={(ev) => set(e.id, { wage_per_hour: Number(ev.target.value) || 0 })}
                      />
                    </td>
                    <td className="border-b border-rule-soft px-2 py-1 whitespace-nowrap">
                      <input
                        aria-label={`${e.name} minimum hours`}
                        type="number"
                        min={0}
                        className={`${smallInput} w-14`}
                        value={e.min_hours_week ?? 0}
                        onChange={(ev) => set(e.id, { min_hours_week: Math.max(0, Number(ev.target.value) || 0) })}
                      />
                      <span className="px-1 text-muted">to</span>
                      <input
                        aria-label={`${e.name} maximum hours`}
                        type="number"
                        min={0}
                        className={`${smallInput} w-14`}
                        value={e.max_hours_week ?? 40}
                        onChange={(ev) => set(e.id, { max_hours_week: Math.max(0, Number(ev.target.value) || 0) })}
                      />
                    </td>
                    <td className="border-b border-rule-soft px-2 py-1">
                      <PhoneInput
                        name={e.name}
                        value={e.phone === PLACEHOLDER_PHONE ? "" : e.phone}
                        onSave={(p) => set(e.id, { phone: p || PLACEHOLDER_PHONE })}
                      />
                    </td>
                    <td className="border-b border-rule-soft px-2 py-1 text-right">
                      <button
                        type="button"
                        aria-label={`Remove ${e.name}`}
                        className="text-muted hover:text-gap"
                        onClick={() => onChange((c) => ({ ...c, employees: c.employees.filter((x) => x.id !== e.id) }))}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <AddPerson config={config} onChange={onChange} />
      </Card>

      {config.employees.length > 0 && config.roles.length > 0 && (
        <Card title="Who is trained for what" intro="The schedule only puts people in roles they're trained for.">
          <div className="max-h-[32rem] overflow-auto rounded-md border border-rule">
            <table className="border-separate border-spacing-0 text-xs">
              <thead className="sticky top-0 z-10 bg-panel">
                <tr>
                  <th className="sticky left-0 z-20 bg-panel" />
                  {config.roles.map((r) => (
                    <th key={r.id} className="h-28 border-b border-rule px-1 align-bottom font-medium text-ink-2" title={r.name}>
                      <span className="inline-block max-h-28 rotate-180 truncate [writing-mode:vertical-rl]">{r.name}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {people.map((e) => (
                  <tr key={e.id} className="hover:bg-paper">
                    <th scope="row" className="sticky left-0 max-w-40 truncate border-b border-rule-soft bg-panel px-2 py-0.5 text-left font-normal">
                      {e.name}
                    </th>
                    {config.roles.map((r) => (
                      <td key={r.id} className="border-b border-rule-soft px-1 text-center">
                        <input
                          type="checkbox"
                          aria-label={`${e.name} trained for ${r.name}`}
                          checked={e.trained_role_ids.includes(r.id)}
                          onChange={(ev) =>
                            set(e.id, {
                              trained_role_ids: ev.target.checked ? [...e.trained_role_ids, r.id] : e.trained_role_ids.filter((x) => x !== r.id),
                            })
                          }
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th className="sticky left-0 bg-panel px-2 py-1 text-left font-semibold text-muted">Trained</th>
                  {config.roles.map((r) => (
                    <td key={r.id} className={`px-1 text-center font-semibold ${trainedCount.get(r.id) ? "text-ink-2" : "text-gap"}`}>
                      {trainedCount.get(r.id)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

function PhoneInput({ name, value, onSave }: { name: string; value: string; onSave: (e164: string) => void }) {
  const [text, setText] = useState(value);
  const bad = text.trim() !== "" && !phoneOk(text);
  return (
    <>
      <input
        aria-label={`${name} phone`}
        className={`${smallInput} w-32 ${bad ? "border-gap" : ""}`}
        placeholder="Add a phone"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => onSave(text.trim() ? parsePhone(text) : "")}
      />
      {bad && <span className="block text-xs text-gap">10 digits, with area code</span>}
    </>
  );
}

function AddPerson({ config, onChange }: Props) {
  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [dept, setDept] = useState("");
  const [pay, setPay] = useState("");
  const [status, setStatus] = useState<Employee["status"]>("part_time");
  const department = dept || config.departments[0]?.id || "";
  const ok = name.trim() && Number(age) >= 14 && Number(pay) > 0 && department;

  if (!config.departments.length) return <p className="text-sm text-muted">Add a department on the Roles step before adding people by hand.</p>;
  return (
    <form
      className="flex flex-wrap items-end gap-2 rounded-md bg-paper p-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        onChange((c) => ({
          ...c,
          employees: [
            ...c.employees,
            {
              id: uniqueId(c.employees.map((x) => x.id), `p_${name}`),
              name: name.trim(),
              phone: PLACEHOLDER_PHONE,
              age: Math.trunc(Number(age)),
              home_department_id: department,
              trained_role_ids: [],
              status,
              wage_per_hour: Number(pay),
              min_hours_week: 0,
              max_hours_week: 40,
              availability: [],
              hire_date: c.store.week_start,
            },
          ],
        }));
        setName("");
        setAge("");
        setPay("");
      }}
    >
      <span className="w-full font-semibold">Add a person</span>
      <input aria-label="Name" className={`${smallInput} w-44`} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
      <input aria-label="Age" className={`${smallInput} w-16`} type="number" min={14} placeholder="Age" value={age} onChange={(e) => setAge(e.target.value)} />
      <select aria-label="Department" className={smallInput} value={department} onChange={(e) => setDept(e.target.value)}>
        {config.departments.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
      <select aria-label="Status" className={smallInput} value={status} onChange={(e) => setStatus(e.target.value as Employee["status"])}>
        {Object.entries(STATUS).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <input aria-label="Pay per hour" className={`${smallInput} w-24`} type="number" min={0} step="0.25" placeholder="Pay / hour" value={pay} onChange={(e) => setPay(e.target.value)} />
      <button type="submit" className={`${primary} py-1`} disabled={!ok}>
        Add
      </button>
    </form>
  );
}
