import { domainError, ok, type Async, type Result, type UnitId } from "@livespec/contracts";
import type { Decided, FollowUp, UnitsRefusal } from "../domain/decision.ts";
import {
  decideFinish,
  decideStart,
  finishStateRefusal,
  startRefusal,
  type FinishResults,
} from "../domain/evidence.ts";
import type { Receipt, UnitsErrorCode, VerifyResult } from "../domain/unit.ts";
import { readRepo, type UnitsServiceDeps } from "./deps.ts";
import { ctxOf, unitStateOf, type EvidenceContext } from "./evidence-state.ts";
import { finishEffects, type FinishPlan } from "./finish-effects.ts";
import { lock } from "./plan-commands.ts";
import {
  decided,
  runEffect,
  type Committed,
  type Decision,
  type EffectCommand,
  type EffectFacts,
  type EffectState,
} from "./run-command.ts";
import { raiseStuck, reraiseStuck } from "./stuck-requests.ts";

export type { EvidenceContext } from "./evidence-state.ts";

type WithFacts<P> = P & { readonly facts: EffectFacts };
type StartPlan = WithFacts<Omit<FinishPlan, "startSha">>;
type StartResults = { readonly head: string; readonly run: VerifyResult };

/** The fallback for a missed `change.phase-entered`: lock an unlocked plan of a change past plan. */
async function lockIfMissed(deps: UnitsServiceDeps, unitId: UnitId): Promise<void> {
  const repo = readRepo(deps);
  const unit = await repo.unitById(unitId);
  if (!unit) return;
  const plan = await repo.plan(unit.changeId);
  if (plan !== undefined && plan.lock === undefined) await lock(deps, unit.changeId);
}

const receiptOf = (d: Decided): Decision<Receipt> =>
  decided(d, (change) => {
    const receipt = change.receipts[0];
    if (!receipt) throw new Error("a start or finish decision recorded no receipt");
    return receipt;
  });

const dirty = (): UnitsRefusal =>
  domainError("dirty-worktree", "the unit worktree has uncommitted changes");

const refused = (error: UnitsRefusal): Result<never, UnitsRefusal> => ({ ok: false, error });

/** An unknown unit id names no change, so it is refused before the change refusals. */
const unknownUnit = (state: EffectState): UnitsRefusal | undefined =>
  state.unit ? undefined : domainError("unit-not-found", "the unit does not exist");

function startCommand(
  deps: UnitsServiceDeps,
  ctx: EvidenceContext,
): EffectCommand<StartPlan, Result<StartResults, UnitsRefusal>, Receipt> {
  return {
    name: "start",
    pre: (state, facts) => {
      const unitState = unitStateOf(state, facts);
      const refusal = unknownUnit(state) ?? startRefusal(unitState);
      if (refusal) return refused(refusal);
      const { plan, unit } = unitState;
      if (!plan || !unit) throw new Error("start: refused above");
      return ok({ state: unitState, plan, unit, facts });
    },
    effects: async ({ plan, unit }, signal) => {
      const opened = await deps.workspace.open(unit.changeId, unit.name);
      if (!opened.ok) return opened;
      const status = await deps.workspace.status(unit.changeId, unit.name);
      if (!status.ok) return status;
      // Verify never runs in a dirty worktree.
      if (!status.value.clean) return refused(dirty());
      const run = await deps.verify.run({
        projectId: plan.projectId,
        changeId: unit.changeId,
        target: { kind: "unit", unit: unit.name },
        command: unit.contract.verify,
        ...(signal === undefined ? {} : { signal }),
      });
      return ok({ head: status.value.head, run });
    },
    record: (state, p, e) => {
      if (!e.ok) return e;
      const facts = { ...unitStateOf(state, p.facts), clean: true, ...e.value };
      return receiptOf(decideStart(facts, ctxOf(deps, ctx)));
    },
  };
}

function finishCommand(
  deps: UnitsServiceDeps,
  ctx: EvidenceContext,
): EffectCommand<WithFacts<FinishPlan>, Result<FinishResults, UnitsRefusal>, Receipt> {
  return {
    name: "finish",
    pre: (state, facts) => {
      const unitState = unitStateOf(state, facts);
      const refusal = unknownUnit(state) ?? finishStateRefusal(unitState);
      if (refusal) return refused(refusal);
      const { plan, unit } = unitState;
      const startSha = unitState.receipts.findLast((r) => r.kind === "start")?.sha;
      if (!plan || !unit || startSha === undefined) throw new Error("finish: refused above");
      return ok({ state: unitState, plan, unit, startSha, facts });
    },
    effects: (p, signal) => finishEffects(deps, p, signal),
    record: (state, p, e) => {
      if (!e.ok) return e;
      const unitState = unitStateOf(state, p.facts);
      // The unit cannot move under its mutex; this guards a change of the plan around it.
      const moved = finishStateRefusal(unitState);
      if (moved) return refused(moved);
      const review = p.facts.reviews.get(p.unit.id);
      const results = { ...e.value, ...(review ? { review } : {}) };
      return receiptOf(decideFinish({ ...unitState, ...results }, ctxOf(deps, ctx)));
    },
  };
}

async function afterCommit(
  deps: UnitsServiceDeps,
  unitId: UnitId,
  result: Result<Committed<Receipt>, UnitsRefusal>,
): Async<Receipt, UnitsErrorCode> {
  if (!result.ok) {
    if (result.error.code === "unit-stuck") await reraiseStuck(deps, unitId);
    return result;
  }
  const stuck = result.value.followUps.filter(
    (f): f is Extract<FollowUp, { kind: "raise-stuck" }> => f.kind === "raise-stuck",
  );
  for (const f of stuck) await raiseStuck(deps, f.unitId, f.rounds);
  return ok(result.value.value);
}

/** Records a start receipt from a Verify run at the unit worktree head. */
export async function start(
  deps: UnitsServiceDeps,
  unitId: UnitId,
  ctx: EvidenceContext,
): Async<Receipt, UnitsErrorCode> {
  await lockIfMissed(deps, unitId);
  const result = await runEffect(deps, unitId, startCommand(deps, ctx), ctx.signal);
  return afterCommit(deps, unitId, result);
}

/** Records a finish receipt; a green round merges the unit and removes its worktree. */
export async function finish(
  deps: UnitsServiceDeps,
  unitId: UnitId,
  ctx: EvidenceContext,
): Async<Receipt, UnitsErrorCode> {
  await lockIfMissed(deps, unitId);
  const result = await runEffect(deps, unitId, finishCommand(deps, ctx), ctx.signal);
  const done = await afterCommit(deps, unitId, result);
  if (done.ok && done.value.outcome === "green") {
    await removeWorktree(deps, unitId);
  }
  return done;
}

/** Removes a merged unit's worktree; a failure is logged, the receipt stands. */
async function removeWorktree(deps: UnitsServiceDeps, unitId: UnitId): Promise<void> {
  const unit = await readRepo(deps).unitById(unitId);
  if (!unit) return;
  try {
    await deps.workspace.remove(unit.changeId, unit.name);
  } catch {
    deps.logger.warn("units worktree not removed", {
      changeId: unit.changeId,
      unitId,
      code: "worktree-remove-failed",
    });
  }
}
