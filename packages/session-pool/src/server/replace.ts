import { domainError, err, ok, type Async, type SessionId } from "@livespec/contracts";
import { isOver } from "../domain/session.ts";
import { errorName } from "../error-name.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import type { Replaced } from "./deps.ts";
import { gatherUnread, trackGather } from "./gather.ts";
import { stopSession } from "./lifecycle.ts";
import { isWorkOpen } from "./open-work.ts";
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

/**
 * Gives `to` the role of `from` and its handoff, then asks for its launch while it waits for one,
 * also when a step failed. Every step is idempotent, so a call cut short is completed by the next
 * one.
 */
async function handOver(
  core: PoolCore,
  from: SessionRecord,
  to: SessionRecord,
): Async<void, "unavailable"> {
  try {
    await takeOver(core, to);
    return await handOff(core, from, to.id);
  } finally {
    if (to.state === "pending" && !core.launched.has(to.id)) {
      core.scheduler.requestLaunch(to.id);
      core.kick();
    }
  }
}

async function replaceHolder(
  core: PoolCore,
  s: SessionRecord,
  inheritWait: boolean,
): Async<Replaced, "unavailable" | "work-closed"> {
  const [holder = s, predecessor = s] = (await sessionsOfRole(core.deps.repo, s)).toReversed();
  if (!(await isWorkOpen(core, holder.id, holder))) {
    return err(domainError("work-closed", "the work of the session is not open"));
  }
  if (holder.id !== s.id) {
    const completed = isOver(holder.state)
      ? ok(undefined)
      : await handOver(core, predecessor, holder);
    return completed.ok ? ok({ session: holder.id, replaced: false }) : completed;
  }
  const stored = await storeSuccessor(core, holder, inheritWait ? holder.holdAfter : null);
  if (!stored.ok) return stored;
  const { session, added } = stored.value;
  const handedOver = await handOver(core, holder, session);
  return handedOver.ok ? ok({ session: session.id, replaced: added }) : handedOver;
}

/** `SessionPool.replace`; the replacements of one role run one after the other. */
export async function replaceSession(
  core: PoolCore,
  s: SessionId,
  inheritWait: boolean,
): Async<Replaced, "session-not-found" | "unavailable" | "work-closed"> {
  try {
    const rec = await core.deps.repo.find(s);
    if (rec === undefined) return err(domainError("session-not-found", `no session ${s}`));
    return await core.replacements.run(roleOf(rec), () => replaceHolder(core, rec, inheritWait));
  } catch (error) {
    core.deps.logger.warn("session replacement failed", { sessionId: s, error: errorName(error) });
    return err(domainError("unavailable", "the session could not be replaced"));
  }
}
