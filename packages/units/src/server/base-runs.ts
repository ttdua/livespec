import type { ChangeId } from "@livespec/contracts";
import { latestBaseRun } from "../domain/checks.ts";
import type { FollowUp } from "../domain/decision.ts";
import type { BaseRunFact } from "../domain/facts.ts";
import type { Unit, UnitPlan } from "../domain/unit.ts";
import type { UnitsServiceDeps } from "./deps.ts";
import type { VerifyRunListing } from "./ports.ts";

type BaseRunRequest = Pick<FollowUp, "unit" | "command">;

/** Starts one base run; false, logged with ids and a code only, when it could not be started. */
async function startBase(
  deps: UnitsServiceDeps,
  plan: UnitPlan,
  { unit, command }: BaseRunRequest,
): Promise<boolean> {
  const base = plan.baseSha;
  if (base === undefined) return false;
  try {
    await deps.verify.startBase({
      projectId: plan.projectId,
      changeId: plan.changeId,
      unit,
      base,
      command,
    });
    return true;
  } catch {
    // No error text: the runner's message may quote the Verify command.
    deps.logger.warn("units base run not started", {
      changeId: plan.changeId,
      unit,
      code: "base-start-failed",
    });
    return false;
  }
}

/** Starts each of `requests` on the plan's base; the names of the units not started. */
export async function startBaseRuns(
  deps: UnitsServiceDeps,
  plan: UnitPlan,
  requests: readonly BaseRunRequest[],
): Promise<ReadonlySet<string>> {
  const failed = new Set<string>();
  for (const request of requests) {
    if (!(await startBase(deps, plan, request))) failed.add(request.unit);
  }
  return failed;
}

/** Base runs as the domain reads them: the runner's `base` runs that name a unit, oldest first. */
export function baseRunFactsOf(runs: readonly VerifyRunListing[]): readonly BaseRunFact[] {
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

/** The base runs of a change, as `baseRunFactsOf` reads the runner's listing. */
export async function baseRunsOf(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
): Promise<readonly BaseRunFact[]> {
  return baseRunFactsOf(await deps.verify.list(changeId));
}

const needsBaseRun = (run: BaseRunFact | undefined): boolean =>
  run === undefined ||
  (run.state === "finished" && (run.result === undefined || run.result.outcome === "cannot-run"));

/** The units not dropped whose base run is missing or could not run. */
export const unitsWithoutResult = (
  plan: UnitPlan,
  units: readonly Unit[],
  runs: readonly BaseRunFact[],
): readonly Unit[] => units.filter((u) => !u.dropped && needsBaseRun(latestBaseRun(u, plan, runs)));
