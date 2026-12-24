import {
  domainError,
  err,
  ok,
  type Async,
  type DomainError,
  type Result,
  type SessionId,
} from "@livespec/contracts";
import { isLive } from "../domain/session.ts";
import { errorName } from "../error-name.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { scheduleDelivery } from "./delivery.ts";
import { stopSession } from "./lifecycle.ts";

async function stopSubagent(core: PoolCore, s: SessionId): Promise<void> {
  const { logger } = core.deps;
  try {
    const stopped = await stopSession(core, s);
    if (!stopped.ok)
      logger.warn("subagent stop failed", { sessionId: s, code: stopped.error.code });
  } catch (error) {
    logger.warn("subagent stop failed", { sessionId: s, error: errorName(error) });
  }
}

/**
 * All at once: a stop waits for its subagent's chain, which a hung agent can hold. Never rejects:
 * only `dispose` awaits it.
 */
async function stopRunningSubagents(core: PoolCore, main: SessionRecord): Promise<void> {
  const { repo, logger } = core.deps;
  try {
    const siblings = await repo.listBySubject(main.subject);
    const running = siblings.filter(
      (sib) => sib.role !== "main" && sib.role !== "shaping" && sib.state === "running",
    );
    await Promise.all(running.map((sib) => stopSubagent(core, sib.id)));
  } catch (error) {
    logger.warn("subagent listing failed", { sessionId: main.id, error: errorName(error) });
  }
}

/** `idle` when no turn ran, so nothing was cancelled. */
type Cancelled = Result<"cancelled" | "idle", DomainError<"unavailable">>;

/** A turn seen running: the count of turn ends from before the agent was asked. */
type SeenTurn = { readonly ends: number | undefined };

async function seeTurn(core: PoolCore, s: SessionId): Promise<SeenTurn | undefined> {
  const ends = core.live.get(s)?.turnEnds;
  const state = await core.deps.port.state(s);
  return state.ok && state.value === "running" ? { ends } : undefined;
}

/**
 * Cancels the turn seen running. One that ended since then is told apart in the same step as the
 * cancel is sent: the port accepts a cancel without a turn, and no turn end would follow it.
 */
async function cancel(core: PoolCore, s: SessionId, seen: SeenTurn): Promise<Cancelled> {
  if (core.live.get(s)?.turnEnds !== seen.ends) return ok("idle");
  const sent = await core.deps.port.interrupt(s);
  return sent.ok
    ? ok("cancelled")
    : err(domainError("unavailable", "the agent could not be interrupted"));
}

async function cancelTurn(core: PoolCore, s: SessionId): Promise<Cancelled> {
  const seen = await seeTurn(core, s);
  return seen === undefined ? ok("idle") : cancel(core, s, seen);
}

/**
 * Stores the wait of an interrupt over the earlier one, which a new instruction may end at the
 * same time; then it reads again, so an ended wait is never put back. Only interrupts start a
 * wait, one at a time, so a session without one keeps none until this writes.
 */
async function startWait(
  core: PoolCore,
  s: SessionId,
): Promise<{ written: number; previous: number | null }> {
  const { repo, queue } = core.deps;
  for (;;) {
    const previous = (await repo.find(s))?.holdAfter ?? null;
    // Delivered ones too: a restart puts them back to `queued`.
    const unread = await queue.list({ sessionId: s }, { states: ["queued", "delivered"] });
    const written = Math.max(0, ...unread.map((i) => i.position));
    if (previous === null) {
      await repo.setHold(s, written);
      return { written, previous };
    }
    await repo.restoreHold(s, previous, written);
    if ((await repo.find(s))?.holdAfter === written) return { written, previous };
  }
}

/** Puts the earlier wait back; a reader may have seen the one written meanwhile. */
async function undoWait(
  core: PoolCore,
  s: SessionId,
  { written, previous }: { written: number; previous: number | null },
): Promise<void> {
  const { repo } = core.deps;
  await repo.restoreHold(s, written, previous);
  const rec = await repo.find(s);
  if (previous === null && rec !== undefined) await core.events.stateChanged(rec, rec.state);
}

/**
 * Stores the wait, then cancels: the end of the turn already finds it. Without a cancelled turn
 * the earlier wait is put back, and a delivery is scheduled for those skipped meanwhile.
 */
async function cancelAndWait(core: PoolCore, s: SessionId): Promise<Cancelled> {
  const { repo } = core.deps;
  let wait = await startWait(core, s);
  let waiting = false;
  try {
    for (;;) {
      const seen = await seeTurn(core, s);
      if (seen === undefined) return ok("idle");
      if ((await repo.find(s))?.holdAfter === wait.written) {
        const cancelled = await cancel(core, s, seen);
        waiting = cancelled.ok && cancelled.value === "cancelled";
        return cancelled;
      }
      // A new instruction ended the wait and started this turn, which is cancelled all the same.
      // While it runs nothing ends a wait, so the next one stays.
      wait = await startWait(core, s);
    }
  } finally {
    if (!waiting) {
      await undoWait(core, s, wait);
      void scheduleDelivery(core, s);
    }
  }
}

function stopInBackground(core: PoolCore, main: SessionRecord): void {
  const stop = stopRunningSubagents(core, main);
  core.stops.add(stop);
  void stop.finally(() => {
    core.stops.delete(stop);
  });
}

/**
 * Cancels the running turn; a main session then waits for a new instruction or answer, and the
 * running subagents of its change are stopped. Answers once the cancel is sent: those stops go on
 * in the background. Runs off the session's chain, which a delivery holds while the agent has not
 * answered; the stored state is not asked, it lags behind the agent. A call made after `dispose` was
 * called does nothing and answers ok.
 */
export async function interruptSession(
  core: PoolCore,
  s: SessionId,
): Async<void, "session-not-found" | "unavailable"> {
  if (core.flags.disposed) return ok(undefined);
  return core.interrupts.run(s, async () => {
    const rec = await core.deps.repo.find(s);
    if (rec === undefined) return err(domainError("session-not-found", `no session ${s}`));
    if (!isLive(rec.state)) return ok(undefined);
    // shortcut: an interrupted subagent gets no wait and no follow-up delivery, handle it when a caller interrupts one (issue: pending)
    const result = await (rec.role === "main" ? cancelAndWait(core, s) : cancelTurn(core, s));
    if (!result.ok) return result;
    if (result.value === "cancelled" && rec.role === "main") {
      stopInBackground(core, rec);
    }
    return ok(undefined);
  });
}
