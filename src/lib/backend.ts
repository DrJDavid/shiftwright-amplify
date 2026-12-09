import { createClient } from "@aws-amplifygen3/backend-client-js";

// One client per page, created on first use. Call it only from browser code (an effect or an
// event handler): on the server it has no session. After sign-in it sends the user's token on
// every from(...) call, so the row-level security policies in migrations/ apply.
//
// sessionStore 'cookie': a deployed backend is on another host, so the client runs in token mode
// and would keep the session in localStorage, out of the server's sight. In a first-party cookie
// on this app's host instead, the route handlers in src/app/api read it with createServerAuth
// (src/lib/server/session.ts). Ignored in cookie mode (a backend on this host).
let client: ReturnType<typeof createClient> | undefined;

export function backend() {
  if (!client) {
    client = createClient(
      process.env.AMPLIFY_BACKEND_URL!,
      process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!,
      { auth: { sessionStore: "cookie" } },
    );
  }
  return client;
}
