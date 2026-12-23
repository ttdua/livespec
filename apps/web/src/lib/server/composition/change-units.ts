import type { Change, ChangeClosing, ChangeUnits, ExitIssue, StuckRaiser } from "@livespec/changes";
import type { Clock, DomainError, IdGenerator } from "@livespec/contracts";
import { applyDeltaInUnit, discardDeltaInUnit, type DocsInUnitDeps } from "@livespec/durable-docs";
import { raiseIterationStuckInUnit, type InUnitDeps, type RequestOrigin } from "@livespec/requests";
import { transact } from "@livespec/store";
import * as v from "valibot";
import { changeIn } from "./requests-adapters.ts";
import type { AppUnit } from "./shapings-adapters.ts";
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
  return raiseIterationStuckInUnit(requests, unit, {
    projectId: change.projectId,
    changeId: change.id,
    changeVersion: change.version,
    origin: originOf(change),
    iterations: req.iterations,
    reason: req.reason,
  });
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
  const source = "durable-docs";
  if (code === "invalid-docs") {
    return v
      .parse(InvalidDetails, details)
      .issues.map(({ itemId, message }) => ({ source, code, message, subject: itemId }));
  }
  return v.parse(ConflictDetails, details).conflicts.map((conflict) => ({
    source,
    code,
    message: `the delta is based on version ${conflict.baseVersion} of ${conflict.itemId}, now at version ${conflict.currentVersion}`,
    subject: conflict.itemId,
  }));
}

/** The parts of closing a change that belong to other packages, written through `unit`. */
function closingIn(docs: DocsInUnitDeps, unit: AppUnit): ChangeClosing {
  return {
    merged: async ({ projectId, changeId }) => {
      const applied = await applyDeltaInUnit(docs, unit, projectId, changeId);
      return applied.ok ? [] : deltaIssues(applied.error);
    },
    abandoned: async ({ projectId, changeId }) => {
      await discardDeltaInUnit(docs, unit, projectId, changeId);
      return "done";
    },
    returned: async () => "done",
  };
}

/** Changes, their docs and their Stuck requests in one transaction of the app database. */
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
        }),
      ),
  };
}
