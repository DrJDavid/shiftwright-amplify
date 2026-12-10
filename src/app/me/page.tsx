"use client";

import { useCallback, useEffect, useState } from "react";
import { SignInForm, useUser } from "@/components/auth/SignIn";
import { MyWeek, type MyTeam } from "@/components/team/MyWeek";

// /me: the team member's phone-sized home. Their posted week and requests, per store they've
// joined (GET /api/me).

export default function MePage() {
  const { user, refresh, signOut } = useUser();
  const [teams, setTeams] = useState<MyTeam[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/me", { cache: "no-store" });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(body.error ?? "We couldn't load your schedule just now. Try again.");
      return;
    }
    setError(null);
    setTeams(body.teams as MyTeam[]);
  }, []);

  useEffect(() => {
    if (user) void load(); // eslint-disable-line react-hooks/set-state-in-effect
  }, [user, load]);

  return (
    <main className="mx-auto min-h-screen max-w-md bg-paper px-4 py-8">
      {user === undefined && <p className="text-sm text-muted">Checking sign-in…</p>}
      {user === null && (
        <div className="space-y-4">
          <h1 className="text-2xl font-semibold tracking-tight">Your schedule</h1>
          <SignInForm onSignedIn={refresh} />
        </div>
      )}
      {user && (
        <div className="space-y-8">
          {error && (
            <p role="alert" className="text-sm text-gap">
              {error}
            </p>
          )}
          {teams === null && !error && <p className="text-sm text-muted">Loading your week…</p>}
          {teams?.length === 0 && (
            <p className="text-sm text-muted">You&apos;re not on a store team yet. Open the invite link your store leader sent you.</p>
          )}
          {teams?.map((t) => <MyWeek key={t.store_id} team={t} onChanged={load} />)}
          <button type="button" onClick={signOut} className="text-xs text-muted underline">
            Sign out
          </button>
        </div>
      )}
    </main>
  );
}
