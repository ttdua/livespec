import type { StopReason, StopRequest, Build } from "../domain/build.ts";
import type { LoopChange, LoopSession, LoopUnit } from "../domain/facts.ts";
import { stopFor } from "../domain/stops.ts";
import { activeState, readRepo, usedTask } from "./build-store.ts";
import type { FixLoopServiceDeps } from "./deps.ts";

export type BuildFacts = {
  readonly change: LoopChange | undefined;
  readonly unit: LoopUnit | undefined;
};

export async function readFacts(deps: FixLoopServiceDeps, build: Build): Promise<BuildFacts> {
  const change = await deps.changes.get(build.changeId);
  return { change, unit: await unitOf(deps, build) };
}

export async function unitOf(
  deps: FixLoopServiceDeps,
  build: Pick<Build, "changeId" | "unitId">,
): Promise<LoopUnit | undefined> {
  return (await deps.units.ofChange(build.changeId)).find((u) => u.id === build.unitId);
}

/** The latest session of a task; a successor follows the session it replaced. */
export async function latestSession(
  deps: FixLoopServiceDeps,
  build: Pick<Build, "changeId">,
  taskId: string,
): Promise<LoopSession | undefined> {
  return (await deps.sessions.ofTask(build.changeId, taskId)).at(-1);
}

export const isOpen = (s: LoopSession): boolean => s.state !== "closed" && s.state !== "failed";

/** The stop a closed session gives. */
export const closedReason = (
  s: LoopSession | undefined,
): Extract<StopReason, "interrupted" | "session-closed"> | undefined => {
  if (s?.state !== "closed") return undefined;
  return s.endReason === "interrupted" ? "interrupted" : "session-closed";
};

/**
 * Why an active build has to stop: the recorded request, else what the stored facts and its
 * closed implementer session say, so that a missed event changes nothing.
 */
export async function stopOf(
  deps: FixLoopServiceDeps,
  build: Build,
  facts: BuildFacts,
): Promise<StopRequest | undefined> {
  const recorded = activeState(build)?.stop ?? stopFor({ build, ...facts });
  if (recorded !== undefined) return recorded;
  const taskId = usedTask(build, await readRepo(deps).attemptsOfUnit(build.unitId));
  if (taskId === undefined) return undefined;
  return closedReason(await latestSession(deps, build, taskId));
}
