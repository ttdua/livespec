import { ok, type Async, type ChangeId } from "@livespec/contracts";
import { noChange } from "../domain/decision.ts";
import type { ChangeInfo } from "../domain/facts.ts";
import { decideLock, decideUnlock, decideWritePlan, planStateRefusal } from "../domain/plan.ts";
import type { UnitsErrorCode, UnitsView } from "../domain/unit.ts";
import { readRepo, type UnitsServiceDeps } from "./deps.ts";
import { awaitBaseRuns, type AwaitedRuns } from "./base-reports.ts";
import { startBaseRuns } from "./base-runs.ts";
import { listUnits } from "./reads.ts";
import { plainDecision, readState, runPlain, type UnitsState } from "./run-command.ts";
import { cleanDoneWorktrees } from "./worktree-cleanup.ts";
import { gatherWritePlan } from "./write-plan-facts.ts";

/** A stored plan with the state of its base runs. */
export type PlanWrite = AwaitedRuns & { readonly view: UnitsView };

/** Whether the change is back at or before its plan phase while its plan is locked. */
const lockedBehindPlan = (state: UnitsState, change: ChangeInfo | undefined): boolean =>
  state.plan?.lock !== undefined && change !== undefined && !change.pastPlan;

/**
 * Locks the plan when the change is past its plan phase; else nothing. The lock records the
 * fresh phase, id and iteration together, never a mismatched pair: a `change.phase-entered`
 * event carries no iteration, so the event's phase cannot be recorded when the change moved on.
 */
export async function lock(deps: UnitsServiceDeps, changeId: ChangeId): Promise<void> {
  await runPlain(deps, changeId, {
    name: "lock",
    gather: async () => ok(await deps.changes.get(changeId)),
    decide: (state, change) => {
      if (change?.pastPlan !== true || change.phase === undefined) return plainDecision(noChange());
      return plainDecision(decideLock(state.plan, state.units, change.phase, deps.clock.now()));
    },
  });
}

/**
 * The fallback for a missed `change.phase-entered`: lock an unlocked plan (when past plan).
 * Also the shared entry of `start` and `finish`, so it recovers leftover done-unit worktrees.
 */
export async function lockIfMissed(deps: UnitsServiceDeps, changeId: ChangeId): Promise<void> {
  await cleanDoneWorktrees(deps, changeId);
  const plan = await readRepo(deps).plan(changeId);
  if (plan !== undefined && plan.lock === undefined) await lock(deps, changeId);
}

/** Unlocks the plan when the change is at or before its plan phase; receipts stay. */
export async function unlock(deps: UnitsServiceDeps, changeId: ChangeId): Promise<void> {
  await runPlain(deps, changeId, {
    name: "unlock",
    gather: async () => ok(await deps.changes.get(changeId)),
    decide: (state, change) =>
      plainDecision(lockedBehindPlan(state, change) ? decideUnlock(state.plan) : noChange()),
  });
}

/** The fallback for a missed `change.phase-returned`: unlock first when the change is back. */
async function unlockIfBack(deps: UnitsServiceDeps, changeId: ChangeId): Promise<void> {
  const state = await readState(deps, changeId);
  if (lockedBehindPlan(state, await deps.changes.get(changeId))) await unlock(deps, changeId);
}

export async function writePlan(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  raw: unknown,
): Async<PlanWrite, UnitsErrorCode> {
  await unlockIfBack(deps, changeId);
  const committed = await runPlain(deps, changeId, {
    name: "writePlan",
    gather: (state) => gatherWritePlan(deps, changeId, raw, state),
    decide: async (state, input, _open, guard) => {
      const open = planStateRefusal(await guard.state(changeId));
      if (!open.ok) return open;
      return plainDecision(decideWritePlan(state.plan, state.units, input.planned, input.f));
    },
  });
  if (!committed.ok) return committed;
  const { plan, report, followUps } = committed.value;
  if (plan === undefined || report === undefined) {
    throw new Error(`the plan write of change ${changeId} stored no plan or report`);
  }
  const failed = await startBaseRuns(deps, plan, followUps);
  const units = followUps.map((f) => ({ name: f.unit, contract: { verify: f.command } }));
  const awaited = await awaitBaseRuns(deps, { plan, seq: report, units, failed });
  return ok({ view: await listUnits(deps, changeId), ...awaited });
}
