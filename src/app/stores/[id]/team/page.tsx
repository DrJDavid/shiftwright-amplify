"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { TeamAccess } from "@/components/team/TeamAccess";

// /stores/<id>/team: the leader's team app controls. Standalone for now; it moves into the
// workspace's Team & rules tab when the call-out repair branch (which edits the workspace) merges.

export default function TeamPage(props: { params: Promise<{ id: string }> }) {
  const { id } = use(props.params);
  const [people, setPeople] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/stores/${id}/latest`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? "We couldn't load this store just now.");
        const list = ((body.store?.config?.employees ?? []) as { id: string; name: string }[])
          .map((e) => ({ id: e.id, name: e.name }))
          .sort((a, b) => a.name.localeCompare(b.name));
        setPeople(list);
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);

  return (
    <main className="mx-auto max-w-2xl space-y-4 bg-paper px-4 py-8">
      <Link href={`/stores/${id}`} className="text-sm text-muted">
        ← Back to the store
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">Team app</h1>
      {error && <p className="text-sm text-gap">{error}</p>}
      {!people && !error && <p className="text-sm text-muted">Loading…</p>}
      {people && <TeamAccess storeId={id} people={people} />}
    </main>
  );
}
