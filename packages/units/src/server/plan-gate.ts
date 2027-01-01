import type { ChangeId } from "@livespec/contracts";
import { transact } from "@livespec/store";
import { latestBaseRun } from "../domain/checks.ts";
import { planGateIssues, type PlanGateIssues } from "../domain/plan-gate.ts";
import type { Unit, UnitPlan } from "../domain/unit.ts";
import { awaitBaseRuns, openBaseReport } from "./base-reports.ts";
import { baseRunsOf, startBaseRuns, unitsWithoutResult } from "./base-runs.ts";
import { readRepo, unitRepo, type UnitsServiceDeps, type UnitsUnit } from "./deps.ts";
import { readState } from "./run-command.ts";

/** Whether the plan can be put to the user, with what it was decided on. */
export type PlanGatePreparation = PlanGateIssues & {
  readonly plan?: UnitPlan;
  readonly units: readonly Unit[];
  /** Whether one message will tell the agent when the base runs have ended. */
  readonly reportFollows: boolean;
};

/** Opens the next report unless the plan was written since `plan` was read. */
async function openReportFor(deps: UnitsServiceDeps, plan: UnitPlan): Promise<number | undefined> {
  const { value } = await transact(deps.db, deps.clock, async (uow: UnitsUnit) => {
    const repo = unitRepo(deps, uow);
    if ((await repo.plan(plan.changeId))?.revision !== plan.revision) return undefined;
    return openBaseReport(repo, plan.changeId);
  });
  return value;
}

/**
 * Starts the base run of every unit without a result when the phase checks them; whether a message
 * follows. With nothing to start, a run that is going follows from the report that was awaited
 * before the runs were listed, and a new report is opened only when none was.
 */
async function retryRuns(
  deps: UnitsServiceDeps,
  plan: UnitPlan,
  units: readonly Unit[],
  checks: readonly string[],
): Promise<boolean> {
  const owed = (await readRepo(deps).baseReport(plan.changeId))?.state === "waiting";
  const runs = await baseRunsOf(deps, plan.changeId);
  const without = checks.includes("verify-red-on-base")
    ? unitsWithoutResult(plan, units, runs)
    : [];
  const live = units.filter((u) => !u.dropped);
  if (without.length === 0) {
    if (!live.some((u) => latestBaseRun(u, plan, runs)?.state === "running")) return false;
    if (owed) return true;
  }
  const seq = await openReportFor(deps, plan);
  if (seq === undefined) return false;
  const requests = without.map((u) => ({ unit: u.name, command: u.contract.verify }));
  const failed = await startBaseRuns(deps, plan, requests);
  return (await awaitBaseRuns(deps, { plan, seq, units: live, failed })).reportFollows;
}

/**
 * Starts the base run of every unit not dropped whose run is missing or could not run, when the
 * phase names `verify-red-on-base`, then answers the issues of the plan. No run is started and no
 * message follows outside a phase of kind `plan`.
 */
export async function preparePlanGate(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
): Promise<PlanGatePreparation> {
  const phase = (await deps.changes.get(changeId))?.phase;
  const checks = phase?.kind === "plan" ? phase.checks : [];
  const { plan, units } = await readState(deps, changeId);
  const reportFollows =
    plan !== undefined && phase?.kind === "plan"
      ? await retryRuns(deps, plan, units, checks)
      : false;
  const issues = planGateIssues({
    checks,
    units,
    plan,
    spec: await deps.spec.of(changeId),
    limits: await deps.limits.of(changeId),
    baseRuns: await baseRunsOf(deps, changeId),
  });
  return { ...issues, ...(plan === undefined ? {} : { plan }), units, reportFollows };
}
