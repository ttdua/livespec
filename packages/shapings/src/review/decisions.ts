import {
  err,
  type Async,
  type DomainEvent,
  type RequestId,
  type ShapingId,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import type { UnitOfWork } from "@livespec/store";
import { referenceVersion } from "../domain/reference-version.ts";
import { checkAnsweredReview, checkReviewDecision, type ReviewOp } from "../domain/review-guard.ts";
import type { Shaping, ShapingErrorCode } from "../domain/shaping.ts";
import { prepareApproval, type ApprovalInput } from "../server/approve.ts";
import { prepareRequestChanges } from "../server/commands.ts";
import { unitRepo, type ShapingsServiceDeps } from "../server/deps.ts";
import {
  commandInUnit,
  Rollback,
  unitCtxOf,
  type Prepared,
  type ShapingResult,
  type UnitCtx,
} from "../server/run-command.ts";
import type { ShapingsDb } from "../store/schema.ts";

/**
 * The review request the user answered, and the limit of active Shapings, which the caller
 * reads before it opens its transaction.
 */
export type ReviewDecisionRequest = Readonly<{
  shapingId: ShapingId;
  requestId: RequestId;
  limit: number;
}>;

/** Runs `prepare` as the user when the Shaping is in review under the answered request. */
async function decideInUnit<DB extends ShapingsDb>(
  ctx: UnitCtx<DB>,
  req: ReviewDecisionRequest,
  decision: Readonly<{
    spanName: string;
    op: ReviewOp;
    prepare: (ctx: UnitCtx<DB>, before: Shaping) => Promise<ShapingResult<Prepared>>;
  }>,
): Promise<ShapingResult<Shaping>> {
  const { spanName, op, prepare } = decision;
  return traced(ctx.deps.tracer, spanName, { "shaping.id": req.shapingId }, async (span) => {
    try {
      return await commandInUnit(ctx, span, req.shapingId, async (unitCtx, before) => {
        const allowed = checkReviewDecision(before, unitCtx.f.actor, op);
        if (!allowed.ok) return allowed;
        const answered = checkAnsweredReview(before, req.requestId);
        if (!answered.ok) return answered;
        return prepare(unitCtx, before);
      });
    } catch (error) {
      if (error instanceof Rollback) return err(error.error);
      throw error;
    }
  });
}

/**
 * Approves the brief in review as the user, inside the caller's `unit`: applies the reviewed
 * proposal, creates and amends its changes with the notes and comments, stores the approved brief
 * and activates queued Shapings. A refusal may already have written, so the caller must
 * roll `unit` back on it. Events are recorded on `unit`; the caller publishes them after commit.
 */
export const approveInUnit = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  unit: UnitOfWork<DB, DomainEvent>,
  req: ReviewDecisionRequest & ApprovalInput,
): Async<Shaping, ShapingErrorCode> =>
  decideInUnit(unitCtxOf(deps, unit, "user", req.limit), req, {
    spanName: "shapings.approve",
    op: "approve",
    prepare: prepareApproval(req),
  });

/**
 * Ends the review with the user's `note` and starts the next round, inside the caller's `unit`.
 * A refusal may already have written, so the caller must roll `unit` back on it. Events are
 * recorded on `unit`; the caller publishes them after commit.
 */
export const requestChangesInUnit = <DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  unit: UnitOfWork<DB, DomainEvent>,
  req: ReviewDecisionRequest & Readonly<{ note: string }>,
): Async<Shaping, ShapingErrorCode> =>
  decideInUnit(unitCtxOf(deps, unit, "user", req.limit), req, {
    spanName: "shapings.requestChanges",
    op: "request-changes",
    prepare: prepareRequestChanges(req.note),
  });

/** The reference version of a Shaping read through `unit`; `undefined` for an unknown Shaping. */
export async function shapingVersionInUnit<DB extends ShapingsDb>(
  deps: ShapingsServiceDeps<DB>,
  unit: UnitOfWork<DB, DomainEvent>,
  id: ShapingId,
): Promise<number | undefined> {
  const repo = unitRepo(deps, unit);
  if ((await repo.get(id)) === undefined) return undefined;
  return referenceVersion(await repo.timeline(id));
}
