import { errorName } from "../error-name.ts";
import type { SessionId } from "@livespec/contracts";
import { wakes, type Input } from "@livespec/inputs";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { gatherUnread } from "./gather.ts";
import { applyMilestone, firstOpenMilestone } from "./milestones.ts";
import { endWait, wakingInputs } from "./queued.ts";
import { hasLostRole } from "./role-holders.ts";

/**
 * What may still be handed over, asked before each Input: nothing once the session waits after an
 * interrupt or another one holds its role. A wake hands over one: the turn it starts is stored
 * before anything is steered into it, so a hung agent never looks idle.
 */
function proceedFor(core: PoolCore, rec: SessionRecord, queued: readonly Input[]) {
  // The delivery lists the queue again; an Input it finds there first may be an open milestone.
  const checked = new Set(queued.map((i) => i.id));
  let handed = 0;
  return async (input: Input): Promise<boolean> => {
    if (rec.state === "idle" && handed > 0) return false;
    if (!checked.has(input.id)) return false;
    const current = await core.deps.repo.find(rec.id);
    if (current?.holdAfter !== null) return false;
    if (await hasLostRole(core.deps.repo, current)) return false;
    handed += 1;
    return true;
  };
}

/** Hands the session's queued Inputs to the port: all to a running session, one to an idle one after its slot is held. */
export async function deliverNow(core: PoolCore, rec: SessionRecord): Promise<number> {
  const { deps } = core;
  const queued = await deps.queue.list({ sessionId: rec.id }, { states: ["queued"] });
  let open = await firstOpenMilestone(core, rec, queued);
  // Behind Inputs that wake nobody the milestone starts the turn, so it is decided now too.
  const starts = open !== undefined && !queued.slice(0, open.index).some((i) => wakes(i.class));
  if (rec.state === "idle" && open !== undefined && starts) {
    await applyMilestone(core, rec, open.input);
    const fresh = await deps.repo.find(rec.id);
    if (fresh !== undefined) rec = fresh;
    open = await firstOpenMilestone(core, rec, queued);
  }
  const sent = await deps.delivery.deliver(rec.id, {
    wake: rec.state === "idle",
    proceed: proceedFor(core, rec, queued),
    ...(open === undefined ? {} : { holdAt: open.input.id }),
  });
  if (!sent.ok) {
    deps.logger.warn("input delivery failed", { sessionId: rec.id, code: sent.error.code });
    return 0;
  }
  return sent.value.delivered.length;
}

/**
 * Decides what a live session needs after an Input arrived or a turn ended. The Inputs of a session
 * that lost its role go to the holder; nothing is done for another one the pool does not watch.
 * Never rejects. Not awaited by callers on the chain.
 */
export function scheduleDelivery(core: PoolCore, s: SessionId): Promise<void> {
  return core.serial
    .run(s, async () => {
      if (core.flags.disposed) return;
      const rec = await core.deps.repo.find(s);
      if (rec === undefined) return;
      if (await hasLostRole(core.deps.repo, rec)) {
        void gatherUnread(core, s);
        return;
      }
      if (core.live.get(s) === undefined) return;
      if (rec.state === "running") {
        // An interrupted turn takes nothing more; its end schedules the next delivery.
        if (rec.holdAfter !== null) return;
        await deliverNow(core, rec);
        return;
      }
      if (rec.state !== "idle") return;
      if ((await wakingInputs(core, rec)).length === 0) return;
      await endWait(core, rec);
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
