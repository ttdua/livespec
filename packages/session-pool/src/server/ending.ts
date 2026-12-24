import { isOver, type SessionEvent } from "../domain/session.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { discardPlace } from "./read-only.ts";
import { moveTo } from "./state.ts";

export type Ending = {
  readonly event: Extract<SessionEvent, "stop" | "launch-failed" | "agent-exited">;
  readonly reason: "closed" | "exited" | "failed";
  /** Stored as the end reason in place of `reason`, which the event keeps. */
  readonly storedReason?: "interrupted";
};

/**
 * Leaves a live or pending state for good: slot, token, scheduler entry and watch go, then the
 * event follows and the scratch folder is removed without waiting for it.
 */
export async function endSession(core: PoolCore, rec: SessionRecord, e: Ending): Promise<void> {
  const { deps } = core;
  deps.pools.slots.release(rec.id);
  deps.tokens.revoke(rec.id);
  core.scheduler.cancel(rec.id);
  core.decisions.forget(rec.id);
  const moved = await moveTo(core, rec, e.event, {
    endedAt: deps.clock.now(),
    endReason: e.storedReason ?? e.reason,
  });
  // After the write: while the state is still live, later updates need the session's secrets.
  core.live.untrack(rec.id);
  if (moved !== undefined || isOver(rec.state)) discardPlace(core, rec);
  if (moved === undefined) return;
  await core.events.ended(rec, e.reason);
  core.kick();
}
