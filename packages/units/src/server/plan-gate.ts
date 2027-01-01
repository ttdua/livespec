import type { ChangeId } from "@livespec/contracts";
import { transact } from "@livespec/store";
import { baseRunStarts, type BaseRunStart } from "../domain/base-report.ts";
import { latestBaseRun } from "../domain/checks.ts";
import { planGateIssues, type PlanGateIssues } from "../domain/plan-gate.ts";
import type { Unit, UnitPlan } from "../domain/unit.ts";
import { awaitBaseRuns, openBaseReport, type AwaitedRuns } from "./base-reports.ts";
import { baseRunsOf, startBaseRuns, unitsWithoutResult } from "./base-runs.ts";
import { readRepo, unitRepo, type UnitsServiceDeps, type UnitsUnit } from "./deps.ts";
import { MAX_PLAIN_REDECIDES, readState } from "./run-command.ts";

/** Whether the plan can be put to the user, with what it was decided on. */
export type PlanGatePreparation = PlanGateIssues & {
  readonly plan?: UnitPlan;
  readonly units: readonly Unit[];
  /** The state of the base run of every unit not dropped. */
  readonly runs: readonly BaseRunStart[];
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
 * Starts the base run of every unit without a result when the phase checks them, and awaits them;
 * nothing when no run is to start or going, `stale` when the plan was written meanwhile. A run that
 * is going is waited for with a new report too, so that no other command can end the wait this one
 * answers with.
 */
async function retryRuns(
  deps: UnitsServiceDeps,
  plan: UnitPlan,
  units: readonly Unit[],
  checks: readonly string[],
): Promise<AwaitedRuns | "stale" | undefined> {
  const runs = await baseRunsOf(deps, plan.changeId);
  const without = checks.includes("verify-red-on-base")
    ? unitsWithoutResult(plan, units, runs)
    : [];
  const live = units.filter((u) => !u.dropped);
  const going = live.some((u) => latestBaseRun(u, plan, runs)?.state === "running");
  if (without.length === 0 && !going) return undefined;
  const seq = await openReportFor(deps, plan);
  if (seq === undefined) return "stale";
  const requests = without.map((u) => ({ unit: u.name, command: u.contract.verify }));
  const failed = await startBaseRuns(deps, plan, requests);
  return awaitBaseRuns(deps, { plan, seq, units: live, failed });
}

/** The gate as one read of the plan gives it; `stale` when the plan was written meanwhile. */
async function prepareOnce(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
): Promise<PlanGatePreparation | "stale"> {
  const phase = (await deps.changes.get(changeId))?.phase;
  const checks = phase?.kind === "plan" ? phase.checks : [];
  const { plan, units } = await readState(deps, changeId);
  const awaited =
    plan !== undefined && phase?.kind === "plan"
      ? await retryRuns(deps, plan, units, checks)
      : undefined;
  if (awaited === "stale") return "stale";
  const baseRuns = await baseRunsOf(deps, changeId);
  const issues = planGateIssues({
    checks,
    units,
    plan,
    spec: await deps.spec.of(changeId),
    limits: await deps.limits.of(changeId),
    baseRuns,
  });
  if ((await readRepo(deps).plan(changeId))?.revision !== plan?.revision) return "stale";
  const live = units.filter((u) => !u.dropped);
  return {
    ...issues,
    ...(plan === undefined ? {} : { plan }),
    units,
    runs: awaited?.runs ?? (plan === undefined ? [] : baseRunStarts(live, plan, baseRuns)),
    reportFollows: awaited?.reportFollows ?? false,
  };
}

/**
 * Starts the base run of every unit not dropped whose run is missing or could not run, when the
 * phase names `verify-red-on-base`, then answers the issues of the plan. A plan written meanwhile
 * is prepared anew. No run is started and no message follows outside a phase of kind `plan`.
 *
 * @throws when the plan keeps being written.
 */
export async function preparePlanGate(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
): Promise<PlanGatePreparation> {
  for (let attempt = 0; attempt <= MAX_PLAIN_REDECIDES; attempt++) {
    const prepared = await prepareOnce(deps, changeId);
    if (prepared !== "stale") return prepared;
  }
  throw new Error(`the plan of change ${changeId} kept changing`);
}
