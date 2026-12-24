import type { CreateSessionRequest } from "@livespec/contracts";
import { errorName } from "../error-name.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import type { WorkingDirectory } from "./live-sessions.ts";
import { sessionSecrets } from "./session-secrets.ts";
import { updateListener } from "./updates.ts";

/**
 * The forms of a session's directory; only the requested one when it cannot be resolved. Call it
 * before the agent starts: what an agent reports before it is watched can be lost.
 */
export async function workingDirectoryOf(
  { deps }: PoolCore,
  sessionId: SessionRecord["id"],
  cwd: string,
): Promise<WorkingDirectory> {
  try {
    const resolved = await deps.paths.realpathOfDeepestExisting(cwd);
    return resolved === cwd ? [cwd] : [cwd, resolved];
  } catch (error) {
    deps.logger.warn("working directory not resolved", { sessionId, error: errorName(error) });
    return [cwd];
  }
}

/** Subscribes to the session's updates and records its reads; the only place a session becomes watched. */
export function watchSession(
  core: PoolCore,
  id: SessionRecord["id"],
  request: CreateSessionRequest,
  cwd: WorkingDirectory,
): void {
  const { deps } = core;
  const stopUpdates = deps.port.subscribe(id, updateListener(core, id));
  const stopReads = deps.delivery.watch(id);
  const unsubscribe = () => {
    stopUpdates();
    stopReads();
  };
  core.live.track(id, unsubscribe, { secrets: sessionSecrets(request), cwd });
}
