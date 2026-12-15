import { ok, type UnitId } from "@livespec/contracts";
import { noChange } from "../domain/decision.ts";
import { deriveStatuses } from "../domain/status.ts";
import { decideContinue, decideStuckStored, stuckKey } from "../domain/stuck.ts";
import type { Unit } from "../domain/unit.ts";
import { readRepo, type UnitsServiceDeps } from "./deps.ts";
import { plainDecision, runPlain } from "./run-command.ts";
import { latestFinishSeq } from "./unit-statuses.ts";

/**
 * Raises the unit's Stuck request (idempotent by key per unit and budget) and stores its id in
 * a write of its own. A failure is logged with ids and a code: the next refused start or finish
 * raises it again.
 */
export async function raiseStuck(
  deps: UnitsServiceDeps,
  unitId: UnitId,
  rounds: number,
): Promise<void> {
  const repo = readRepo(deps);
  const unit = await repo.unitById(unitId);
  const plan = unit && (await repo.plan(unit.changeId));
  if (!unit || !plan) return;
  try {
    const requestId = await deps.requests.raiseStuck({
      projectId: plan.projectId,
      changeId: unit.changeId,
      unitId,
      rounds,
      key: stuckKey(unit),
    });
    const raised = { unitId, budgetFrom: unit.budgetFrom, requestId };
    await runPlain(deps, unit.changeId, {
      name: "storeStuck",
      gather: async () => ok(undefined),
      decide: (state) => plainDecision(decideStuckStored(state.plan, state.units, raised)),
    });
  } catch {
    deps.logger.warn("units Stuck request not raised", {
      changeId: unit.changeId,
      unitId,
      code: "stuck-raise-failed",
    });
  }
}

/** After a `unit-stuck` refusal: raises the Stuck request again when its id was never stored. */
export async function reraiseStuck(deps: UnitsServiceDeps, unitId: UnitId): Promise<void> {
  const unit = await readRepo(deps).unitById(unitId);
  if (!unit || unit.stuckRequestId !== undefined) return;
  const { fixRounds } = await deps.limits.of(unit.changeId);
  await raiseStuck(deps, unitId, fixRounds);
}

/** A Stuck request answered `continue`: the unit's budget restarts after its latest finish. */
export async function continueStuck(deps: UnitsServiceDeps, unit: Unit): Promise<void> {
  const requestId = unit.stuckRequestId;
  if (requestId === undefined) return;
  await runPlain(deps, unit.changeId, {
    name: "continueStuck",
    gather: async () => {
      const { fixRounds } = await deps.limits.of(unit.changeId);
      return ok({ budget: fixRounds, reviews: await deps.reviews.ofChange(unit.changeId) });
    },
    decide: (state, facts) => {
      const current = state.units.find((u) => u.id === unit.id);
      if (!current) return plainDecision(noChange());
      // Re-checked on the reloaded state, not on the state gathered before it.
      const statuses = deriveStatuses(state.units, state.receipts, {
        ...facts,
        locked: state.plan?.lock !== undefined,
      });
      const stuck = statuses.get(unit.id)?.status === "stuck";
      const answer = { requestId, stuck, latestFinish: latestFinishSeq(state, unit.id) };
      return plainDecision(decideContinue(state.plan, current, answer));
    },
  });
}
