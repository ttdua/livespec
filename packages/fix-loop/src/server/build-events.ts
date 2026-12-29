import type { ChangeId, SessionId, UnitId } from "@livespec/contracts";
import { closedReason, latestSession } from "./build-facts.ts";
import { readRepo, recordSessionStop, recordStops } from "./build-store.ts";
import type { LoopRuntime } from "./deps.ts";

/**
 * What the handlers may do: record a stop in the store and ask for a step. They never wait for
 * the session pool, which publishes `session.ended` inside the session's own chain.
 */
export type LoopSignals = {
  request(key: string): void;
  /** Asks for a step that a recorded stop must not wait for. */
  runNow(key: string): void;
  /**
   * Follows a listener's work to its end, so that it can be awaited, its failure logged and the
   * work run again.
   */
  follow(work: () => Promise<void>): void;
};

async function stopChange(
  rt: LoopRuntime,
  to: LoopSignals,
  changeId: ChangeId,
  leftBuildAt?: Date,
): Promise<void> {
  const stopped = new Set<UnitId>();
  const units = await recordStops(rt, changeId, leftBuildAt, (id) => {
    stopped.add(id);
  });
  for (const unitId of units) {
    if (stopped.has(unitId)) to.runNow(unitId);
    else to.request(unitId);
  }
}

/**
 * A closed implementer stops its build, unless its task has a newer session; a dead one is replaced
 * by the step.
 */
async function sessionEnded(
  rt: LoopRuntime,
  to: LoopSignals,
  s: SessionId,
  closed: boolean,
): Promise<void> {
  const taskId = await rt.sessions.taskOf(s);
  if (taskId === undefined) return;
  const build = await readRepo(rt).buildByTask(taskId);
  if (build === undefined) return;
  if (closed) {
    await stopChange(rt, to, build.changeId);
    const latest = await latestSession(rt, build, taskId);
    const reason = latest?.id === s ? closedReason(latest) : undefined;
    const unitId = reason && (await recordSessionStop(rt, taskId, reason));
    if (unitId !== undefined) return to.runNow(unitId);
  }
  to.request(build.unitId);
}

function subscribeStops(rt: LoopRuntime, to: LoopSignals): (() => void)[] {
  const changed = (e: { readonly payload: { readonly changeId: ChangeId } }) =>
    stopChange(rt, to, e.payload.changeId);
  return [
    rt.bus.subscribe("change.interrupted", changed),
    rt.bus.subscribe("change.abandoned", changed),
    rt.bus.subscribe("change.merged", changed),
    rt.bus.subscribe("change.resumed", changed),
    rt.bus.subscribe("units.changed", changed),
    rt.bus.subscribe("change.phase-entered", (e) => {
      const left = e.payload.phaseKind === "build" ? undefined : e.occurredAt;
      return stopChange(rt, to, e.payload.changeId, left);
    }),
  ];
}

/** Subscribes the builds to what moves them; returns the unsubscribe. */
export function attachBuildEvents(rt: LoopRuntime, to: LoopSignals): () => void {
  const stops = [
    ...subscribeStops(rt, to),
    rt.bus.subscribe("session.ended", (e) =>
      sessionEnded(rt, to, e.payload.sessionId, e.payload.reason === "closed"),
    ),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
