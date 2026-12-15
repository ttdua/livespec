import type { Async, ChangeId, SessionId } from "@livespec/contracts";
import type { ClassifyPatch } from "../domain/plan.ts";
import type { UnitsErrorCode, UnitsView } from "../domain/unit.ts";
import type { UnitsServiceDeps } from "./deps.ts";
import * as plan from "./plan-commands.ts";
import { listUnits } from "./reads.ts";

export type WritePlanContext = {
  readonly actor: "agent" | "application";
  readonly sessionId?: SessionId;
};

/**
 * The units service. `start`, `finish`, `requestAmendment` and `exitIssues` are added with
 * their commands; every method runs in a span `units.<name>`.
 */
export type UnitsService = {
  writePlan(
    changeId: ChangeId,
    raw: unknown,
    ctx: WritePlanContext,
  ): Async<UnitsView, UnitsErrorCode>;
  classify(
    changeId: ChangeId,
    unitName: string,
    patch: ClassifyPatch,
  ): Async<UnitsView, UnitsErrorCode>;
  checkBase(changeId: ChangeId): Promise<void>;
  lock(changeId: ChangeId): Promise<void>;
  unlock(changeId: ChangeId): Promise<void>;
  listUnits(changeId: ChangeId): Promise<UnitsView>;
};

export function createUnitsService(deps: UnitsServiceDeps): UnitsService {
  return {
    // The plan stores no actor or session; the context is part of the command's contract.
    writePlan: (changeId, raw) => plan.writePlan(deps, changeId, raw),
    classify: (changeId, unitName, patch) => plan.classify(deps, changeId, unitName, patch),
    checkBase: (changeId) => plan.checkBase(deps, changeId),
    lock: (changeId) => plan.lock(deps, changeId),
    unlock: (changeId) => plan.unlock(deps, changeId),
    listUnits: (changeId) =>
      deps.tracer.span("units.listUnits", () => listUnits(deps, changeId), {
        "change.id": changeId,
      }),
  };
}
