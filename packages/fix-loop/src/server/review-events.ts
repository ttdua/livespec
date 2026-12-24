import type { ChangeId, SessionId } from "@livespec/contracts";
import type { LoopSignals } from "./build-events.ts";
import { readRepo } from "./build-store.ts";
import type { LoopRuntime } from "./deps.ts";
import { activeReviewsOfChange } from "./review-store.ts";

async function ofChange(
  rt: LoopRuntime,
  changeId: ChangeId,
  ask: (key: string) => void,
): Promise<void> {
  for (const d of await activeReviewsOfChange(rt, changeId)) ask(d.sessionId);
}

async function ofSession(rt: LoopRuntime, to: LoopSignals, s: SessionId): Promise<void> {
  const taskId = await rt.sessions.taskOf(s);
  if (taskId === undefined) return;
  const dispatch = await readRepo(rt).reviewByTask(taskId);
  if (dispatch !== undefined) to.request(dispatch.sessionId);
}

/** Subscribes the review dispatches to what moves them; returns the unsubscribe. */
export function attachReviewEvents(rt: LoopRuntime, to: LoopSignals): () => void {
  const now = (e: { readonly payload: { readonly changeId: ChangeId } }) =>
    ofChange(rt, e.payload.changeId, (key) => to.runNow(key));
  const later = (e: { readonly payload: { readonly changeId: ChangeId } }) =>
    ofChange(rt, e.payload.changeId, (key) => to.request(key));
  const stops = [
    rt.bus.subscribe("change.interrupted", now),
    rt.bus.subscribe("change.phase-entered", now),
    rt.bus.subscribe("change.abandoned", now),
    rt.bus.subscribe("change.merged", now),
    rt.bus.subscribe("change.resumed", later),
    rt.bus.subscribe("review.finished", later),
    rt.bus.subscribe("reviews.changed", later),
    rt.bus.subscribe("session.ended", (e) => ofSession(rt, to, e.payload.sessionId)),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
