import type { SessionId } from "@livespec/contracts";
import type { LoopSignals } from "./build-events.ts";
import { readRepo, recordSessionStop } from "./build-store.ts";
import type { LoopRuntime } from "./deps.ts";
import { recordBlocked } from "./review-store.ts";

type Signals = { readonly builds: LoopSignals; readonly reviews: LoopSignals };

async function requestBuildOf(rt: LoopRuntime, to: Signals, taskId: string): Promise<void> {
  const build = await readRepo(rt).buildByTask(taskId);
  if (build !== undefined) to.builds.request(build.unitId);
}

async function turnEnded(rt: LoopRuntime, to: Signals, s: SessionId): Promise<void> {
  const taskId = await rt.sessions.taskOf(s);
  if (taskId === undefined) return;
  await requestBuildOf(rt, to, taskId);
  const dispatch = await readRepo(rt).reviewByTask(taskId);
  if (dispatch !== undefined) to.reviews.request(dispatch.sessionId);
}

/** A build may wait for the launch of its session. */
async function launched(rt: LoopRuntime, to: Signals, s: SessionId): Promise<void> {
  const taskId = await rt.sessions.taskOf(s);
  if (taskId !== undefined) await requestBuildOf(rt, to, taskId);
}

async function launchBlocked(
  rt: LoopRuntime,
  to: Signals,
  s: SessionId,
  reason: "no-model" | "no-sandbox",
): Promise<void> {
  const taskId = await rt.sessions.taskOf(s);
  if (taskId === undefined) return;
  const unitId = await recordSessionStop(rt, taskId, reason);
  if (unitId !== undefined) to.builds.runNow(unitId);
  const sessionId = await recordBlocked(rt, taskId, reason);
  if (sessionId !== undefined) to.reviews.runNow(sessionId);
}

/**
 * Subscribes the builds and reviews to the ended turns and blocked launches of the pool, and the
 * builds to its launched sessions, one lookup per signal; returns the unsubscribe.
 */
export function attachSessionListeners(rt: LoopRuntime, to: Signals): () => void {
  const stops = [
    rt.turnEnds((s) => to.builds.follow(() => turnEnded(rt, to, s))),
    rt.bus.subscribe("session.created", (e) =>
      to.builds.follow(() => launched(rt, to, e.payload.sessionId)),
    ),
    rt.launchBlocks((s, reason) => to.builds.follow(() => launchBlocked(rt, to, s, reason))),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
