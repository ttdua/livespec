import type { ChangeId } from "@livespec/contracts";
import { latestBaseRun } from "../domain/checks.ts";
import type { FollowUp } from "../domain/decision.ts";
import type { BaseRunFact } from "../domain/facts.ts";
import type { Unit, UnitPlan } from "../domain/unit.ts";
import type { UnitsServiceDeps } from "./deps.ts";

/** Starts one base run; a failure is logged with ids and a code only, `checkBase` retries it. */
async function startBase(
  deps: UnitsServiceDeps,
  plan: UnitPlan,
  base: string,
  unit: string,
  command: string,
): Promise<void> {
  try {
    await deps.verify.startBase({
      projectId: plan.projectId,
      changeId: plan.changeId,
      unit,
      base,
      command,
    });
  } catch {
    // No error text: the runner's message may quote the Verify command.
    deps.logger.warn("units base run not started", {
      changeId: plan.changeId,
      unit,
      code: "base-start-failed",
    });
  }
}

/** Starts the base runs a committed plan write asked for, on the plan's base. */
export async function startBaseRuns(
  deps: UnitsServiceDeps,
  plan: UnitPlan,
  followUps: readonly FollowUp[],
): Promise<void> {
  const base = plan.baseSha;
  if (base === undefined) return;
  for (const f of followUps) {
    if (f.kind === "start-base") await startBase(deps, plan, base, f.unit, f.command);
  }
}

/** Base runs as the domain reads them: the runner's `base` runs only, oldest first. */
export async function baseRunsOf(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
): Promise<readonly BaseRunFact[]> {
  const runs = await deps.verify.list(changeId);
  return runs.flatMap((r) =>
    r.kind === "base" && r.unit !== undefined
      ? [
          {
            runId: r.runId,
            unit: r.unit,
            command: r.command,
            state: r.state,
            ...(r.baseSha === undefined ? {} : { baseSha: r.baseSha }),
            ...(r.state === "finished" ? { result: r.result } : {}),
          },
        ]
      : [],
  );
}

const needsBaseRun = (run: BaseRunFact | undefined): boolean =>
  run === undefined ||
  (run.state === "finished" && (run.result === undefined || run.result.outcome === "cannot-run"));

/** Starts a new base run for every unit not dropped whose run is missing or could not run. */
export async function restartBaseRuns(
  deps: UnitsServiceDeps,
  plan: UnitPlan,
  units: readonly Unit[],
): Promise<void> {
  const base = plan.baseSha;
  if (base === undefined) return;
  const runs = await baseRunsOf(deps, plan.changeId);
  for (const unit of units) {
    if (unit.dropped || !needsBaseRun(latestBaseRun(unit, plan, runs))) continue;
    await startBase(deps, plan, base, unit.name, unit.contract.verify);
  }
}
