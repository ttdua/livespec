import type { ChangeId, UnitId } from "@livespec/contracts";
import { deriveStatuses } from "../domain/status.ts";
import type { UnitStatusView } from "../domain/unit.ts";
import type { UnitsServiceDeps } from "./deps.ts";
import type { UnitsState } from "./run-command.ts";

/** Every unit's derived status; reads the reviews once, and the budget unless given. */
export async function statusesOf(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  state: UnitsState,
  budget?: number,
): Promise<ReadonlyMap<UnitId, UnitStatusView>> {
  const fixRounds = budget ?? (await deps.limits.of(changeId)).fixRounds;
  const reviews = await deps.reviews.ofChange(changeId);
  return deriveStatuses(state.units, state.receipts, {
    locked: state.plan?.lock !== undefined,
    budget: fixRounds,
    reviews,
  });
}

/** Names of the units whose status is `done`. */
export const doneNamesIn = (
  units: UnitsState["units"],
  statuses: ReadonlyMap<UnitId, UnitStatusView>,
): ReadonlySet<string> =>
  new Set(units.filter((u) => statuses.get(u.id)?.status === "done").map((u) => u.name));

/** The seq of the unit's latest finish receipt, 0 without one. */
export const latestFinishSeq = (state: UnitsState, unitId: UnitId): number =>
  state.receipts.findLast((r) => r.unitId === unitId && r.kind === "finish")?.seq ?? 0;
