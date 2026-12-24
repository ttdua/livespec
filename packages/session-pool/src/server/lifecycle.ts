import { domainError, err, ok, type Async, type SessionId } from "@livespec/contracts";
import { isLive, isOver } from "../domain/session.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { endSession, type Ending } from "./ending.ts";
import { closeOpening } from "./opening.ts";

/**
 * Stops one session, also one whose launch is running: agent session closed when there is one,
 * token and slot released, state `closed`. An agent that is still starting is ended, not waited for.
 * `storedReason` replaces `closed` as the stored end reason.
 */
export async function stopSession(
  core: PoolCore,
  s: SessionId,
  storedReason?: Ending["storedReason"],
): Async<void, "session-not-found"> {
  core.stopping.add(s);
  try {
    const [, stopped] = await Promise.all([
      closeOpening(core, s),
      core.serial.run(s, () => closeStored(core, s, storedReason)),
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
  const live = core.live.get(s);
  if (live !== undefined) live.closing = true;
  if (isLive(rec.state)) {
    const closed = await deps.port.close(s);
    const failed = !closed.ok && closed.error.code !== "not-found";
    if (failed) deps.logger.warn("agent session close failed", { sessionId: s });
  }
  await endSession(core, rec, {
    event: "stop",
    reason: "closed",
    ...(storedReason === undefined ? {} : { storedReason }),
  });
  return ok(undefined);
}

async function stopRunningSubagents(core: PoolCore, main: SessionRecord): Promise<void> {
  const siblings = await core.deps.repo.listBySubject(main.subject);
  for (const sib of siblings) {
    if (sib.role === "main" || sib.role === "shaping") continue;
    if (sib.state === "running") await stopSession(core, sib.id, "interrupted");
  }
}

/** Cancels the running turn; a main session also stops the running subagents of its change. */
export async function interruptSession(
  core: PoolCore,
  s: SessionId,
): Async<void, "session-not-found" | "unavailable"> {
  const { deps } = core;
  const rec = await deps.repo.find(s);
  if (rec === undefined) return err(domainError("session-not-found", `no session ${s}`));
  if (rec.state !== "running") return ok(undefined);
  const cancelled = await deps.port.interrupt(s);
  if (!cancelled.ok) return err(domainError("unavailable", "the agent could not be interrupted"));
  if (rec.role === "main") await stopRunningSubagents(core, rec);
  return ok(undefined);
}
