"use client";

import { clock } from "@/lib/workspace/format";
import type { WeekBuild } from "./use-week-build";

/** The build button, with a progress line while a build runs and its error if it failed. */
export function BuildControl({ build, hasSchedule }: { build: WeekBuild; hasSchedule: boolean }) {
  const { phase, active, elapsed, note, start } = build;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <button
        type="button"
        onClick={() => void start()}
        disabled={active}
        className="rounded-md bg-ink px-3 py-1.5 text-sm font-semibold text-panel hover:opacity-90 disabled:opacity-50"
      >
        {active ? "Building…" : hasSchedule ? "Rebuild the week" : "Build the week"}
      </button>
      {active && (
        <span className="text-sm text-ink-2 tabular-nums" aria-live="polite">
          {phase.kind === "starting" ? "Starting…" : `Building for ${clock(elapsed)}`}
        </span>
      )}
      {active && note && <span className="text-sm text-warn">{note}</span>}
      {phase.kind === "failed" && (
        <span role="alert" className="text-sm text-gap">
          {phase.error}
        </span>
      )}
    </div>
  );
}

/** A thin bar and a sentence across the top of the schedule while a build runs. */
export function BuildProgress({ build }: { build: WeekBuild }) {
  if (!build.active) return null;
  return (
    <div className="border-b border-rule bg-pine-wash px-4 py-2 text-sm text-pine-dark">
      <div className="sw-progress relative mb-1.5 h-1 overflow-hidden rounded-full bg-pine/20" aria-hidden />
      <p>
        Building for {clock(build.elapsed)}. The engine keeps going while it finds a better week, up to about ten
        minutes. You can close this tab and come back; the build keeps running.
      </p>
    </div>
  );
}
