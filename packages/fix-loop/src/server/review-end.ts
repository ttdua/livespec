import type { ChangeId } from "@livespec/contracts";
import type { NewEffect } from "@livespec/store";
import type { LoopRound } from "../domain/facts.ts";
import { inputKeys } from "../domain/input-keys.ts";
import type { ReviewDispatch } from "../domain/review-dispatch.ts";
import type { FixLoopServiceDeps } from "./deps.ts";
import { closeReviewEffect, messageEffect } from "./effects.ts";
import { errorName } from "./error-name.ts";
import { reviewEndMessage, type ReviewEnd } from "./message-text.ts";
import { replaceReview } from "./review-store.ts";

/** The round a reviewer dispatch opened, also when its id was not stored yet. */
export async function roundOf(
  deps: FixLoopServiceDeps,
  d: ReviewDispatch,
): Promise<LoopRound | undefined> {
  const { work } = d;
  if (work.kind !== "reviewer") return undefined;
  const rounds = await deps.reviews.ofChange(d.changeId);
  return rounds.find((r) =>
    work.roundId === undefined ? r.reviewerSession === d.sessionId : r.id === work.roundId,
  );
}

/**
 * In one transaction, gives the dispatch its final state, closes its sessions and sends `message`
 * when there is one. `moved` when the stored record is no longer `d`.
 */
export function closeDispatch(
  deps: FixLoopServiceDeps,
  d: ReviewDispatch,
  state: Extract<ReviewDispatch["state"], { kind: "ended" | "cancelled" }>,
  message?: ReviewEnd,
): Promise<"written" | "moved"> {
  const effects: NewEffect[] = [closeReviewEffect(d.changeId, d.taskId)];
  if (message !== undefined) {
    const key = inputKeys.reviewEnd(d.sessionId);
    effects.push(messageEffect(d.changeId, reviewEndMessage(message), key));
  }
  return replaceReview(deps, d, { ...d, state }, effects);
}

/** Whether the head of the change is no longer `commit`. Throws when the head cannot be read. */
export async function hasMovedPast(
  deps: FixLoopServiceDeps,
  changeId: ChangeId,
  commit: string,
): Promise<boolean> {
  return (await deps.git.head(changeId)) !== commit;
}

/** `hasMovedPast`, answering false when the head cannot be read. */
async function isKnownToHaveMovedPast(
  deps: FixLoopServiceDeps,
  changeId: ChangeId,
  commit: string,
): Promise<boolean> {
  try {
    return await hasMovedPast(deps, changeId, commit);
  } catch (error) {
    deps.logger.warn("fix loop change head not read", {
      changeId,
      code: "head-unreadable",
      error: errorName(error),
    });
    return false;
  }
}

/** Ends the dispatch of a reviewer whose round is completed and tells the main agent. */
export function endCompleted(
  deps: FixLoopServiceDeps,
  d: ReviewDispatch,
  round: LoopRound,
  outdated: boolean,
): Promise<"written" | "moved"> {
  const state = { kind: "ended", at: deps.clock.now() } as const;
  return closeDispatch(deps, d, state, {
    kind: "completed",
    round: round.number,
    findings: round.findings.length,
    ...(outdated ? { outdated } : {}),
  });
}

/**
 * Cancels the open round of the dispatch, then the dispatch; a dispatch whose round is completed
 * ends instead, answered `ended`. `tell` names the message of a cancel. `moved` when the record
 * changed meanwhile.
 */
export async function cancelDispatch(
  deps: FixLoopServiceDeps,
  d: ReviewDispatch,
  reason: string,
  tell: "cancelled" | "stopped" | "nothing",
): Promise<"cancelled" | "ended" | "moved"> {
  let round = await roundOf(deps, d);
  if (round?.state === "open") {
    await deps.reviews.cancelRound(round.id, `the fix loop cancelled the round: ${reason}`);
    round = await roundOf(deps, d);
  }
  if (round?.state === "completed") {
    const outdated = await isKnownToHaveMovedPast(deps, d.changeId, round.headSha);
    return (await endCompleted(deps, d, round, outdated)) === "written" ? "ended" : "moved";
  }
  const message: ReviewEnd | undefined =
    tell === "nothing"
      ? undefined
      : { kind: tell, work: d.work.kind, ...(round ? { round: round.number } : {}), reason };
  const state = { kind: "cancelled", reason, at: deps.clock.now() } as const;
  return (await closeDispatch(deps, d, state, message)) === "written" ? "cancelled" : "moved";
}
