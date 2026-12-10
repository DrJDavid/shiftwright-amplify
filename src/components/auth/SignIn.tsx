"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { backend } from "@/lib/backend";

// Sign-in for the team member pages (/join, /me). Same backend calls as the home page.

export type User = { id: string; email: string; name?: string };

/** The signed-in user: undefined while checking, null when signed out. */
export function useUser() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const refresh = useCallback(async () => {
    try {
      const { data } = await backend().auth.getSession();
      setUser((data?.session?.user as User) ?? null);
    } catch {
      setUser(null);
    }
  }, []);
  useEffect(() => {
    // Read once on mount; refresh() also runs after sign-in and sign-out.
    void refresh(); // eslint-disable-line react-hooks/set-state-in-effect
  }, [refresh]);
  const signOut = useCallback(async () => {
    await backend().auth.signOut();
    setUser(null);
  }, []);
  return { user, refresh, signOut };
}

function say(error: { code?: string; message?: string }, fallback: string) {
  console.error(error);
  const byCode: Record<string, string> = {
    INVALID_EMAIL_OR_PASSWORD: "That email and password don't match an account.",
    USER_ALREADY_EXISTS: "There's already an account with that email. Sign in instead.",
    PASSWORD_TOO_SHORT: "Use a password of at least 8 characters.",
  };
  return (error.code && byCode[error.code]) || fallback;
}

export function SignInForm({ onSignedIn, startWith = "signIn" }: { onSignedIn: () => void; startWith?: "signIn" | "signUp" }) {
  const [mode, setMode] = useState<"signIn" | "signUp">(startWith);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    setBusy(true);
    setError(null);
    const auth = backend().auth;
    const result =
      mode === "signUp"
        ? await auth.signUp.email({ email, password, name: String(form.get("name") || email) })
        : await auth.signIn.email({ email, password });
    setBusy(false);
    if (result.error) {
      setError(say(result.error, "Something went wrong signing you in. Try again."));
      return;
    }
    onSignedIn();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {mode === "signUp" && <input name="name" placeholder="Your name" className="rounded border px-3 py-2" />}
      <input name="email" type="email" required placeholder="Email" autoComplete="email" className="rounded border px-3 py-2" />
      <input
        name="password"
        type="password"
        required
        minLength={8}
        placeholder="Password"
        autoComplete={mode === "signUp" ? "new-password" : "current-password"}
        className="rounded border px-3 py-2"
      />
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <button disabled={busy} className="rounded bg-zinc-900 px-3 py-2 text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900">
        {busy ? "One moment…" : mode === "signUp" ? "Create account" : "Sign in"}
      </button>
      <button
        type="button"
        className="text-sm text-zinc-600 underline"
        onClick={() => {
          setMode(mode === "signUp" ? "signIn" : "signUp");
          setError(null);
        }}
      >
        {mode === "signUp" ? "I already have an account" : "New here? Create an account"}
      </button>
    </form>
  );
}
