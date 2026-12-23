import type { Span } from "@livespec/contracts";
import { storedId } from "@livespec/store";
import type { LoopSession } from "../domain/facts.ts";
import { inputKeys } from "../domain/input-keys.ts";
import type { ReviewDispatch } from "../domain/review-dispatch.ts";
import { reviewStopFor } from "../domain/stops.ts";
import { verification } from "../domain/verification.ts";
import { closedReason, isOpen } from "./build-facts.ts";
import { readRepo } from "./build-store.ts";
import type { LoopRuntime } from "./deps.ts";
import { reviewReminder } from "./message-text.ts";
import { cancelDispatch, closeDispatch, endCompleted, roundOf } from "./review-end.ts";
import { isActive, replaceReview } from "./review-store.ts";

type Running = ReviewDispatch & {
  readonly state: Extract<ReviewDispatch["state"], { kind: "running" }>;
};
type Step = { readonly dispatch: Running; readonly span: Span };

/** What the agents did with the work. */
type Result = {
  /** Ends the dispatch; absent while the work is not done. */
  readonly end?: () => Promise<unknown>;
  readonly roundCancelled: boolean;
};

async function resultOf(
  rt: LoopRuntime,
  d: ReviewDispatch,
  sessions: readonly LoopSession[],
): Promise<Result> {
  if (d.work.kind === "reviewer") {
    const round = await roundOf(rt, d);
    if (round?.state !== "completed") return { roundCancelled: round?.state !== "open" };
    return { end: () => endCompleted(rt, d, round), roundCancelled: false };
  }
  const rounds = await rt.reviews.ofChange(d.changeId);
  const verdicts = verification({
    findingIds: d.work.findingIds,
    findings: rounds.flatMap((r) => r.findings),
    sessions: sessions.map((s) => s.id),
  });
  if (verdicts === undefined) return { roundCancelled: false };
  const state = { kind: "ended", at: rt.clock.now() } as const;
  const end = () => closeDispatch(rt, d, state, { kind: "verified", verdicts });
  return { end, roundCancelled: false };
}

/** Why the dispatch cannot go on, when no stop explains it. */
function failureOf(
  d: ReviewDispatch,
  result: Result,
  latest: LoopSession | undefined,
): string | undefined {
  if (d.blocked !== undefined) return d.blocked;
  if (result.roundCancelled) return "round-cancelled";
  return latest === undefined || latest.state === "failed" ? "session-lost" : undefined;
}

async function cancel(
  rt: LoopRuntime,
  s: Step,
  reason: string,
  tell: "cancelled" | "stopped",
): Promise<"again"> {
  if ((await cancelDispatch(rt, s.dispatch, reason, tell)) !== "cancelled") return "again";
  s.span.setAttribute("error.code", reason);
  rt.logger.info("fix loop review cancelled", {
    changeId: s.dispatch.changeId,
    sessionId: s.dispatch.sessionId,
    code: reason,
  });
  return "again";
}

/** One reminder, then the cancel. */
async function afterTurn(rt: LoopRuntime, s: Step, session: LoopSession): Promise<"again"> {
  const d = s.dispatch;
  if (d.state.reminded) return cancel(rt, s, "no-report", "cancelled");
  const sent = await rt.sessions.enqueue(session.id, {
    projectId: d.projectId,
    class: "instruction",
    text: reviewReminder(d.work.kind),
    key: inputKeys.reviewReminder(d.taskId),
  });
  if (!sent.ok) throw new Error(`review reminder refused: ${sent.error.code}`);
  await replaceReview(rt, d, { ...d, state: { kind: "running", reminded: true } });
  return "again";
}

/** Whether a result or a stop or pause of the change has arrived since the step read them. */
async function overtaken(
  rt: LoopRuntime,
  d: ReviewDispatch,
  sessions: readonly LoopSession[],
): Promise<boolean> {
  const change = await rt.changes.get(d.changeId);
  if (reviewStopFor(d, change) !== undefined || change?.paused !== false) return true;
  return (await resultOf(rt, d, sessions)).end !== undefined;
}

/**
 * One reminder once the subagent is quiet, then the cancel. The facts are read again after the
 * pool answered, so that what arrived meanwhile is not missed.
 */
async function idleSubagent(
  rt: LoopRuntime,
  s: Step,
  session: LoopSession,
  sessions: readonly LoopSession[],
): Promise<"again" | "wait"> {
  if (!(await rt.sessions.isQuiet(session.id))) return "wait";
  if (await overtaken(rt, s.dispatch, sessions)) return "again";
  return afterTurn(rt, s, session);
}

/** A finished result ends the dispatch; else a stop, a failure or the end of a turn moves it. */
async function running(rt: LoopRuntime, s: Step): Promise<"again" | "wait"> {
  const d = s.dispatch;
  const change = await rt.changes.get(d.changeId);
  const sessions = await rt.sessions.ofTask(d.changeId, d.taskId);
  const latest = sessions.at(-1);
  const result = await resultOf(rt, d, sessions);
  if (result.end !== undefined) {
    await result.end();
    return "again";
  }
  const stop = reviewStopFor(d, change) ?? closedReason(latest);
  if (stop !== undefined) return cancel(rt, s, stop, "stopped");
  const failure = failureOf(d, result, latest);
  if (failure !== undefined) return cancel(rt, s, failure, "cancelled");
  if (change?.paused !== false || latest === undefined || !isOpen(latest)) return "wait";
  return idleSubagent(rt, s, latest, sessions);
}

const isRunning = (d: ReviewDispatch): d is Running => d.state.kind === "running";

const dispatchOfKey = (rt: LoopRuntime, key: string): Promise<ReviewDispatch | undefined> =>
  readRepo(rt).review(storedId("session", "fix loop review driver", key));

function attributesOf({ changeId, work }: ReviewDispatch): Record<string, string> {
  const unit = work.kind === "reviewer" && work.subject.kind === "unit" ? work.subject : undefined;
  return { "change.id": changeId, ...(unit ? { "unit.id": unit.unitId } : {}) };
}

/**
 * The next step of a review dispatch, keyed by its session id. A dispatch that is being opened
 * with no command behind it is cancelled.
 */
export async function reviewStep(rt: LoopRuntime, key: string): Promise<"again" | "wait"> {
  const unattended = rt.opening.watch(storedId("session", "fix loop review driver", key));
  const dispatch = await dispatchOfKey(rt, key);
  if (dispatch === undefined || !isActive(dispatch)) return "wait";
  return rt.tracer.span(
    "fix_loop.review",
    async (span) => {
      if (isRunning(dispatch)) return running(rt, { dispatch, span });
      if (!unattended()) return "wait";
      await cancelDispatch(rt, dispatch, "session-unavailable", "nothing");
      return "again";
    },
    attributesOf(dispatch),
  );
}

/** Cancels a dispatch whose step kept failing; false when its step has to run again. */
export async function cancelFailedReview(rt: LoopRuntime, key: string): Promise<boolean> {
  const dispatch = await dispatchOfKey(rt, key);
  if (dispatch === undefined || !isActive(dispatch)) return false;
  return rt.tracer.span(
    "fix_loop.cancel_review",
    async (span) => {
      const written = await cancelDispatch(rt, dispatch, "internal-error", "cancelled");
      if (written === "cancelled") span.setAttribute("error.code", "internal-error");
      return written !== "moved";
    },
    attributesOf(dispatch),
  );
}
