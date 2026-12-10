"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { backend } from "@/lib/backend";

type User = { id: string; email: string; name?: string };
type Store = { id: string; name: string; created_at: string };

// Plain sentences for the errors a store leader can hit; error.message goes to the console.
function say(error: { code?: string; message?: string } | null, fallback: string) {
  if (!error) return null;
  console.error(error);
  const byCode: Record<string, string> = {
    INVALID_EMAIL_OR_PASSWORD: "That email and password don't match an account.",
    USER_ALREADY_EXISTS: "There's already an account with that email. Sign in instead.",
    PASSWORD_TOO_SHORT: "Use a password of at least 8 characters.",
  };
  return (error.code && byCode[error.code]) || fallback;
}

export default function Home() {
  const [user, setUser] = useState<User | null | undefined>(undefined); // undefined = checking
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    backend()
      .auth.getSession()
      .then(({ data }) => setUser((data?.session?.user as User) ?? null))
      .catch(() => setUser(null));
  }, []);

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
    const { data } = await auth.getSession();
    setUser((data?.session?.user as User) ?? null);
  }

  async function signOut() {
    await backend().auth.signOut();
    setUser(null);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col gap-8 px-6 py-16">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Shiftwright</h1>
        <p className="mt-2 text-zinc-600 dark:text-zinc-400">
          The lowest-cost legal schedule for your store, and every decision explained.
        </p>
      </header>

      {user === undefined && <p className="text-zinc-500">Checking sign-in…</p>}

      {user === null && (
        <form onSubmit={submit} className="flex flex-col gap-3">
          {mode === "signUp" && (
            <input name="name" placeholder="Your name" className="rounded border px-3 py-2" />
          )}
          <input name="email" type="email" required placeholder="Email" autoComplete="email"
            className="rounded border px-3 py-2" />
          <input name="password" type="password" required minLength={8} placeholder="Password"
            autoComplete={mode === "signUp" ? "new-password" : "current-password"}
            className="rounded border px-3 py-2" />
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <button disabled={busy} className="rounded bg-zinc-900 px-3 py-2 text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900">
            {busy ? "One moment…" : mode === "signUp" ? "Create account" : "Sign in"}
          </button>
          <button type="button" className="text-sm text-zinc-600 underline"
            onClick={() => { setMode(mode === "signUp" ? "signIn" : "signUp"); setError(null); }}>
            {mode === "signUp" ? "I already have an account" : "New here? Create an account"}
          </button>
        </form>
      )}

      {user && <Stores user={user} onSignOut={signOut} />}
    </main>
  );
}

function Stores({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [stores, setStores] = useState<Store[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0); // bump to reload the list

  useEffect(() => {
    let live = true;
    backend().from("stores").select("id, name, created_at").order("created_at")
      .then(({ data, error }) => {
        if (!live) return;
        if (error) setError(say(error, "Couldn't load your stores. Reload to try again."));
        else setStores(data as Store[]);
      });
    return () => { live = false; };
  }, [version]);

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const name = String(new FormData(formEl).get("name")).trim();
    if (!name) return;
    const { error } = await backend().from("stores").insert({ name });
    if (error) { setError(say(error, "Couldn't add that store. Try again.")); return; }
    formEl.reset();
    setVersion((v) => v + 1);
  }

  // A complete sample store (staff, hours, demand, rules) to try a build with.
  async function addDemo() {
    setError(null);
    const demo = (await import("@/data/demo-store.json")).default;
    const { error } = await backend().from("stores").insert({ name: demo.store.name, config: demo });
    if (error) { setError(say(error, "Couldn't add the demo store. Try again.")); return; }
    setVersion((v) => v + 1);
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p>Signed in as <strong>{user.name || user.email}</strong></p>
        <button onClick={onSignOut} className="text-sm underline">Sign out</button>
      </div>
      <h2 className="text-xl font-semibold">Your stores</h2>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {stores === null && !error && <p className="text-zinc-500">Loading…</p>}
      {stores?.length === 0 && <p className="text-zinc-500">No stores yet. Add the one you run.</p>}
      <ul className="flex flex-col gap-2">
        {stores?.map((s) => (
          <li key={s.id}>
            <Link href={`/stores/${s.id}`}
              className="flex items-center justify-between rounded border px-3 py-2 hover:border-zinc-900 dark:hover:border-zinc-100">
              <span>{s.name}</span>
              <span className="text-sm text-zinc-500">Open →</span>
            </Link>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex gap-2">
        <input name="name" required maxLength={120} placeholder="Store name, e.g. Store #0417 Austin"
          className="flex-1 rounded border px-3 py-2" />
        <button className="rounded bg-zinc-900 px-3 py-2 text-white dark:bg-zinc-100 dark:text-zinc-900">Add</button>
      </form>
      <button type="button" onClick={addDemo} className="self-start text-sm text-zinc-600 underline">
        Add the demo store (Austin, TX)
      </button>
    </section>
  );
}
