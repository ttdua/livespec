import { ok, type ChangeId, type UnitId } from "@livespec/contracts";
import { noChange, type UnitsDecision } from "../domain/decision.ts";
import { deriveStatuses } from "../domain/status.ts";
import { decideContinue, decideMissingStuck, stuckKey } from "../domain/stuck.ts";
import type { Unit } from "../domain/unit.ts";
import { readRepo, type UnitsServiceDeps } from "./deps.ts";
import type { UnitRequestOpener } from "./ports.ts";
import { plainDecision, runPlain, type UnitsState } from "./run-command.ts";
import { latestFinishSeq } from "./unit-statuses.ts";

const errorNameOf = (error: unknown): string =>
  error instanceof Error ? error.constructor.name : typeof error;

/**
 * Opens the Stuck request a decision asks for and returns the decision with the request id on the
 * unit; any other decision is returned unchanged. Rejects when the request cannot be opened.
 */
export async function withStuckRequest(
  open: UnitRequestOpener,
  units: readonly Unit[],
  d: UnitsDecision,
): Promise<UnitsDecision> {
  const { stuck, plan } = d;
  if (!stuck) return d;
  const unit = units.find((u) => u.id === stuck.unitId);
  if (!plan || !unit) throw new Error(`stuck unit ${stuck.unitId} has no plan or unit to store`);
  const requestId = await open.raiseStuck({
    projectId: plan.projectId,
    changeId: unit.changeId,
    unitId: unit.id,
    unitName: unit.name,
    rounds: stuck.rounds,
    key: stuckKey(unit),
    planVersion: plan.version,
  });
  const others = d.units.filter((u) => u.id !== unit.id);
  return { ...d, units: [...others, { ...unit, stuckRequestId: requestId }] };
}

/** The foreign facts a unit's status is derived from, read outside any unit of work. */
async function statusFacts(deps: UnitsServiceDeps, changeId: ChangeId) {
  const { fixRounds } = await deps.limits.of(changeId);
  return { budget: fixRounds, reviews: await deps.reviews.ofChange(changeId) };
}

type StatusFacts = Awaited<ReturnType<typeof statusFacts>>;

const statusIn = (state: UnitsState, facts: StatusFacts, unitId: UnitId) =>
  deriveStatuses(state.units, state.receipts, {
    ...facts,
    locked: state.plan?.lock !== undefined,
  }).get(unitId);

/**
 * After a `unit-stuck` refusal: opens the unit's missing Stuck request and stores its id in one
 * write, only while the unit is still stuck and has none. Never throws: a failure is logged with
 * ids and a code, and the refusal it follows must still be returned.
 */
export async function raiseMissingStuck(deps: UnitsServiceDeps, unitId: UnitId): Promise<void> {
  let changeId: ChangeId | undefined;
  try {
    const found = await readRepo(deps).unitById(unitId);
    if (!found || found.stuckRequestId !== undefined) return;
    changeId = found.changeId;
    await runPlain(deps, found.changeId, {
      name: "raiseMissingStuck",
      gather: async () => ok(await statusFacts(deps, found.changeId)),
      decide: (state, facts) => {
        const unit = state.units.find((u) => u.id === unitId);
        const status = statusIn(state, facts, unitId);
        return plainDecision(decideMissingStuck(state.plan, unit, status));
      },
    });
  } catch (error) {
    deps.logger.warn("units Stuck request not raised", {
      ...(changeId === undefined ? {} : { changeId }),
      unitId,
      code: "stuck-raise-failed",
      errorName: errorNameOf(error),
    });
  }
}

/** A Stuck request answered `continue`: the unit's budget restarts after its latest finish. */
export async function continueStuck(deps: UnitsServiceDeps, unit: Unit): Promise<void> {
  const requestId = unit.stuckRequestId;
  if (requestId === undefined) return;
  await runPlain(deps, unit.changeId, {
    name: "continueStuck",
    gather: async () => ok(await statusFacts(deps, unit.changeId)),
    decide: (state, facts) => {
      const current = state.units.find((u) => u.id === unit.id);
      if (!current) return plainDecision(noChange());
      // Re-checked on the reloaded state, not on the state gathered before it.
      const stuck = statusIn(state, facts, unit.id)?.status === "stuck";
      const answer = { requestId, stuck, latestFinish: latestFinishSeq(state, unit.id) };
      return plainDecision(decideContinue(state.plan, current, answer));
    },
  });
}
