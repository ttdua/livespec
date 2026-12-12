import {
  domainError,
  err,
  ok,
  validateBuildModeDecision,
  validateModelScoring,
  validateSessionDecision,
  type Async,
  type BuildModeDecision,
  type BuildModeRequest,
  type DeciderErrorCode,
  type ModelScoring,
  type ModelScoringRequest,
  type Result,
  type SessionDecision,
  type SessionDecisionRequest,
  type Tracer,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import { orRules } from "@livespec/decider";
import type { DecisionKind } from "../domain/records.ts";
import type { AskEntries } from "./ask-entries.ts";
import type { DecisionDraft, DecisionRecorder } from "./decision-events.ts";
import { sessionRequestFor } from "./requests.ts";
import type { DecisionContext, DecisionOutcome, DecisionResult } from "./types.ts";
import type { WalkResult } from "./walk.ts";

type Deps = { ask: AskEntries; recorder: DecisionRecorder; tracer: Tracer };

export type Decisions = {
  session: (
    req: SessionDecisionRequest,
    ctx: DecisionContext,
    rules: () => SessionDecision,
  ) => DecisionResult<SessionDecision>;
  buildMode: (
    req: BuildModeRequest,
    ctx: DecisionContext,
    rules: () => BuildModeDecision,
  ) => DecisionResult<BuildModeDecision>;
  scoring: (req: ModelScoringRequest, ctx: DecisionContext) => DecisionResult<ModelScoring>;
};

/** An entry answer is checked again here, so an unoffered value never reaches the result. */
function checked<T>(
  run: Async<T, DeciderErrorCode>,
  validate: (answer: unknown) => Result<T, { code: string; message: string }>,
): Async<T, DeciderErrorCode> {
  return run.then((result) => {
    if (!result.ok) return result;
    const valid = validate(result.value);
    return valid.ok ? valid : err(domainError("invalid-answer", valid.error.message));
  });
}

const walked = <T>(w: WalkResult<T>): Result<T, { code: "unavailable"; message: string }> =>
  w.value === undefined
    ? err(domainError("unavailable", "no decider entry answered"))
    : ok(w.value);

export function createDecisions(deps: Deps): Decisions {
  const { ask, recorder, tracer } = deps;

  /** Records and publishes the decision; `outcome` is the result for the caller. */
  async function finish<T extends { reason: string }>(
    kind: DecisionKind,
    ctx: DecisionContext,
    requestId: string,
    w: WalkResult<T>,
    rules: (() => T) | undefined,
    span: { setAttribute(k: string, v: string): void },
  ): DecisionResult<T> {
    const picked = rules === undefined ? undefined : orRules(walked(w), rules);
    const value: T | undefined = picked === undefined ? w.value : picked.value;
    const entry = value !== undefined && w.value === undefined ? "rules" : (w.entry ?? "rules");
    const draft: DecisionDraft = {
      projectId: ctx.projectId,
      ...(ctx.changeId === undefined ? {} : { changeId: ctx.changeId }),
      ...(ctx.sessionId === undefined ? {} : { sessionId: ctx.sessionId }),
      kind,
      requestId,
      entry,
      failedEntries: w.failed,
      answer: value ?? null,
      reason: value?.reason ?? "every decider entry failed",
    };
    const stored = await recorder.commit(draft);
    span.setAttribute("decider.entry", entry);
    if (!stored.ok) return err(domainError("store-failed", stored.error.message));
    if (value === undefined) {
      return err(domainError("unavailable", "no decider entry answered"));
    }
    const outcome: DecisionOutcome<T> = {
      value,
      source: entry === "rules" ? "rules" : "decider",
      entry,
      failedEntries: w.failed,
      recordId: stored.value.id,
    };
    return ok(outcome);
  }

  return {
    session: (req, ctx, rules) =>
      traced(tracer, "deciders.session", {}, async (span) => {
        const request = sessionRequestFor(req, ctx);
        const w = await ask("session", (port) =>
          checked(port.decideSession(request), (a) => validateSessionDecision(request, a)),
        );
        return finish("session", ctx, req.requestId, w, rules, span);
      }),
    buildMode: (req, ctx, rules) =>
      traced(tracer, "deciders.build-mode", {}, async (span) => {
        const w = await ask("build-mode", (port) =>
          checked(port.decideBuildMode(req), (a) => validateBuildModeDecision(req, a)),
        );
        return finish("build-mode", ctx, req.requestId, w, rules, span);
      }),
    scoring: (req, ctx) =>
      traced(tracer, "deciders.scoring", {}, async (span) => {
        const w = await ask("scoring", (port) =>
          checked(port.scoreModel(req), (a) => validateModelScoring(req, a)),
        );
        return finish("scoring", ctx, req.requestId, w, undefined, span);
      }),
  };
}
