import type { ChangeId, SessionId } from "@livespec/contracts";
import type { NewEffect } from "@livespec/store";
import type { LoopRound } from "../domain/facts.ts";
import { inputKeys } from "../domain/input-keys.ts";
import type { ReviewDispatch } from "../domain/review-dispatch.ts";
import { verification, type FindingVerdict } from "../domain/verification.ts";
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

/** `verification` of the findings of a verifier dispatch, as the stored rounds hold them. */
export async function verdictsOf(
  deps: FixLoopServiceDeps,
  d: ReviewDispatch,
  sessions: readonly SessionId[],
): Promise<readonly FindingVerdict[] | undefined> {
  if (d.work.kind !== "verifier") return undefined;
  const rounds = await deps.reviews.ofChange(d.changeId);
  const findings = rounds.flatMap((r) => r.findings);
  return verification({ findingIds: d.work.findingIds, findings, sessions });
}

/** Ends the dispatch of a verifier that is done and tells the main agent. */
export function endVerified(
  deps: FixLoopServiceDeps,
  d: ReviewDispatch,
  verdicts: readonly FindingVerdict[],
  outdated: boolean,
): Promise<"written" | "moved"> {
  const state = { kind: "ended", at: deps.clock.now() } as const;
  return closeDispatch(deps, d, state, {
    kind: "verified",
    verdicts,
    ...(outdated ? { outdated } : {}),
  });
}

/**
 * Ends a verifier dispatch that is done; `undefined` while it is not, and, with `needsVerdict`,
 * when every finding was closed without a verdict.
 */
async function endIfVerified(
  deps: FixLoopServiceDeps,
  d: ReviewDispatch,
  needsVerdict: boolean,
): Promise<"written" | "moved" | undefined> {
  if (d.work.kind !== "verifier") return undefined;
  const sessions = await deps.sessions.ofTask(d.changeId, d.taskId);
  const ids = sessions.map((s) => s.id);
  const verdicts = await verdictsOf(deps, d, ids);
  if (verdicts === undefined) return undefined;
  if (needsVerdict && verdicts.every((v) => v.verdict === undefined)) return undefined;
  const { headSha } = d.work;
  const outdated =
    headSha !== undefined && (await isKnownToHaveMovedPast(deps, d.changeId, headSha));
  return endVerified(deps, d, verdicts, outdated);
}

/**
 * Cancels the open round of the dispatch, then the dispatch; a dispatch whose round is completed,
 * or whose findings all have a verdict or are closed, ends instead, answered `ended`. `tell` names
 * the message of a cancel; `nothing` is for a dispatch that is still being opened, which is
 * cancelled when no verdict was given at all. `moved` when the record changed meanwhile.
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
  const verified = await endIfVerified(deps, d, tell === "nothing");
  if (verified !== undefined) return verified === "written" ? "ended" : "moved";
  const message: ReviewEnd | undefined =
    tell === "nothing"
      ? undefined
      : { kind: tell, work: d.work.kind, ...(round ? { round: round.number } : {}), reason };
  const state = { kind: "cancelled", reason, at: deps.clock.now() } as const;
  return (await closeDispatch(deps, d, state, message)) === "written" ? "cancelled" : "moved";
}
