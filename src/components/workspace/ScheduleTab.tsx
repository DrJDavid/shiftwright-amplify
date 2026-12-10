"use client";

import type { Gap, Schedule, StoreConfig, ValidationReport } from "@/lib/contracts";
import { BuildControl, BuildProgress } from "@/components/build/BuildControl";
import type { WeekBuild } from "@/components/build/use-week-build";
import { ScheduleGrid } from "./ScheduleGrid";
import { ScheduleStats } from "./ScheduleStats";

type Props = {
  config: StoreConfig;
  schedule: Schedule | null;
  validation: ValidationReport | null;
  build: { started_at: string; finished_at: string | null } | null;
  weekBuild: WeekBuild;
  colors: Map<string, string>;
  onGapClick: (g: Gap) => void;
  onDayClick: (day: number) => void;
};

export function ScheduleTab({ config, schedule, validation, build, weekBuild, colors, onGapClick, onDayClick }: Props) {
  if (!schedule) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <BuildProgress build={weekBuild} />
        <div className="flex flex-1 items-center justify-center p-8">
          <div className="max-w-md">
            <h2 className="text-xl font-semibold">No schedule for this week yet</h2>
            <p className="mt-2 text-ink-2">
              Build the week and the engine lays out every shift at the lowest cost it can find within your rules. A
              separate checker reviews it before you see it.
            </p>
            <div className="mt-5">
              <BuildControl build={weekBuild} hasSchedule={false} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  const failed = schedule.status === "infeasible" || schedule.status === "error";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <BuildProgress build={weekBuild} />
      {!failed && <ScheduleStats schedule={schedule} validation={validation} config={config} build={build} />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule bg-panel px-4 py-2 text-xs text-ink-2">
        {config.roles.map((r) => (
          <span key={r.id} className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: colors.get(r.id) }} />
            {r.name}
          </span>
        ))}
        <span className="flex items-center gap-1.5 text-muted">
          <span className="inline-block h-2.5 w-4 rounded-sm border border-dashed border-muted" />A gap in a bar is a break
        </span>
        <span className="ml-auto">
          <BuildControl build={weekBuild} hasSchedule />
        </span>
      </div>
      {failed ? (
        <div className="m-4 rounded-md border border-gap/30 bg-gap-wash px-4 py-3 text-sm text-gap">
          {schedule.infeasibility?.summary ??
            (typeof schedule.solver_stats?.error === "string"
              ? schedule.solver_stats.error
              : "The engine couldn't find a schedule that follows every firm rule for this store.")}
        </div>
      ) : (
        <ScheduleGrid schedule={schedule} config={config} colors={colors} onGapClick={onGapClick} onDayClick={onDayClick} />
      )}
    </div>
  );
}
