import type { Build } from "../domain/build.ts";
import { readFacts, type BuildFacts } from "./build-facts.ts";
import { replaceBuild } from "./build-store.ts";
import type { LoopRuntime } from "./deps.ts";
import { releaseSession } from "./session-release.ts";
import { openSessions } from "./unit-sessions.ts";

/** Whether no implementer of the unit can be resumed: the change closed or the unit changed. */
const isLost = (build: Build, { change, unit }: BuildFacts): boolean =>
  change?.stage !== "started" || unit === undefined || unit.dropped || unit.digest !== build.digest;

/** Closes every session of a lost unit, which also answers a pending release. */
async function closeLost(rt: LoopRuntime, build: Build): Promise<void> {
  for (const session of await openSessions(rt, build)) await rt.sessions.close(session.id);
  const { release: _, ...released } = build;
  await replaceBuild(rt, build, { ...released, settled: true });
}

/**
 * The step of an ended or halted build: closes every session of a unit that is lost, else
 * performs the release, and settles the build once none of its sessions is left open.
 */
export async function settleStep(rt: LoopRuntime, build: Build): Promise<"again" | "wait"> {
  if (build.settled && build.release === undefined) return "wait";
  if (isLost(build, await readFacts(rt, build))) {
    await closeLost(rt, build);
    return "wait";
  }
  if (build.release !== undefined) {
    return (await releaseSession(rt, build)) === "done" ? "again" : "wait";
  }
  if ((await openSessions(rt, build)).length === 0) {
    await replaceBuild(rt, build, { ...build, settled: true });
  }
  return "wait";
}
