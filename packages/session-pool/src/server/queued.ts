import { wakes, type Input } from "@livespec/inputs";
import { heldInputs } from "../domain/hold.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";

/** Whether the session still waits after an interrupt. */
async function waits(
  core: PoolCore,
  rec: SessionRecord,
  queued: readonly Input[],
): Promise<boolean> {
  if (rec.holdAfter === null) return false;
  if (heldInputs(rec.holdAfter, queued)) return true;
  // The stored state can read `idle` before the interrupted turn has ended; its end schedules
  // the next delivery.
  const agent = await core.deps.port.state(rec.id);
  return agent.ok && agent.value === "running";
}

/**
 * Clears the wait read with `rec` and publishes that; the wait of an interrupt that arrived since
 * then stays.
 */
export async function endWait(core: PoolCore, rec: SessionRecord): Promise<void> {
  if (rec.holdAfter === null) return;
  await core.deps.repo.restoreHold(rec.id, rec.holdAfter, null);
  await core.events.stateChanged(rec, rec.state);
}

/**
 * The queued Inputs that wake `rec` once it is idle; none while it waits after an interrupt. Only
 * reads: whoever delivers them clears the wait with `endWait`.
 */
export async function wakingInputs(core: PoolCore, rec: SessionRecord): Promise<readonly Input[]> {
  const queued = await core.deps.queue.list({ sessionId: rec.id }, { states: ["queued"] });
  if (await waits(core, rec, queued)) return [];
  return queued.filter((i) => wakes(i.class));
}
