import type { AgentSessionErrorCode, Async, SessionHandle, SessionId } from "@livespec/contracts";
import { errorName } from "../error-name.ts";
import type { PoolCore } from "./context.ts";

/** Whether a stop of the session or the disposal of the pool was requested. */
export const isCalledOff = (core: PoolCore, s: SessionId): boolean =>
  core.flags.disposed || core.stopping.has(s);

/**
 * Creates or resumes the agent session of `s` with `start`. Answers `called-off`, with no agent
 * session left open, when the session is stopped or the pool disposed before or during the start;
 * the stored session is then untouched.
 */
export async function openAgent(
  core: PoolCore,
  s: SessionId,
  start: () => Async<SessionHandle, AgentSessionErrorCode>,
): Promise<Awaited<ReturnType<typeof start>> | "called-off"> {
  if (isCalledOff(core, s)) return "called-off";
  core.opening.add(s);
  try {
    const handle = await start();
    if (!isCalledOff(core, s)) return handle;
    if (handle.ok) await core.deps.port.close(s);
    return "called-off";
  } catch (error) {
    if (!isCalledOff(core, s)) throw error;
    core.deps.logger.warn("called-off agent start threw", {
      sessionId: s,
      error: errorName(error),
    });
    return "called-off";
  } finally {
    core.opening.delete(s);
  }
}

/**
 * Ends the agent of `s` when it is still starting, so its pending start fails; does nothing
 * otherwise. Request the stop or the disposal first. Never rejects; a failure is logged.
 */
export async function closeOpening(core: PoolCore, s: SessionId): Promise<void> {
  if (!core.opening.has(s)) return;
  const { port, logger } = core.deps;
  try {
    const closed = await port.close(s);
    if (closed.ok || closed.error.code === "not-found") return;
    logger.warn("starting agent close failed", { sessionId: s, code: closed.error.code });
  } catch (error) {
    logger.warn("starting agent close failed", { sessionId: s, error: errorName(error) });
  }
}
