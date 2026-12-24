import type { SessionId } from "@livespec/contracts";
import type { NewEffect } from "@livespec/store";
import { isDeepStrictEqual } from "node:util";
import type { ReviewDispatch } from "../domain/review-dispatch.ts";
import { inUnit, readRepo } from "./build-store.ts";
import type { FixLoopServiceDeps } from "./deps.ts";

type Store = Pick<FixLoopServiceDeps, "db" | "clock">;

export const isActive = (d: ReviewDispatch): boolean =>
  d.state.kind === "opening" || d.state.kind === "running";

/** Changes a dispatch that is still being opened, keeping what was stored meanwhile. */
export function updateOpening(
  deps: Store,
  sessionId: SessionId,
  change: (current: ReviewDispatch) => ReviewDispatch,
): Promise<void> {
  return inUnit(deps, async (repo) => {
    const current = await repo.review(sessionId);
    if (current?.state.kind === "opening") await repo.putReview(change(current));
  });
}

/** Writes `after` and `effects` in one transaction, only when the stored record is `before`. */
export function replaceReview(
  deps: Store,
  before: ReviewDispatch,
  after: ReviewDispatch,
  effects: readonly NewEffect[] = [],
): Promise<"written" | "moved"> {
  return inUnit(deps, async (repo, uow) => {
    if (!isDeepStrictEqual(await repo.review(before.sessionId), before)) return "moved";
    await repo.putReview(after);
    for (const effect of effects) await uow.enqueueEffect(effect);
    return "written";
  });
}

export async function activeReviewsOfChange(
  deps: Pick<FixLoopServiceDeps, "db">,
  changeId: ReviewDispatch["changeId"],
): Promise<readonly ReviewDispatch[]> {
  return (await readRepo(deps).activeReviews()).filter((d) => d.changeId === changeId);
}

/** Stores why the launch of the dispatch is blocked, when it is active and has no reason yet. */
export async function recordBlocked(
  deps: Store,
  taskId: string,
  blocked: "no-model" | "no-sandbox",
): Promise<SessionId | undefined> {
  const found = await readRepo(deps).reviewByTask(taskId);
  if (found === undefined) return undefined;
  return inUnit(deps, async (repo) => {
    const current = await repo.review(found.sessionId);
    if (current === undefined || !isActive(current)) return undefined;
    if (current.blocked === undefined) await repo.putReview({ ...current, blocked });
    return current.sessionId;
  });
}
