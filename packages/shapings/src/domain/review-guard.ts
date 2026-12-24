import { ok, type DomainError, type RequestId, type Result } from "@livespec/contracts";
import { refuse } from "./decision.ts";
import type { Actor, Shaping, ShapingErrorCode } from "./shaping.ts";

export type ReviewOp = "approve" | "request-changes" | "decline";

/** Refusals in order: actor-not-allowed, shaping-closed, not-in-review. */
export function checkReviewDecision(
  shaping: Shaping,
  actor: Actor,
  op: ReviewOp,
): Result<Shaping, DomainError<ShapingErrorCode>> {
  if (actor !== "user") return refuse("actor-not-allowed", `${op} is a user action`);
  const { state } = shaping;
  if (state.stage === "approved" || state.stage === "declined") {
    return refuse("shaping-closed", "the shaping is closed");
  }
  if (op !== "decline" && !(state.stage === "active" && state.review !== undefined)) {
    return refuse("not-in-review", "the brief is not in review");
  }
  return ok(shaping);
}

/** Refuses with `not-in-review` when the Shaping is not in review under `requestId`. */
export function checkAnsweredReview(
  shaping: Shaping,
  requestId: RequestId,
): Result<Shaping, DomainError<ShapingErrorCode>> {
  const { state } = shaping;
  if (state.stage !== "active" || state.review?.requestId !== requestId) {
    return refuse("not-in-review", "the brief is not in review under this request");
  }
  return ok(shaping);
}

/** Findings, related issues and briefs need an active Shaping outside review. */
export function checkRecording(shaping: Shaping): Result<Shaping, DomainError<ShapingErrorCode>> {
  const { state } = shaping;
  if (state.stage === "queued") return refuse("shaping-queued", "the shaping is queued");
  if (state.stage !== "active") return refuse("shaping-closed", "the shaping is closed");
  if (state.review !== undefined) return refuse("brief-in-review", "the brief is in review");
  return ok(shaping);
}
