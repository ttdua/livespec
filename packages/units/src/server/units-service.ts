import type { Async, ChangeId, SessionId, UnitId } from "@livespec/contracts";
import type { ClassifyPatch } from "../domain/plan.ts";
import type { Amendment, PlanIssue, Receipt, UnitsErrorCode, UnitsView } from "../domain/unit.ts";
import { requestAmendment, type AmendmentContext } from "./amendments.ts";
import type { UnitsServiceDeps } from "./deps.ts";
import * as evidence from "./evidence-commands.ts";
import type { EvidenceContext } from "./evidence-commands.ts";
import * as plan from "./plan-commands.ts";
import { exitIssues, listUnits, planReview, type ExitQuery } from "./reads.ts";
import type { PlanReason } from "../domain/review.ts";
import { resumeAnswers } from "./resume-answers.ts";

export type WritePlanContext = {
  readonly actor: "agent" | "application";
  readonly sessionId?: SessionId;
};

/** The units service; every method runs in a span `units.<name>`. */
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
  start(unitId: UnitId, ctx: EvidenceContext): Async<Receipt, UnitsErrorCode>;
  finish(unitId: UnitId, ctx: EvidenceContext): Async<Receipt, UnitsErrorCode>;
  requestAmendment(
    changeId: ChangeId,
    raw: unknown,
    ctx: AmendmentContext,
  ): Async<Amendment, UnitsErrorCode>;
  exitIssues(q: ExitQuery): Promise<readonly PlanIssue[]>;
  /** Why the plan needs the user, derived on read; nothing outside a plan phase or without a plan. */
  planReview(changeId: ChangeId): Promise<readonly PlanReason[]>;
  listUnits(changeId: ChangeId): Promise<UnitsView>;
  /**
   * Ends the stuck episodes that are over and applies the answers and withdrawals the event
   * handlers missed for the awaited requests of started changes. A failure is logged and left to
   * one `units.resume` effect, not thrown.
   */
  resumeAnswers(): Promise<void>;
};

export function createUnitsService(deps: UnitsServiceDeps): UnitsService {
  return {
    // The plan stores no actor or session; the context is part of the command's contract.
    writePlan: (changeId, raw) => plan.writePlan(deps, changeId, raw),
    classify: (changeId, unitName, patch) => plan.classify(deps, changeId, unitName, patch),
    checkBase: (changeId) => plan.checkBase(deps, changeId),
    lock: (changeId) => plan.lock(deps, changeId),
    unlock: (changeId) => plan.unlock(deps, changeId),
    start: (unitId, ctx) => evidence.start(deps, unitId, ctx),
    finish: (unitId, ctx) => evidence.finish(deps, unitId, ctx),
    requestAmendment: (changeId, raw, ctx) => requestAmendment(deps, changeId, raw, ctx),
    exitIssues: (q) =>
      deps.tracer.span("units.exitIssues", () => exitIssues(deps, q), {
        "change.id": q.changeId,
      }),
    planReview: (changeId) =>
      deps.tracer.span("units.planReview", () => planReview(deps, changeId), {
        "change.id": changeId,
      }),
    listUnits: (changeId) =>
      deps.tracer.span("units.listUnits", () => listUnits(deps, changeId), {
        "change.id": changeId,
      }),
    resumeAnswers: () => deps.tracer.span("units.resumeAnswers", () => resumeAnswers(deps)),
  };
}
