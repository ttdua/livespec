import type { Build } from "../domain/build.ts";
import type { LoopSession } from "../domain/facts.ts";
import { replaceBuild } from "./build-store.ts";
import type { FixLoopServiceDeps } from "./deps.ts";
import { openSessions } from "./unit-sessions.ts";

const neverLaunched = (s: LoopSession): boolean => s.state === "pending" || s.model === undefined;

async function letGo(
  deps: FixLoopServiceDeps,
  session: LoopSession,
  how: "close" | "rest",
): Promise<"done" | "busy"> {
  if (how === "close" || neverLaunched(session)) {
    await deps.sessions.close(session.id);
    return "done";
  }
  return session.state === "resting" ? "done" : deps.sessions.rest(session.id);
}

/**
 * Performs the build's pending release on every open implementer session of the unit, closing
 * one that was never launched. `busy` leaves it pending until a turn ends.
 */
export async function releaseSession(
  deps: FixLoopServiceDeps,
  build: Build,
): Promise<"done" | "busy"> {
  const { release, ...released } = build;
  if (release === undefined) return "done";
  for (const session of await openSessions(deps, build)) {
    if ((await letGo(deps, session, release.how)) === "busy") return "busy";
  }
  await replaceBuild(deps, build, released);
  return "done";
}
