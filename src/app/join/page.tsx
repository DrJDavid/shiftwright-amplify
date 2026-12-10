"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { SignInForm, useUser } from "@/components/auth/SignIn";

// /join?code=…: a team member opens the link their store leader sent, signs in or creates an
// account, and is linked to their place on the team (POST /api/join). Then on to /me.

export default function JoinPage() {
  return (
    <Suspense fallback={null}>
      <Join />
    </Suspense>
  );
}

function Join() {
  const code = useSearchParams().get("code") ?? "";
  const router = useRouter();
  const { user, refresh } = useUser();
  const [error, setError] = useState<string | null>(null);
  const tried = useRef(false);

  useEffect(() => {
    if (!user || !code || tried.current) return;
    tried.current = true;
    (async () => {
      const res = await fetch("/api/join", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "We couldn't add you to the team just now. Try again.");
        return;
      }
      router.replace("/me?joined=1");
    })();
  }, [user, code, router]);

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col gap-6 px-5 py-12">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Join your team on Shiftwright</h1>
        <p className="mt-2 text-sm text-muted">See your shifts, why you have them, and ask for time off.</p>
      </header>
      {!code && <p className="text-sm text-gap">This link is missing its invite code. Ask your store leader to send it again.</p>}
      {code && user === undefined && <p className="text-sm text-muted">Checking sign-in…</p>}
      {code && user === null && (
        <>
          <p className="text-sm">Create an account (or sign in) to accept the invite.</p>
          <SignInForm startWith="signUp" onSignedIn={refresh} />
        </>
      )}
      {code && user && !error && <p className="text-sm text-muted">Adding you to the team…</p>}
      {error && (
        <div className="space-y-3">
          <p role="alert" className="text-sm text-gap">
            {error}
          </p>
          <Link href="/me" className="text-sm underline">
            Go to my schedule
          </Link>
        </div>
      )}
    </main>
  );
}
