"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from "ai";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Markdown } from "./Markdown";
import { RuleCard, type RuleProposal } from "./RuleCard";

// The store assistant (Claude on Bedrock, POST /api/chat). Server tools read and change the store;
// two run here: propose_rule shows a card only the leader's click saves, and build_week starts a build.
// onConfigChanged: the assistant edited the store's setup, so reload it.
// onBuildStarted: the assistant started a week build with this job id, so show its progress.
export type ChatProps = {
  storeId: string;
  onConfigChanged?: () => void;
  onBuildStarted?: (jobId: string) => void;
};

type ToolPart = {
  type: string;
  toolCallId: string;
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
};

const SAVING_TOOLS = new Set(["update_employee", "set_availability", "clear_availability", "log_unmodeled"]);

const TOOL_WORDS: Record<string, [doing: string, done: string]> = {
  get_store_summary: ["Reading the store setup…", "Read the store setup"],
  get_employee: ["Looking them up…", "Looked them up"],
  get_schedule_summary: ["Reading the latest week…", "Read the latest week"],
  explain_gap: ["Checking why it's open…", "Checked the engine's reasons"],
  lookup_law: ["Checking the labor-law dataset…", "Checked the labor-law dataset"],
  update_employee: ["Saving…", "Saved"],
  set_availability: ["Saving availability…", "Saved availability"],
  clear_availability: ["Saving availability…", "Saved availability"],
  log_unmodeled: ["Noting it…", "Noted it in the rulebook"],
  build_week: ["Starting a build…", "Started building the week"],
};

const STARTERS = [
  "Why is there a gap on Friday evening?",
  "Who's working the most hours this week?",
  "Pat Wright can't work Tuesdays anymore.",
  "Nobody should close and then open the next morning.",
];

export function Chat({ storeId, onConfigChanged, onBuildStarted }: ChatProps) {
  const [input, setInput] = useState("");
  const seen = useRef(new Set<string>());
  const end = useRef<HTMLDivElement>(null);

  const { messages, sendMessage, addToolOutput, status, error, stop } = useChat<UIMessage>({
    transport: new DefaultChatTransport({ api: "/api/chat", body: () => ({ storeId }) }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    async onToolCall({ toolCall }) {
      if (toolCall.dynamic || toolCall.toolName !== "build_week") return;
      const res = await fetch(`/api/stores/${storeId}/build`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.jobId) {
        onBuildStarted?.(body.jobId);
        addToolOutput({ tool: "build_week", toolCallId: toolCall.toolCallId, output: { started: true } });
      } else {
        addToolOutput({
          tool: "build_week",
          toolCallId: toolCall.toolCallId,
          state: "output-error",
          errorText: body.error ?? "The build didn't start.",
        });
      }
    },
  });

  // Reload the store once for each tool result that saved something.
  useEffect(() => {
    for (const m of messages) {
      for (const part of m.parts as ToolPart[]) {
        const name = part.type.startsWith("tool-") ? part.type.slice(5) : "";
        if (!SAVING_TOOLS.has(name) || part.state !== "output-available" || seen.current.has(part.toolCallId)) continue;
        seen.current.add(part.toolCallId);
        if ((part.output as { saved?: boolean } | undefined)?.saved) onConfigChanged?.();
      }
    }
    end.current?.scrollIntoView?.({ block: "end" });
  }, [messages, onConfigChanged]);

  const busy = status === "submitted" || status === "streaming";

  function send(text: string) {
    const t = text.trim();
    if (!t || busy) return;
    sendMessage({ text: t });
    setInput("");
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send(input);
  }

  async function decideRule(toolCallId: string, proposal: RuleProposal, level: string) {
    const res = await fetch(`/api/stores/${storeId}/rules`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...proposal, level }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return body.error ?? "That rule couldn't be saved.";
    addToolOutput({
      tool: "propose_rule",
      toolCallId,
      output: body.saved ? { saved: true, strength: body.label } : { saved: false, leader_said: "Not a rule" },
    });
    if (body.saved) onConfigChanged?.();
    return null;
  }

  return (
    <section aria-label="Store assistant" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-sm">
        {messages.length === 0 && (
          <div className="space-y-2 text-zinc-500">
            <p>Ask about the week, or tell me what changed. I&apos;ll update the setup and explain the schedule.</p>
            <div className="flex flex-wrap gap-1.5">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => send(s)}
                  className="rounded-full border border-zinc-300 px-2.5 py-1 text-left text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={m.role === "user" ? "flex justify-end" : ""}>
            <div
              className={
                m.role === "user"
                  ? "max-w-[85%] rounded-lg bg-zinc-900 px-3 py-2 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "space-y-2"
              }
            >
              {(m.parts as ToolPart[]).map((part, i) => {
                if (part.type === "text") {
                  const text = (part as unknown as { text: string }).text;
                  if (m.role === "assistant") return <Markdown key={i} text={text} />;
                  return (
                    <p key={i} className="whitespace-pre-wrap leading-relaxed">
                      {text}
                    </p>
                  );
                }
                if (part.type === "tool-propose_rule") {
                  return (
                    <RuleCard
                      key={part.toolCallId}
                      proposal={part.input as RuleProposal | undefined}
                      state={part.state}
                      output={part.output}
                      onDecide={(level) => decideRule(part.toolCallId, part.input as RuleProposal, level)}
                    />
                  );
                }
                if (part.type.startsWith("tool-")) {
                  const words = TOOL_WORDS[part.type.slice(5)] ?? ["Working…", "Done"];
                  const failed = part.state === "output-error";
                  return (
                    <p key={part.toolCallId} className={`text-xs ${failed ? "text-red-600" : "text-zinc-500"}`}>
                      {failed ? part.errorText : part.state === "output-available" ? `✓ ${words[1]}` : words[0]}
                    </p>
                  );
                }
                return null;
              })}
            </div>
          </div>
        ))}
        {status === "submitted" && <p className="text-xs text-zinc-500">Thinking…</p>}
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {readError(error)}
          </p>
        )}
        <div ref={end} />
      </div>
      <form onSubmit={onSubmit} className="flex gap-2 border-t border-zinc-200 p-3 dark:border-zinc-800">
        <input
          aria-label="Message"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about the week or tell me what changed"
          className="min-w-0 flex-1 rounded border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
        />
        {busy ? (
          <button
            type="button"
            onClick={() => stop()}
            className="rounded border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700"
          >
            Stop
          </button>
        ) : (
          <button
            disabled={!input.trim()}
            className="rounded bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            Send
          </button>
        )}
      </form>
    </section>
  );
}

/** The route answers errors as {error: "plain sentence"}; show that, not the raw JSON. */
function readError(error: Error): string {
  try {
    const parsed = JSON.parse(error.message);
    if (typeof parsed?.error === "string") return parsed.error;
  } catch {}
  return "The assistant couldn't answer just now. Try again.";
}
