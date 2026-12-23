import { errorName } from "../error-name.ts";
import type { SessionId } from "@livespec/contracts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { wakingInputs } from "./queued.ts";
import { applyMilestone, firstOpenMilestone } from "./milestones.ts";

/** Hands the session's queued Inputs to the port: a running session at once, an idle one after its slot is held. */
export async function deliverNow(core: PoolCore, rec: SessionRecord): Promise<number> {
  const { deps } = core;
  const queued = await deps.queue.list({ sessionId: rec.id }, { states: ["queued"] });
  let open = await firstOpenMilestone(core, rec, queued);
  if (rec.state === "idle" && open?.index === 0) {
    await applyMilestone(core, rec, open.input);
    const fresh = await deps.repo.find(rec.id);
    if (fresh !== undefined) rec = fresh;
    open = await firstOpenMilestone(core, rec, queued);
  }
  const sent = await deps.delivery.deliver(rec.id, {
    wake: rec.state === "idle",
    ...(open === undefined ? {} : { holdAt: open.input.id }),
  });
  if (!sent.ok) {
    deps.logger.warn("input delivery failed", { sessionId: rec.id, code: sent.error.code });
    return 0;
  }
  return sent.value.delivered.length;
}

/**
 * Decides what a live session needs after an Input arrived or a turn ended; does nothing for a
 * session the pool does not watch. Never rejects. Not awaited by callers on the chain.
 */
export function scheduleDelivery(core: PoolCore, s: SessionId): Promise<void> {
  return core.serial
    .run(s, async () => {
      if (core.flags.disposed || core.live.get(s) === undefined) return;
      const rec = await core.deps.repo.find(s);
      if (rec === undefined) return;
      if (rec.state === "running") {
        await deliverNow(core, rec);
        return;
      }
      if (rec.state !== "idle") return;
      if ((await wakingInputs(core, s)).length === 0) return;
      core.scheduler.requestWake(s, rec.warmUntil);
      core.kick();
    })
    .catch((error: unknown) => {
      core.deps.logger.warn("delivery scheduling failed", {
        sessionId: s,
        error: errorName(error),
      });
    });
}
