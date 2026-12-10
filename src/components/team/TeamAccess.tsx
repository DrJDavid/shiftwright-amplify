"use client";

import { useCallback, useEffect, useState } from "react";
import { describeRequest, type RequestKind } from "@/lib/team/requests";

// The leader's side of the team app: post the built week to the team, decide requests, and
// invite team members (one join link per person). GET /api/stores/<id>/team.

type TeamState = {
  members: { employee_id: string; user_id: string; created_at: string }[];
  invites: { id: string; employee_id: string; created_at: string; expires_at: string }[];
  published: { published_at: string; week_start: string; source_job_id: string | null } | null;
  latest_job_id: string | null;
  requests: {
    id: string;
    employee_id: string;
    kind: RequestKind;
    details: unknown;
    note: string | null;
    state: string;
    decided_note: string | null;
    created_at: string;
  }[];
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function TeamAccess({
  storeId,
  people,
  onConfigChanged,
}: {
  storeId: string;
  people: { id: string; name: string }[];
  onConfigChanged?: () => void;
}) {
  const [state, setState] = useState<TeamState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const res = await fetch(`/api/stores/${storeId}/team`, { cache: "no-store" });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return setError(body.error ?? "We couldn't load the team just now.");
    setState(body as TeamState);
  }, [storeId]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect
  }, [load]);

  async function call(key: string, url: string, init: RequestInit) {
    setBusy(key);
    setError(null);
    const res = await fetch(url, { ...init, headers: { "content-type": "application/json" } });
    const body = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) {
      setError(body.error ?? "That didn't work just now. Try again.");
      return null;
    }
    return body;
  }

  const name = (id: string) => people.find((p) => p.id === id)?.name ?? id;
  const posted = state?.published;
  const upToDate = posted && state?.latest_job_id && posted.source_job_id === state.latest_job_id;
  const pending = state?.requests.filter((r) => r.state === "pending") ?? [];
  const decided = state?.requests.filter((r) => r.state !== "pending").slice(0, 10) ?? [];

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert" className="text-sm text-gap">
          {error}
        </p>
      )}

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Posted to the team</h3>
        <p className="text-sm text-ink-2">
          {!posted
            ? "Nothing posted yet. Team members see the week once you post it."
            : upToDate
              ? `The latest week is posted (${when(posted.published_at)}).`
              : `Posted ${when(posted.published_at)}, but there's a newer build the team hasn't seen.`}
        </p>
        <button
          type="button"
          disabled={busy === "publish" || !state?.latest_job_id || Boolean(upToDate)}
          onClick={async () => {
            if (await call("publish", `/api/stores/${storeId}/publish`, { method: "POST" })) await load();
          }}
          className="rounded bg-pine px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy === "publish" ? "Posting…" : "Post this week to the team"}
        </button>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Requests {pending.length > 0 && <span className="text-gap">· {pending.length} waiting</span>}</h3>
        {pending.length === 0 && <p className="text-sm text-muted">No requests waiting.</p>}
        {pending.map((r) => (
          <div key={r.id} className="rounded-lg border border-rule bg-panel px-3 py-2 text-sm">
            <p>
              <span className="font-semibold">{name(r.employee_id)}</span>: {describeRequest(r.kind, r.details)}
            </p>
            {r.note && <p className="text-ink-2">“{r.note}”</p>}
            <div className="mt-2 flex gap-2">
              {(["approve", "decline"] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={busy === r.id}
                  onClick={async () => {
                    const out = await call(r.id, `/api/stores/${storeId}/requests/${r.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({ decision: d }),
                    });
                    if (out?.config_changed) onConfigChanged?.();
                    if (out) await load();
                  }}
                  className={
                    d === "approve"
                      ? "rounded bg-pine px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50"
                      : "rounded border border-rule px-2.5 py-1 text-xs disabled:opacity-50"
                  }
                >
                  {d === "approve" ? "Approve" : "Decline"}
                </button>
              ))}
            </div>
          </div>
        ))}
        {decided.length > 0 && (
          <ul className="space-y-0.5 text-xs text-muted">
            {decided.map((r) => (
              <li key={r.id}>
                {name(r.employee_id)}: {describeRequest(r.kind, r.details)} · {r.state}
              </li>
            ))}
          </ul>
        )}
        {pending.length > 0 && <p className="text-xs text-muted">Approved requests go into the setup; rebuild the week to use them.</p>}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">
          Team app <span className="font-normal text-muted">· {state?.members.length ?? 0} of {people.length} joined</span>
        </h3>
        <ul className="divide-y divide-rule-soft rounded-lg border border-rule bg-panel text-sm">
          {people.map((p) => {
            const joined = state?.members.find((m) => m.employee_id === p.id);
            const invite = state?.invites.find((i) => i.employee_id === p.id);
            const link = links[p.id];
            return (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                <span>{p.name}</span>
                {joined ? (
                  <span className="text-xs text-pine">Joined</span>
                ) : link ? (
                  <button type="button" onClick={() => navigator.clipboard?.writeText(link)} className="max-w-full truncate text-xs underline" title={link}>
                    Copy join link
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy === p.id}
                    onClick={async () => {
                      const out = await call(p.id, `/api/stores/${storeId}/invites`, {
                        method: "POST",
                        body: JSON.stringify({ employee_id: p.id }),
                      });
                      if (out?.link) {
                        setLinks((l) => ({ ...l, [p.id]: out.link }));
                        navigator.clipboard?.writeText(out.link).catch(() => {});
                        await load();
                      }
                    }}
                    className="text-xs underline disabled:opacity-50"
                  >
                    {invite ? "New invite link" : "Invite"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted">A join link works once and expires in 14 days. Making a new one cancels the old one.</p>
      </section>
    </div>
  );
}
