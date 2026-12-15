import { ok, type Async, type ChangeId, type PhaseKind } from "@livespec/contracts";
import { noChange } from "../domain/decision.ts";
import type { ChangeInfo } from "../domain/facts.ts";
import { decideClassify, decideLock, decideUnlock, decideWritePlan } from "../domain/plan.ts";
import type { ClassifyPatch } from "../domain/plan.ts";
import type { UnitsErrorCode, UnitsView } from "../domain/unit.ts";
import { readRepo, type UnitsServiceDeps } from "./deps.ts";
import { restartBaseRuns, startBaseRuns } from "./base-runs.ts";
import { listUnits } from "./reads.ts";
import { plainDecision, readState, runPlain, type UnitsState } from "./run-command.ts";
import { cleanDoneWorktrees } from "./worktree-cleanup.ts";
import { gatherWritePlan } from "./write-plan-facts.ts";

/** Whether the change is back at or before its plan phase while its plan is locked. */
const lockedBehindPlan = (state: UnitsState, change: ChangeInfo | undefined): boolean =>
  state.plan?.lock !== undefined && change !== undefined && !change.pastPlan;

/** The phase a lock records: an event's id and kind; its iteration is the fresh one (see `lock`). */
export type LockPhase = { readonly id: string; readonly kind: PhaseKind };

/**
 * Locks the plan when the change is past its plan phase; else nothing. The lock records the
 * given phase (the handled event's) so a later phase never replaces it; the event carries no
 * iteration, so the fresh facts' iteration is used (1 without a phase). Without a phase (the
 * fallback for a missed event) the fresh phase is recorded.
 */
export async function lock(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  eventPhase?: LockPhase,
): Promise<void> {
  await runPlain(deps, changeId, {
    name: "lock",
    gather: async () => ok(await deps.changes.get(changeId)),
    decide: (state, change) => {
      if (change?.pastPlan !== true || change.phase === undefined) return plainDecision(noChange());
      const phase = eventPhase
        ? { id: eventPhase.id, iteration: change.phase.iteration }
        : change.phase;
      return plainDecision(decideLock(state.plan, state.units, phase, deps.clock.now()));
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
): Async<UnitsView, UnitsErrorCode> {
  await unlockIfBack(deps, changeId);
  const committed = await runPlain(deps, changeId, {
    name: "writePlan",
    gather: (state) => gatherWritePlan(deps, changeId, raw, state),
    decide: (state, input) =>
      plainDecision(decideWritePlan(state.plan, state.units, input.planned, input.f)),
  });
  if (!committed.ok) return committed;
  const { plan, followUps } = committed.value;
  if (plan !== undefined) await startBaseRuns(deps, plan, followUps);
  return ok(await listUnits(deps, changeId));
}

export async function classify(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  unitName: string,
  patch: ClassifyPatch,
): Async<UnitsView, UnitsErrorCode> {
  await unlockIfBack(deps, changeId);
  const committed = await runPlain(deps, changeId, {
    name: "classify",
    gather: async () => ok(await deps.changes.get(changeId)),
    decide: (state, change) =>
      plainDecision(decideClassify(state.plan, state.units, unitName, patch, { change })),
  });
  if (!committed.ok) return committed;
  return ok(await listUnits(deps, changeId));
}

/** Starts a new base run for every unit not dropped whose run is missing or could not run. */
export async function checkBase(deps: UnitsServiceDeps, changeId: ChangeId): Promise<void> {
  await deps.tracer.span(
    "units.checkBase",
    async () => {
      const { plan, units } = await readState(deps, changeId);
      if (plan !== undefined) await restartBaseRuns(deps, plan, units);
    },
    { "change.id": changeId },
  );
}
