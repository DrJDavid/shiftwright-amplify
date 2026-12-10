import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { NotConfigured, signedIn } from "@/lib/server/session";
import { JobsNotConnected } from "@/lib/server/jobs";
import { assistantModel, ModelNotConnected } from "@/lib/agent/model";
import { systemPrompt } from "@/lib/agent/prompt";
import { loadStore, StoreMissing } from "@/lib/agent/store";
import { storeTools } from "@/lib/agent/tools";

// POST /api/chat { storeId, messages }: one turn of the store assistant, streamed as UI messages.
// Signed-in only: the model is billed to the account, and every tool acts as the caller (RLS).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MESSAGES = 60; // keep a long chat inside the model's context and the 60 s server limit
const MAX_STEPS = 8; // tool rounds per turn

const fail = (status: number, error: string) =>
  Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function POST(request: Request) {
  let body: { storeId?: unknown; messages?: unknown };
  try {
    body = await request.json();
  } catch {
    return fail(400, "That message didn't arrive in one piece. Try again.");
  }
  const storeId = typeof body.storeId === "string" ? body.storeId : "";
  if (!UUID.test(storeId) || !Array.isArray(body.messages)) return fail(400, "Open a store to chat about it.");

  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again to keep chatting.");
    const { name } = await loadStore(me, storeId);
    const model = assistantModel();
    const messages = (body.messages as UIMessage[]).slice(-MAX_MESSAGES);

    const result = streamText({
      model,
      system: systemPrompt(name),
      messages: await convertToModelMessages(messages),
      tools: storeTools(me, storeId),
      stopWhen: isStepCount(MAX_STEPS),
      maxOutputTokens: 1500,
      onError: ({ error }) => console.error("assistant", error),
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        onError: (error) => {
          if (error instanceof JobsNotConnected) return "The schedule engine isn't connected here yet.";
          return "Something went wrong on my side. Try that again.";
        },
      }),
    });
  } catch (e) {
    if (e instanceof StoreMissing) return fail(404, "We couldn't find that store.");
    if (e instanceof ModelNotConnected || e instanceof NotConfigured) {
      console.error(e.message);
      return fail(503, "The assistant isn't connected in this environment yet.");
    }
    console.error("chat", e);
    return fail(500, "The assistant couldn't answer just now. Try again.");
  }
}
