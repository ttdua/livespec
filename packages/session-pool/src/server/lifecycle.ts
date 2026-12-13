import { domainError, err, ok, type Async, type SessionId } from "@livespec/contracts";
import { isLive } from "../domain/session.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { endSession } from "./ending.ts";

/** Stops one session: agent session closed when there is one, token and slot released, state `closed`. */
export function stopSession(core: PoolCore, s: SessionId): Async<void, "session-not-found"> {
  return core.serial.run(s, async () => {
    const { deps } = core;
    const rec = await deps.repo.find(s);
    if (rec === undefined) return err(domainError("session-not-found", `no session ${s}`));
    if (rec.state === "closed" || rec.state === "failed") return ok(undefined);
    const live = core.live.get(s);
    if (live !== undefined) live.closing = true;
    if (isLive(rec.state)) {
      const closed = await deps.port.close(s);
      if (!closed.ok) deps.logger.warn("agent session close failed", { sessionId: s });
    }
    await endSession(core, rec, { event: "stop", reason: "closed" });
    return ok(undefined);
  });
}

async function stopRunningSubagents(core: PoolCore, main: SessionRecord): Promise<void> {
  const siblings = await core.deps.repo.listBySubject(main.subject);
  for (const sib of siblings) {
    if (sib.role === "main" || sib.role === "shaping") continue;
    if (sib.state === "running") await stopSession(core, sib.id);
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
