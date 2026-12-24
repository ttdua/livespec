import { domainError, ok, type Async, type Result, type UnitId } from "@livespec/contracts";
import { cancelled, type Decided, type UnitsRefusal } from "../domain/decision.ts";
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
import { lockIfMissed } from "./plan-commands.ts";
import {
  decided,
  runEffect,
  type Committed,
  type Decision,
  type EffectCommand,
  type EffectFacts,
  type EffectState,
} from "./run-command.ts";
import { raiseMissingStuck } from "./stuck-requests.ts";

export type { EvidenceContext } from "./evidence-state.ts";

type WithFacts<P> = P & { readonly facts: EffectFacts };
type StartPlan = WithFacts<Omit<FinishPlan, "startSha">>;
type StartResults = { readonly head: string; readonly run: VerifyResult };

/** The fallback for a missed `change.phase-entered`: lock an unlocked plan of a change past plan. */
async function lockUnitIfMissed(deps: UnitsServiceDeps, unitId: UnitId): Promise<void> {
  const unit = await readRepo(deps).unitById(unitId);
  if (unit) await lockIfMissed(deps, unit.changeId);
}

const receiptOf = (d: Decided): Decision<Receipt> =>
  decided(d, (change) => {
    const receipt = change.receipts[0];
    if (!receipt) throw new Error("a start or finish decision recorded no receipt");
    return receipt;
  });

const dirty = (): UnitsRefusal =>
  domainError("dirty-worktree", "the unit worktree has uncommitted changes");

const changed = (): UnitsRefusal =>
  domainError("unit-changed", "the unit's contract changed while Verify ran");

const refused = (error: UnitsRefusal): Result<never, UnitsRefusal> => ({ ok: false, error });

/** An unknown unit id names no change, so it is refused before the change refusals. */
const unknownUnit = (state: EffectState): UnitsRefusal | undefined =>
  state.unit ? undefined : domainError("unit-not-found", "the unit does not exist");

function startCommand(
  deps: UnitsServiceDeps,
  ctx: EvidenceContext,
): EffectCommand<StartPlan, Result<StartResults, UnitsRefusal>, undefined, Receipt> {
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
    recordFacts: async () => undefined,
    record: (state, p, e) => {
      if (ctx.signal?.aborted === true) return refused(cancelled());
      if (!e.ok) return e;
      const unitState = unitStateOf(state, p.facts);
      if (unitState.unit?.digest !== p.unit.digest) return refused(changed());
      return receiptOf(decideStart({ ...unitState, clean: true, ...e.value }, ctxOf(deps, ctx)));
    },
  };
}

function finishCommand(
  deps: UnitsServiceDeps,
  ctx: EvidenceContext,
): EffectCommand<
  WithFacts<FinishPlan>,
  Result<FinishResults, UnitsRefusal>,
  EffectFacts["reviews"],
  Receipt
> {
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
    recordFacts: async (p, e) => (e.ok ? deps.reviews.ofChange(p.unit.changeId) : p.facts.reviews),
    record: (state, p, e, reviews) => {
      if (ctx.signal?.aborted === true) return refused(cancelled());
      if (!e.ok) return e;
      const unitState = unitStateOf(state, { ...p.facts, reviews });
      if (unitState.unit?.digest !== p.unit.digest) return refused(changed());
      const moved = finishStateRefusal(unitState);
      if (moved) return refused(moved);
      return receiptOf(decideFinish({ ...unitState, ...e.value }, ctxOf(deps, ctx)));
    },
  };
}

async function afterCommit(
  deps: UnitsServiceDeps,
  unitId: UnitId,
  result: Result<Committed<Receipt>, UnitsRefusal>,
): Async<Receipt, UnitsErrorCode> {
  if (!result.ok) {
    if (result.error.code === "unit-stuck") await raiseMissingStuck(deps, unitId);
    return result;
  }
  return ok(result.value.value);
}

/** Records a start receipt from a Verify run at the unit worktree head. */
export async function start(
  deps: UnitsServiceDeps,
  unitId: UnitId,
  ctx: EvidenceContext,
): Async<Receipt, UnitsErrorCode> {
  await lockUnitIfMissed(deps, unitId);
  const result = await runEffect(deps, unitId, startCommand(deps, ctx), ctx.signal);
  return afterCommit(deps, unitId, result);
}

/** Records a finish receipt; a green round merges the unit and removes its worktree. */
export async function finish(
  deps: UnitsServiceDeps,
  unitId: UnitId,
  ctx: EvidenceContext,
): Async<Receipt, UnitsErrorCode> {
  await lockUnitIfMissed(deps, unitId);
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
