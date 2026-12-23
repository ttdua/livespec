import { wakes, type Input } from "@livespec/inputs";
import { heldInputs } from "../domain/hold.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";

/** Whether the session still waits after an interrupt; clears a wait that has ended. */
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
  if (agent.ok && agent.value === "running") return true;
  // Leaves the wait of an interrupt that arrived since `rec` was read.
  await core.deps.repo.restoreHold(rec.id, rec.holdAfter, null);
  return false;
}

/** The queued Inputs that wake the idle session `rec`; none while it waits after an interrupt. */
export async function wakingInputs(core: PoolCore, rec: SessionRecord): Promise<readonly Input[]> {
  const queued = await core.deps.queue.list({ sessionId: rec.id }, { states: ["queued"] });
  if (await waits(core, rec, queued)) return [];
  return queued.filter((i) => wakes(i.class));
}
