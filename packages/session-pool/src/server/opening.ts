import {
  domainError,
  err,
  type AgentId,
  type AgentSessionErrorCode,
  type Async,
  type SessionHandle,
  type SessionId,
} from "@livespec/contracts";
import { errorName } from "../error-name.ts";
import type { PoolCore } from "./context.ts";
import type { PoolTimers } from "./deps.ts";

/** How long an agent may take to create or resume its session, in ms of the pool's timers. */
export const AGENT_START_LIMIT_MS = 120_000;

/** Whether a stop of the session or the disposal of the pool was requested. */
export const isCalledOff = (core: PoolCore, s: SessionId): boolean =>
  core.flags.disposed || core.stopping.has(s);

/** Settles as `started` does, or with `limit-passed` once the start limit has passed. */
async function withinStartLimit<T>(
  timers: PoolTimers,
  started: Promise<T>,
): Promise<T | "limit-passed"> {
  const limit = Promise.withResolvers<"limit-passed">();
  const timer = timers.after(AGENT_START_LIMIT_MS, () => limit.resolve("limit-passed"));
  try {
    return await Promise.race([started, limit.promise]);
  } finally {
    timer.cancel();
  }
}

/** Closes the agent session a start given up on still opens. Never rejects; a failure is logged. */
async function closeLateStart(
  core: PoolCore,
  s: SessionId,
  started: Async<SessionHandle, AgentSessionErrorCode>,
): Promise<void> {
  try {
    if (!(await started).ok) return;
    const closed = await core.deps.port.close(s);
    if (closed.ok || closed.error.code === "not-found") return;
    core.deps.logger.warn("late agent start not closed", { sessionId: s, code: closed.error.code });
  } catch (error) {
    core.deps.logger.warn("late agent start failed", { sessionId: s, error: errorName(error) });
  }
}

/**
 * Creates or resumes the agent session of `s` with `start`. Answers `called-off`, with no agent
 * session left open, when the session is stopped or the pool disposed before or during the start;
 * the stored session is then untouched. An agent that has not answered within
 * {@link AGENT_START_LIMIT_MS} is ended and answers `unavailable`; what it opens later is closed.
 */
export async function openAgent(
  core: PoolCore,
  s: SessionId,
  agentId: AgentId,
  start: () => Async<SessionHandle, AgentSessionErrorCode>,
): Promise<Awaited<ReturnType<typeof start>> | "called-off"> {
  if (isCalledOff(core, s)) return "called-off";
  core.opening.add(s);
  try {
    const started = start();
    const handle = await withinStartLimit(core.deps.timers, started);
    if (handle === "limit-passed") {
      core.deps.logger.warn("agent start limit passed", {
        sessionId: s,
        agentId,
        limitMs: AGENT_START_LIMIT_MS,
      });
      await closeOpening(core, s);
      void closeLateStart(core, s, started);
      if (isCalledOff(core, s)) return "called-off";
      return err(domainError("unavailable", "the agent did not start in time"));
    }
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
