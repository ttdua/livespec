import type { ChangeId, SessionId, UnitId } from "@livespec/contracts";
import { readRepo, recordSessionStop, recordStops } from "./build-store.ts";
import type { LoopRuntime } from "./deps.ts";

/**
 * What the handlers may do: record a stop in the store and ask for a step. They never wait for
 * the session pool, which publishes `session.ended` inside the session's own chain.
 */
export type BuildSignals = {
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
  to: BuildSignals,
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

async function turnEnded(rt: LoopRuntime, to: BuildSignals, s: SessionId): Promise<void> {
  const taskId = await rt.sessions.taskOf(s);
  if (taskId === undefined) return;
  const build = await readRepo(rt).buildByTask(taskId);
  if (build !== undefined) to.request(build.unitId);
}

/** A closed implementer stops its build; a dead one is replaced by the step. */
async function sessionEnded(
  rt: LoopRuntime,
  to: BuildSignals,
  s: SessionId,
  closed: boolean,
): Promise<void> {
  const taskId = await rt.sessions.taskOf(s);
  if (taskId === undefined) return;
  const build = await readRepo(rt).buildByTask(taskId);
  if (build === undefined) return;
  if (closed) {
    await stopChange(rt, to, build.changeId);
    const session = (await rt.sessions.ofTask(build.changeId, taskId)).find((x) => x.id === s);
    const reason = session?.endReason === "interrupted" ? "interrupted" : "session-closed";
    const unitId = await recordSessionStop(rt, taskId, reason);
    if (unitId !== undefined) return to.runNow(unitId);
  }
  to.request(build.unitId);
}

async function launchBlocked(
  rt: LoopRuntime,
  to: BuildSignals,
  s: SessionId,
  reason: "no-model" | "no-sandbox",
): Promise<void> {
  const taskId = await rt.sessions.taskOf(s);
  if (taskId === undefined) return;
  const unitId = await recordSessionStop(rt, taskId, reason);
  if (unitId !== undefined) to.runNow(unitId);
}

function subscribeStops(rt: LoopRuntime, to: BuildSignals): (() => void)[] {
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
export function attachBuildEvents(rt: LoopRuntime, to: BuildSignals): () => void {
  const stops = [
    ...subscribeStops(rt, to),
    rt.bus.subscribe("session.ended", (e) =>
      sessionEnded(rt, to, e.payload.sessionId, e.payload.reason === "closed"),
    ),
    rt.turnEnds((s) => to.follow(() => turnEnded(rt, to, s))),
    rt.launchBlocks((s, reason) => to.follow(() => launchBlocked(rt, to, s, reason))),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
