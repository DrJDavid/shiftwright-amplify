"use client";

import { useRef, useState } from "react";
import { parseCsv } from "@/lib/onboarding/csv";
import { applyImport, groupProblems, type ImportResult } from "@/lib/onboarding/importers";
import { fieldLabel, missingFields, proposeMapping, TARGETS, type ImportKind, type Mapping } from "@/lib/onboarding/mapping";
import type { DraftConfig } from "@/lib/onboarding/types";
import { ProblemList, primary, secondary, smallInput } from "./ui";

export const KIND_LABEL: Record<ImportKind, { title: string; what: string }> = {
  roster: { title: "Roster", what: "One row per person: ID, name, department, pay, and age or date of birth." },
  training: { title: "Training", what: "Who is trained for which role: an employee ID and a role per row (or several roles in one cell)." },
  forecast: { title: "Corporate forecast", what: "How many people each role needs, by day and time." },
  availability: { title: "Availability", what: "When each person can work, one column per day (ALL, OFF or a time range)." },
};

export type ImportRecord = { file: string; summary: string; problems: string[]; rows: number };

type Props = {
  kind: ImportKind;
  config: DraftConfig;
  done?: ImportRecord;
  /** The import worked: here is the new config and what to tell the leader. */
  onImported: (result: ImportResult, record: ImportRecord) => void;
};

type Loaded = { file: string; columns: string[]; rows: Record<string, string>[]; mapping: Mapping };

/** Upload a CSV, check how its columns map, then import it into the draft. Nothing changes until "Import". */
export function ImportCard({ kind, config, done, onImported }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const label = KIND_LABEL[kind];

  async function pick(f: File) {
    setError(null);
    if (!/\.csv$/i.test(f.name) && f.type !== "text/csv") {
      setError("Choose a .csv file. From Excel, use File → Save As → CSV.");
      return;
    }
    const { columns, rows } = parseCsv(await f.text());
    if (!columns.length) {
      setError("That file looks empty.");
      return;
    }
    setLoaded({ file: f.name, columns, rows, mapping: proposeMapping(kind, columns) });
  }

  function commit() {
    if (!loaded) return;
    try {
      const r = applyImport(kind, config, loaded.mapping, loaded.rows);
      onImported(r, { file: loaded.file, summary: r.summary, problems: groupProblems(r.problems), rows: loaded.rows.length });
      setLoaded(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const missing = loaded ? missingFields(kind, loaded.mapping) : [];
  const options = Object.keys(TARGETS[kind]);
  const usedBy = (field: string) => Object.entries(loaded?.mapping ?? {}).find(([, f]) => f === field)?.[0];

  return (
    <div className="rounded-lg border border-rule p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold">{label.title}</h3>
          <p className="text-sm text-ink-2">{label.what}</p>
          <p className="mt-0.5 text-xs text-muted">
            <a className="underline hover:text-ink" href={`/templates/${kind}-template.csv`} download>
              Blank template
            </a>
            {" · "}
            <a className="underline hover:text-ink" href={`/templates/example-${kind}.csv`} download>
              Example file
            </a>
          </p>
        </div>
        <button type="button" className={secondary} onClick={() => fileRef.current?.click()}>
          {done || loaded ? "Choose another file" : "Choose a CSV file"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void pick(f);
          }}
        />
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm text-gap">
          {error}
        </p>
      )}

      {done && !loaded && (
        <div className="mt-3 space-y-2">
          <p className="text-sm">
            <span className="font-semibold text-pine">✓ {done.file}:</span> {done.summary}
          </p>
          <ProblemList items={done.problems} />
        </div>
      )}

      {loaded && (
        <div className="mt-3 space-y-3">
          <p className="text-sm text-ink-2">
            <span className="font-semibold text-ink">{loaded.file}</span>: {loaded.rows.length} rows. Check what each column holds; nothing
            changes until you import.
          </p>
          <div className="max-h-80 overflow-auto rounded-md border border-rule">
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead className="sticky top-0 bg-panel">
                <tr>
                  <th className="border-b border-rule px-3 py-1.5 text-left text-xs font-semibold text-muted">Column in your file</th>
                  <th className="border-b border-rule px-3 py-1.5 text-left text-xs font-semibold text-muted">First row</th>
                  <th className="border-b border-rule px-3 py-1.5 text-left text-xs font-semibold text-muted">Holds</th>
                </tr>
              </thead>
              <tbody>
                {loaded.columns.map((col) => (
                  <tr key={col}>
                    <td className="border-b border-rule-soft px-3 py-1 font-medium">{col}</td>
                    <td className="max-w-48 truncate border-b border-rule-soft px-3 py-1 text-muted">{loaded.rows[0]?.[col] ?? ""}</td>
                    <td className="border-b border-rule-soft px-3 py-1">
                      <select
                        aria-label={`What ${col} holds`}
                        className={`${smallInput} w-full`}
                        value={loaded.mapping[col] ?? ""}
                        onChange={(e) => {
                          const field = e.target.value || null;
                          setLoaded((l) => {
                            if (!l) return l;
                            // One column per field: picking a field another column had frees that column.
                            const m: Mapping = Object.fromEntries(Object.entries(l.mapping).map(([c, f]) => [c, f === field ? null : f]));
                            m[col] = field;
                            return { ...l, mapping: m };
                          });
                        }}
                      >
                        <option value="">Ignore this column</option>
                        {options.map((f) => (
                          <option key={f} value={f}>
                            {fieldLabel(kind, f)}
                            {usedBy(f) && usedBy(f) !== col ? ` (now: ${usedBy(f)})` : ""}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {missing.length > 0 && (
            <p className="text-sm text-gap">Still needed: {missing.map((m) => m.label.toLowerCase()).join("; ")}. Pick the column that holds it.</p>
          )}
          {kind !== "roster" && !config.employees.length && kind !== "forecast" && (
            <p className="text-sm text-warn">Import the roster first: rows are matched to people by employee ID.</p>
          )}
          <div className="flex gap-2">
            <button type="button" className={primary} disabled={missing.length > 0 || !loaded.rows.length} onClick={commit}>
              Import {loaded.rows.length} rows
            </button>
            <button type="button" className={secondary} onClick={() => setLoaded(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
