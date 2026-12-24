import type { SessionId } from "@livespec/contracts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { wakingInputs } from "./queued.ts";

/**
 * Whether the session is launching or in a turn, one the port started and the pool has not stored
 * yet included. Call only under the session's serial chain.
 */
export async function isBusy(core: PoolCore, rec: SessionRecord): Promise<boolean> {
  if (rec.state === "pending" || rec.state === "starting" || rec.state === "running") return true;
  if (rec.state !== "idle") return false;
  const state = await core.deps.port.state(rec.id);
  return state.ok && state.value === "running";
}

/** `SessionPool.isQuiet`; a session that is not stored is quiet. */
export function isQuiet(core: PoolCore, s: SessionId): Promise<boolean> {
  return core.serial.run(s, async () => {
    const rec = await core.deps.repo.find(s);
    if (rec === undefined) return true;
    if (await isBusy(core, rec)) return false;
    return (await wakingInputs(core, rec)).length === 0;
  });
}
