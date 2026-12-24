import type { SessionId } from "@livespec/contracts";
import type { PoolCore } from "./context.ts";
import { deliverNow, scheduleDelivery } from "./delivery.ts";
import type { ServeOutcome } from "./scheduler.ts";
import { endWait, wakingInputs } from "./queued.ts";

/** Serves one waiting wake: needs a slot (`user-wake` for an instruction or an answer), then delivers. */
export function serveWake(core: PoolCore, s: SessionId): Promise<ServeOutcome> {
  return core.serial.run(s, async () => {
    const { deps } = core;
    if (core.flags.disposed) return "dropped";
    const rec = await deps.repo.find(s);
    if (rec?.state !== "idle" || rec.model === null) return "dropped";
    const waking = await wakingInputs(core, rec);
    if (waking.length === 0) return "dropped";
    await endWait(core, rec);
    const purpose = waking.some((i) => i.class === "instruction" || i.class === "answer")
      ? "user-wake"
      : "work";
    const slot = await deps.pools.slots.acquire({
      sessionId: s,
      model: rec.model,
      role: rec.role,
      purpose,
    });
    if (!slot.ok) return "waiting";
    let delivered = 0;
    try {
      delivered = await deliverNow(core, rec);
    } finally {
      if (delivered === 0) deps.pools.slots.release(s);
    }
    // A wake hands over one Input; with none taken, trying again at once would loop.
    if (delivered > 0) void scheduleDelivery(core, s);
    return "served";
  });
}
