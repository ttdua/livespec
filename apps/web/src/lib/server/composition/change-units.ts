import type {
  BoundGates,
  Change,
  ChangeClosing,
  ChangeUnits,
  ExitIssue,
  PlanRevisions,
  StuckRaiser,
} from "@livespec/changes";
import type { Clock, DomainError, IdGenerator } from "@livespec/contracts";
import {
  applyDeltaInUnit,
  discardDeltaInUnit,
  hasDeltaInUnit,
  type DocsInUnitDeps,
} from "@livespec/durable-docs";
import {
  gateApprovedInUnit,
  raiseIterationStuckInUnit,
  withdrawOpenGatesInUnit,
  type InUnitDeps,
  type RequestOrigin,
} from "@livespec/requests";
import {
  shipmentAbandonedInUnit,
  shipmentMergedInUnit,
  shipmentReturnedInUnit,
  sqliteShipmentRepositories,
  type ShipInUnitDeps,
} from "@livespec/shipping";
import { transact } from "@livespec/store";
import { planRevisionInUnit, sqliteUnitRepositories, type UnitRepository } from "@livespec/units";
import * as v from "valibot";
import { changeIn } from "./requests-adapters.ts";
import type { AppUnit } from "./shapings-adapters.ts";
import { conflictIssue, invalidDocsIssue } from "./shipping-adapters.ts";
import type { Store } from "./tokens.ts";

/** The current phase of a started change as the request origin; empty otherwise. */
function originOf(change: Change): RequestOrigin {
  if (change.state.stage !== "started") return {};
  const { phaseId, kind, iteration } = change.state.phase;
  return { phaseId, phaseKind: kind, iteration };
}

/** Reads the change and its version through the unit, as the cited evidence. */
async function raiseForChange(
  requests: InUnitDeps,
  unit: AppUnit,
  req: Parameters<StuckRaiser["raise"]>[0],
) {
  const change = await changeIn(unit, req.changeId);
  if (change === undefined) throw new Error(`stuck request of unknown change ${req.changeId}`);
  const { id } = await raiseIterationStuckInUnit(requests, unit, {
    projectId: change.projectId,
    changeId: change.id,
    changeVersion: change.version,
    origin: originOf(change),
    iterations: req.iterations,
    reason: req.reason,
  });
  return id;
}

const listOf = <T extends v.GenericSchema>(item: T) => v.pipe(v.array(item), v.nonEmpty());
const ConflictDetails = v.object({
  conflicts: listOf(
    v.object({ itemId: v.string(), baseVersion: v.number(), currentVersion: v.number() }),
  ),
});
const InvalidDetails = v.object({
  issues: listOf(v.object({ itemId: v.string(), message: v.string() })),
});

/** One issue per conflict or validation error of a refused delta; never empty. */
function deltaIssues({
  code,
  details,
}: DomainError<"spec-conflict" | "invalid-docs">): readonly ExitIssue[] {
  return code === "invalid-docs"
    ? v.parse(InvalidDetails, details).issues.map(invalidDocsIssue)
    : v.parse(ConflictDetails, details).conflicts.map(conflictIssue);
}

/**
 * The parts of closing a change that belong to other packages, written through `unit`. A step
 * that can refuse comes before the first write.
 */
function closingIn(deps: DocsInUnitDeps, unit: AppUnit): ChangeClosing {
  const shipping: ShipInUnitDeps = {
    repos: sqliteShipmentRepositories,
    clock: deps.clock,
    ids: deps.ids,
  };
  return {
    merged: async ({ projectId, changeId }) => {
      const applied = await applyDeltaInUnit(deps, unit, projectId, changeId);
      if (!applied.ok) return deltaIssues(applied.error);
      await shipmentMergedInUnit(shipping, unit, { projectId, changeId });
      return [];
    },
    abandoned: async ({ projectId, changeId }) => {
      const answer = await shipmentAbandonedInUnit(shipping, unit, { projectId, changeId });
      if (answer === "done") await discardDeltaInUnit(deps, unit, projectId, changeId);
      return answer;
    },
    returned: ({ projectId, changeId }) =>
      shipmentReturnedInUnit(shipping, unit, { projectId, changeId }),
  };
}

/** The gates of a change, read and written through `unit`. */
export function boundGatesOf(requests: InUnitDeps, unit: AppUnit): BoundGates {
  return {
    approved: (changeId, phaseId, iteration) =>
      gateApprovedInUnit(requests, unit, changeId, phaseId, iteration),
    withdrawOpen: (changeId, reason) => withdrawOpenGatesInUnit(requests, unit, changeId, reason),
  };
}

/** The stored plan revisions, for reads outside any transaction. */
export function planRevisionsOf(units: Pick<UnitRepository, "plan">): PlanRevisions {
  return { current: async (changeId) => (await units.plan(changeId))?.revision };
}

/** Changes, their docs, plans, gates, shipments and Stuck requests in one transaction of the app database. */
export function changeUnitsOf(deps: {
  store: Store;
  clock: Clock;
  ids: IdGenerator;
  requests: InUnitDeps;
}): ChangeUnits {
  return {
    transact: (work) =>
      transact(deps.store, deps.clock, (unit: AppUnit) =>
        work(unit, {
          stuck: { raise: (req) => raiseForChange(deps.requests, unit, req) },
          closing: closingIn(deps, unit),
          gates: boundGatesOf(deps.requests, unit),
          deltas: { has: (changeId) => hasDeltaInUnit(unit, changeId) },
          plans: {
            current: (changeId) =>
              planRevisionInUnit({ repos: sqliteUnitRepositories }, unit, changeId),
          },
        }),
      ),
  };
}
