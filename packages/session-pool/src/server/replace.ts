import { domainError, err, ok, type Async, type SessionId } from "@livespec/contracts";
import { isOver } from "../domain/session.ts";
import { errorName } from "../error-name.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import type { Replaced } from "./deps.ts";
import { gatherUnread, trackGather } from "./gather.ts";
import { stopSession } from "./lifecycle.ts";
import { storeSuccessor } from "./reopen.ts";
import { roleOf, sessionsOfRole } from "./role-holders.ts";

/** Stops one replaced session. Never rejects; a failure is logged. */
async function stopReplaced(core: PoolCore, s: SessionId): Promise<void> {
  try {
    await stopSession(core, s);
  } catch (error) {
    core.deps.logger.warn("replaced session not stopped", {
      sessionId: s,
      error: errorName(error),
    });
  }
}

async function stopAndGather(core: PoolCore, session: SessionRecord): Promise<void> {
  const ofRole = await sessionsOfRole(core.deps.repo, session);
  const earlier = ofRole.slice(
    0,
    ofRole.findIndex((r) => r.id === session.id),
  );
  if (earlier.length === 0) return;
  await Promise.all(earlier.filter((r) => !isOver(r.state)).map((r) => stopReplaced(core, r.id)));
  await gatherUnread(core, session.id);
}

/**
 * Makes a session just stored the only one of its role: stops the earlier ones that have not ended,
 * then moves their unread Inputs to it. Never rejects; a failure is logged. Call it outside the
 * chains of those sessions.
 */
export function takeOver(core: PoolCore, session: SessionRecord): Promise<void> {
  return trackGather(
    core,
    stopAndGather(core, session).catch((error: unknown) => {
      core.deps.logger.warn("session role not taken over", {
        sessionId: session.id,
        error: errorName(error),
      });
    }),
  );
}

async function handOff(
  core: PoolCore,
  from: SessionRecord,
  to: SessionId,
): Async<void, "unavailable"> {
  const handoff = await core.deps.queue.enqueue({
    projectId: from.projectId,
    sessionId: to,
    class: "signal",
    text: `You continue the work of session ${from.id}, which was replaced. Its unread Inputs were moved to you.`,
    idempotencyKey: `session:${to}:handoff`,
  });
  return handoff.ok
    ? ok(undefined)
    : err(domainError("unavailable", "the handoff could not be queued"));
}

async function replaceHolder(
  core: PoolCore,
  s: SessionRecord,
  inheritWait: boolean,
): Async<Replaced, "unavailable"> {
  const holder = (await sessionsOfRole(core.deps.repo, s)).at(-1) ?? s;
  if (holder.id !== s.id) return ok({ session: holder.id, replaced: false });
  const stored = await storeSuccessor(core, holder, inheritWait ? holder.holdAfter : null);
  if (!stored.ok) return stored;
  const { session, added } = stored.value;
  if (!added) return ok({ session: session.id, replaced: false });
  try {
    await takeOver(core, session);
    const handedOff = await handOff(core, holder, session.id);
    return handedOff.ok ? ok({ session: session.id, replaced: true }) : handedOff;
  } finally {
    core.scheduler.requestLaunch(session.id);
    core.kick();
  }
}

/** `SessionPool.replace`; the replacements of one role run one after the other. */
export async function replaceSession(
  core: PoolCore,
  s: SessionId,
  inheritWait: boolean,
): Async<Replaced, "session-not-found" | "unavailable"> {
  const rec = await core.deps.repo.find(s);
  if (rec === undefined) return err(domainError("session-not-found", `no session ${s}`));
  return core.replacements.run(roleOf(rec), () => replaceHolder(core, rec, inheritWait));
}
