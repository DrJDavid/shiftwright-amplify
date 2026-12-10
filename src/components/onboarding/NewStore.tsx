"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SAMPLES, type SampleId } from "@/lib/onboarding/samples";
import { primary } from "./ui";

// /stores/new: try a sample store (a private copy, one click) or set up your own.

export function NewStore() {
  const router = useRouter();
  const [busy, setBusy] = useState<SampleId | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function openSample(id: SampleId) {
    setBusy(id);
    setError(null);
    try {
      const res = await fetch("/api/stores", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sample: id }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.id) throw new Error(body.error ?? "We couldn't make the sample store. Try again.");
      router.push(`/stores/${body.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-8 px-6 py-12">
      <header>
        <Link href="/" className="text-sm text-muted hover:text-ink">
          ← Your stores
        </Link>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Add a store</h1>
      </header>

      <section className="rounded-lg border border-rule bg-panel p-6">
        <h2 className="text-lg font-semibold">Set up my store</h2>
        <p className="mt-1 text-sm text-ink-2">
          Bring your roster, training and corporate forecast as CSV files (or type it in), check what we read, and see what&apos;s missing before
          your first schedule.
        </p>
        <Link href="/stores/new/setup" className={`mt-4 inline-block ${primary}`}>
          Set up my store
        </Link>
      </section>

      <section>
        <h2 className="text-lg font-semibold">Or try a sample store</h2>
        <p className="mt-1 text-sm text-ink-2">A complete store with a team, a week of staffing and rules. You get your own copy to change and build.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {SAMPLES.map((s) => (
            <button
              key={s.id}
              type="button"
              disabled={busy !== null}
              onClick={() => void openSample(s.id)}
              className="rounded-lg border border-rule bg-panel px-4 py-3 text-left hover:border-ink disabled:opacity-50"
            >
              <span className="block font-semibold">
                {s.name} <span className="font-normal text-muted">· {s.place}</span>
              </span>
              <span className="mt-0.5 block text-sm text-ink-2">{busy === s.id ? "Making your copy…" : s.blurb}</span>
            </button>
          ))}
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-gap">
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
