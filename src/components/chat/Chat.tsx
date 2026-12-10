"use client";

// The store's chat agent (Bedrock). Owned by the agent work; the workspace only places it.
// onConfigChanged: the agent edited the store's config, so reload it.
// onBuildStarted: the agent started a week build with this job id, so show its progress.
export type ChatProps = {
  storeId: string;
  onConfigChanged?: () => void;
  onBuildStarted?: (jobId: string) => void;
};

export function Chat({ storeId }: ChatProps) {
  return (
    <div className="text-sm text-zinc-500" data-store-id={storeId}>
      The store assistant is coming soon.
    </div>
  );
}
