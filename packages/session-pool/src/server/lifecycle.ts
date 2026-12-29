import { domainError, err, ok, type Async, type SessionId } from "@livespec/contracts";
import { isLive, isOver } from "../domain/session.ts";
import { errorName } from "../error-name.ts";
import type { PoolCore } from "./context.ts";
import { endSession, type Ending } from "./ending.ts";
import { closeOpening } from "./opening.ts";

/** How long a stop waits for the session's chain before it ends the agent, in ms of the pool's timers. */
export const STOP_BOUND_MS = 10_000;

/** Asks the port to close the agent session of `s`; a refusal is logged. */
async function closeAgent(core: PoolCore, s: SessionId): Promise<void> {
  const closed = await core.deps.port.close(s);
  if (!closed.ok && closed.error.code !== "not-found") {
    core.deps.logger.warn("agent session close failed", { sessionId: s });
  }
}

/** Marks the exit to come as the pool's own. */
function markClosing(core: PoolCore, s: SessionId): void {
  const live = core.live.get(s);
  if (live !== undefined) live.closing = true;
}

/**
 * Ends an agent that holds the session's chain, so what it never answered is rejected. Never
 * rejects; a failure is logged.
 */
async function endHungAgent(core: PoolCore, s: SessionId): Promise<void> {
  markClosing(core, s);
  try {
    await closeAgent(core, s);
  } catch (error) {
    core.deps.logger.warn("agent session close failed", { sessionId: s, error: errorName(error) });
  }
}

/**
 * Stops one session, also one whose launch is running: agent session closed when there is one,
 * token and slot released, state `closed`. An agent that is still starting is ended, not waited for,
 * and one that keeps the session busy for {@link STOP_BOUND_MS} is ended too.
 * `storedReason` replaces `closed` as the stored end reason.
 */
export async function stopSession(
  core: PoolCore,
  s: SessionId,
  storedReason?: Ending["storedReason"],
): Async<void, "session-not-found"> {
  core.stopping.add(s);
  const bound = core.deps.timers.after(STOP_BOUND_MS, () => void endHungAgent(core, s));
  try {
    const [, stopped] = await Promise.all([
      closeOpening(core, s),
      core.serial.run(s, () => {
        bound.cancel();
        return closeStored(core, s, storedReason);
      }),
    ]);
    return stopped;
  } finally {
    core.stopping.delete(s);
  }
}

async function closeStored(
  core: PoolCore,
  s: SessionId,
  storedReason: Ending["storedReason"],
): Async<void, "session-not-found"> {
  const { deps } = core;
  const rec = await deps.repo.find(s);
  if (rec === undefined) return err(domainError("session-not-found", `no session ${s}`));
  if (isOver(rec.state)) return ok(undefined);
  markClosing(core, s);
  if (isLive(rec.state)) await closeAgent(core, s);
  await endSession(core, rec, {
    event: "stop",
    reason: "closed",
    ...(storedReason === undefined ? {} : { storedReason }),
  });
  return ok(undefined);
}
