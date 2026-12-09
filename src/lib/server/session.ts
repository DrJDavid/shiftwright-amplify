import "server-only";

import { cookies } from "next/headers";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAuth } from "@aws-amplifygen3/auth-js/server";

// The signed-in user of the incoming request, for route handlers.
//
// The browser client (src/lib/backend.ts) keeps its session in a cookie on this app's host
// (`sessionStore: 'cookie'`), which createServerAuth reads. The user id comes from getUser(),
// which asks the backend (`GET /auth/get-session`); getSession()'s claims are a client cache and
// are not trusted for that. Data calls go out with the user's own JWT, so row-level security
// applies exactly as it does in the browser.

export type SignedIn = {
  uid: string;
  db: ReturnType<typeof createClient>;
};

export class NotConfigured extends Error {}

export async function signedIn(): Promise<SignedIn | null> {
  const url = process.env.AMPLIFY_BACKEND_URL;
  const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new NotConfigured("AMPLIFY_BACKEND_URL and AMPLIFY_BACKEND_PUBLISHABLE_KEY must be set.");
  }

  const jar = await cookies();
  const auth = createServerAuth({
    baseUrl: `${url}/auth`,
    publishableKey: key,
    cookies: jar,
    // The backend may extend or end the session during a read; keep the browser's copy current.
    setCookies: (list) => {
      for (const c of list) jar.set(c.name, c.value, c.options);
    },
  });

  const { data: userData, error: userError } = await auth.getUser();
  if (userError) console.error("getUser", userError);
  const user = userData.user;
  if (!user) return null;

  const { data: sessionData, error: sessionError } = await auth.getSession();
  if (sessionError) console.error("getSession", sessionError);
  const session = sessionData.session;
  if (!session?.access_token || session.user?.id !== user.id) return null;

  const token = session.access_token;
  const db = createClient(url, key, { webTokenProvider: () => token });
  return { uid: user.id, db };
}
