"use client";

import { useId, type ReactNode } from "react";

// Small building blocks for the setup cards, on the workspace's tokens (globals.css).

export const input =
  "w-full rounded-md border border-rule bg-panel px-2.5 py-1.5 text-sm text-ink placeholder:text-muted focus:border-ink focus:outline-none";
export const smallInput = "rounded border border-rule bg-panel px-1.5 py-0.5 text-sm text-ink focus:border-ink focus:outline-none";
export const primary =
  "rounded-md bg-ink px-4 py-2 text-sm font-semibold text-panel hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40";
export const secondary =
  "rounded-md border border-rule px-3 py-1.5 text-sm font-semibold text-ink hover:border-ink disabled:cursor-not-allowed disabled:opacity-40";
export const linkButton = "text-sm font-semibold text-pine hover:underline";

export function Card({ title, intro, children, aside }: { title: string; intro?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="rounded-lg border border-rule bg-panel p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{title}</h2>
          {intro && <div className="mt-1 text-sm text-ink-2">{intro}</div>}
        </div>
        {aside}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-ink">
        {label}
      </label>
      {children({ id, "aria-describedby": hint || error ? hintId : undefined, "aria-invalid": error ? true : undefined })}
      {(error || hint) && (
        <p id={hintId} className={`mt-1 text-xs ${error ? "text-gap" : "text-muted"}`}>
          {error || hint}
        </p>
      )}
    </div>
  );
}

/** A list of things to check, folded after the first few. */
export function ProblemList({ items, tone = "warn", first = 6 }: { items: string[]; tone?: "warn" | "gap"; first?: number }) {
  if (!items.length) return null;
  const color = tone === "gap" ? "text-gap" : "text-warn";
  const head = items.slice(0, first);
  const rest = items.slice(first);
  return (
    <div className={`rounded-md border border-rule bg-paper px-3 py-2 text-sm ${color}`}>
      <p className="font-semibold">
        {items.length} {items.length === 1 ? "thing" : "things"} to check
      </p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink-2">
        {head.map((p, i) => (
          <li key={i}>{p}</li>
        ))}
      </ul>
      {rest.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs font-semibold">Show {rest.length} more</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink-2">
            {rest.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** "12" -> 12, "" -> null, junk -> NaN (so a field can show it's wrong). */
export const numberOrNull = (s: string) => (s.trim() === "" ? null : Number(s));
