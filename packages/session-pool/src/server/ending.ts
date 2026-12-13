import type { SessionEvent } from "../domain/session.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { moveTo } from "./state.ts";

export type Ending = {
  readonly event: Extract<SessionEvent, "stop" | "launch-failed" | "agent-exited">;
  readonly reason: "closed" | "exited" | "failed";
};

/** Leaves a live or pending state for good: slot, token, scheduler entry and watch go, the event follows. */
export async function endSession(core: PoolCore, rec: SessionRecord, e: Ending): Promise<void> {
  const { deps } = core;
  deps.pools.slots.release(rec.id);
  deps.tokens.revoke(rec.id);
  core.scheduler.cancel(rec.id);
  core.decisions.forget(rec.id);
  core.live.untrack(rec.id);
  const moved = await moveTo(core, rec, e.event, {
    endedAt: deps.clock.now(),
    endReason: e.reason,
  });
  if (moved === undefined) return;
  await core.events.ended(rec, e.reason);
  core.kick();
}
