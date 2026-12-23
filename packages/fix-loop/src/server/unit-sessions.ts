import type { Build } from "../domain/build.ts";
import type { LoopSession } from "../domain/facts.ts";
import { isOpen } from "./build-facts.ts";
import { readRepo } from "./build-store.ts";
import type { FixLoopServiceDeps } from "./deps.ts";

/** Every implementer session of the unit that is neither closed nor failed. */
export async function openSessions(
  deps: FixLoopServiceDeps,
  build: Pick<Build, "unitId" | "changeId">,
): Promise<readonly LoopSession[]> {
  const attempts = await readRepo(deps).attemptsOfUnit(build.unitId);
  const tasks = [...new Set(attempts.map((a) => a.taskId))];
  const sessions = await Promise.all(tasks.map((t) => deps.sessions.ofTask(build.changeId, t)));
  return sessions.flat().filter(isOpen);
}
