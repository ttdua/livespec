import { domainError, err, ok, type Async, type SessionId } from "@livespec/contracts";
import type { PoolCore } from "./context.ts";
import { stopSession } from "./lifecycle.ts";
import { reopen } from "./reopen.ts";

/** Opens generation `generation`, moves the unread Inputs, hands off and closes the old session. */
export async function replaceSession(
  core: PoolCore,
  s: SessionId,
  generation: number,
): Async<SessionId, "session-not-found" | "unavailable"> {
  const { deps } = core;
  const old = await deps.repo.find(s);
  if (old === undefined) return err(domainError("session-not-found", `no session ${s}`));
  const next = await reopen(core, old, generation);
  if (!next.ok) return next;
  const to = next.value.id;
  const handoff = await deps.queue.enqueue({
    projectId: old.projectId,
    sessionId: to,
    class: "instruction",
    text: `You continue the work of session ${s}, which was replaced. Its unread Inputs were moved to you.`,
    idempotencyKey: `session:${to}:handoff`,
  });
  if (!handoff.ok) return err(domainError("unavailable", "the handoff could not be queued"));
  await stopSession(core, s);
  core.kick();
  return ok(to);
}
