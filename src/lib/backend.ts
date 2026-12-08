import { createClient } from "@aws-amplifygen3/backend-client-js";

// One client per page, created on first use. Call it only from browser code (an effect or an
// event handler): on the server it has no session. After sign-in it sends the user's token on
// every from(...) call, so the row-level security policies in migrations/ apply.
let client: ReturnType<typeof createClient> | undefined;

export function backend() {
  if (!client) {
    client = createClient(
      process.env.AMPLIFY_BACKEND_URL!,
      process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!,
    );
  }
  return client;
}
