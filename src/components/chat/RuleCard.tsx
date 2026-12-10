"use client";

import { useState } from "react";
import { LEVELS, STRENGTHS, suggestLevel } from "@/lib/agent/rules";

// A rule the assistant heard, shown for the leader to decide. The strength their words imply is
// preselected; nothing is saved until they press Save (POST /api/stores/[id]/rules).

export type RuleProposal = {
  kind: string;
  params: Record<string, unknown>;
  applies_to?: string[];
  wording: string;
  level?: string;
  summary: string;
};

type Props = {
  proposal: RuleProposal | undefined;
  state: string;
  output: unknown;
  /** Saves the choice; resolves to an error sentence, or null when it worked. */
  onDecide: (level: string) => Promise<string | null>;
};

const CHOICES = [...LEVELS.map((l) => ({ id: l, label: STRENGTHS[l].label })), { id: "not_a_rule", label: "Not a rule" }];

export function RuleCard({ proposal, state, output, onDecide }: Props) {
  const suggested = proposal ? suggestLevel(proposal.level, proposal.wording) : null;
  const [choice, setChoice] = useState<string | null>(suggested);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!proposal || state === "input-streaming") {
    return <p className="text-xs text-zinc-500">Writing up a rule…</p>;
  }

  const decided = output as { saved?: boolean; strength?: string } | undefined;
  const done = state === "output-available";

  async function save() {
    if (!choice) return;
    setBusy(true);
    setError(await onDecide(choice));
    setBusy(false);
  }

  return (
    <div className="rounded-lg border border-zinc-300 p-3 dark:border-zinc-700">
      <p className="text-xs uppercase tracking-wide text-zinc-500">New rule</p>
      <p className="mt-1 font-medium">{proposal.summary}</p>
      <p className="mt-1 text-xs text-zinc-500">You said: &ldquo;{proposal.wording}&rdquo;</p>
      {done ? (
        <p className="mt-2 text-sm">{decided?.saved ? `Saved as ${decided.strength}.` : "Left out: not a rule."}</p>
      ) : (
        <>
          <fieldset className="mt-2 flex flex-wrap gap-1.5" aria-label="How strong is this rule?">
            {CHOICES.map((c) => (
              <label
                key={c.id}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs ${
                  choice === c.id
                    ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                    : "border-zinc-300 dark:border-zinc-700"
                }`}
              >
                <input type="radio" name={`rule-${proposal.summary}`} className="sr-only" checked={choice === c.id} onChange={() => setChoice(c.id)} />
                {c.label}
              </label>
            ))}
          </fieldset>
          <button
            type="button"
            onClick={save}
            disabled={!choice || busy}
            className="mt-2 rounded bg-zinc-900 px-3 py-1.5 text-sm text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {busy ? "Saving…" : "Save"}
          </button>
          {error && (
            <p role="alert" className="mt-1 text-sm text-red-600">
              {error}
            </p>
          )}
        </>
      )}
    </div>
  );
}
