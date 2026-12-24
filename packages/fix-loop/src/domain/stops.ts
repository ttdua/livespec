import type { Build, StopReason } from "./build.ts";
import type { LoopChange, LoopUnit } from "./facts.ts";
import type { ReviewDispatch } from "./review-dispatch.ts";

/** The reason the stored facts give to stop a build; a paused change gives none. */
export function stopFor(i: {
  readonly build: Build;
  readonly change: LoopChange | undefined;
  readonly unit: LoopUnit | undefined;
}): StopReason | undefined {
  const { build, change, unit } = i;
  if (change?.stage !== "started") return "change-closed";
  if (change.lastInterruptAt !== undefined && change.lastInterruptAt > build.dispatchedAt) {
    return "interrupted";
  }
  if (change.phase?.kind !== "build") return "phase-left";
  if (unit === undefined || unit.dropped || unit.digest !== build.digest) return "unit-changed";
  return undefined;
}

/** The reason the stored facts give to stop a review dispatch; a paused change gives none. */
export function reviewStopFor(
  dispatch: ReviewDispatch,
  change: LoopChange | undefined,
): StopReason | undefined {
  if (change?.stage !== "started") return "change-closed";
  if (change.lastInterruptAt !== undefined && change.lastInterruptAt > dispatch.openedAt) {
    return "interrupted";
  }
  const { phase } = change;
  const same = phase?.id === dispatch.phaseId && phase.iteration === dispatch.iteration;
  return same ? undefined : "phase-left";
}
