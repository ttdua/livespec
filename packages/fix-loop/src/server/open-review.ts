import {
  domainError,
  err,
  ok,
  type Async,
  type DomainError,
  type SessionId,
} from "@livespec/contracts";
import type { LoopChange } from "../domain/facts.ts";
import type { ReviewDispatch } from "../domain/review-dispatch.ts";
import { inUnit, readRepo } from "./build-store.ts";
import type { LoopRuntime } from "./deps.ts";
import { errorName } from "./error-name.ts";
import type { LoopOpenRequest } from "./ports.ts";
import { cancelDispatch } from "./review-end.ts";
import { updateOpening } from "./review-store.ts";

/** Asks for the step of a dispatch once its command has let go of it. */
export type Settle = (sessionId: SessionId) => void;

export type ReviewableChange = LoopChange & {
  readonly phase: NonNullable<LoopChange["phase"]>;
};

export const refuse = <C extends string>(code: C, details?: Record<string, unknown>) =>
  err(domainError(code, `the fix loop refused: ${code}`, details));

/** The change, when a subagent may review it now. */
export async function reviewableChange(
  rt: LoopRuntime,
  changeId: LoopChange["id"],
): Async<ReviewableChange, "change-not-active" | "change-paused" | "wrong-phase"> {
  const change = await rt.changes.get(changeId);
  if (change?.stage !== "started") return refuse("change-not-active");
  if (change.paused) return refuse("change-paused");
  const { phase } = change;
  if (phase?.kind !== "build" && phase?.kind !== "review") return refuse("wrong-phase");
  return ok({ ...change, phase });
}

/**
 * The record of a dispatch that is about to be opened. `at` is taken before the change was read,
 * so that a later interrupt is newer.
 */
export function openingDispatch(
  at: Date,
  change: ReviewableChange,
  reserved: { readonly sessionId: SessionId; readonly taskId: string },
  work: ReviewDispatch["work"],
): ReviewDispatch {
  return {
    ...reserved,
    changeId: change.id,
    projectId: change.projectId,
    phaseId: change.phase.id,
    iteration: change.phase.iteration,
    openedAt: at,
    work,
    state: { kind: "opening" },
  };
}

/** Takes back a dispatch whose caller gets no session; a failure is left to its step. */
async function abandon(rt: LoopRuntime, sessionId: SessionId): Promise<void> {
  try {
    const current = await readRepo(rt).review(sessionId);
    if (current?.state.kind !== "opening") return;
    await cancelDispatch(rt, current, "session-unavailable", "nothing");
  } catch (error) {
    rt.logger.warn("fix loop review not taken back", {
      sessionId,
      code: "abandon-failed",
      error: errorName(error),
    });
  }
}

/**
 * Stores the record, then runs `work`, which opens the dispatch. A record that `work` leaves
 * `opening` is cancelled by the step asked for afterwards.
 */
export async function withDispatch<T>(
  rt: LoopRuntime,
  dispatch: ReviewDispatch,
  settle: Settle,
  work: () => Async<T, string>,
): Async<T, string> {
  const leave = rt.opening.enter(dispatch.sessionId);
  try {
    await inUnit(rt, (repo) => repo.putReview(dispatch));
    return await work();
  } finally {
    leave();
    settle(dispatch.sessionId);
  }
}

/** Runs the launch; when it throws, takes back the round and answers `session-unavailable`. */
export async function launchOrTakeBack(
  rt: LoopRuntime,
  { sessionId, changeId }: ReviewDispatch,
  launch: () => Promise<void>,
): Async<void, "session-unavailable"> {
  try {
    await launch();
    return ok(undefined);
  } catch (error) {
    rt.logger.warn("fix loop review not opened", {
      changeId,
      sessionId,
      code: "session-unavailable",
      error: errorName(error),
    });
    await abandon(rt, sessionId);
    return refuse("session-unavailable");
  }
}

const unavailable = (step: string, refusal: DomainError<string>): Error =>
  new Error(`subagent ${step} refused: ${refusal.code}`);

/** Opens the session, gives it its task and marks the dispatch running; throws on a refusal. */
export async function startSubagent(
  rt: LoopRuntime,
  request: LoopOpenRequest,
  task: { readonly key: string; readonly text: string },
): Promise<void> {
  const opened = await rt.sessions.open(request);
  if (!opened.ok) throw unavailable("session", opened.error);
  const sent = await rt.sessions.enqueue(request.id, {
    projectId: request.projectId,
    class: "instruction",
    ...task,
  });
  if (!sent.ok) throw unavailable("task", sent.error);
  await updateOpening(rt, request.id, (current) => ({
    ...current,
    state: { kind: "running", reminded: false },
  }));
}
