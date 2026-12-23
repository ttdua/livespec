import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { updateListener } from "./updates.ts";

/** Subscribes to the session's updates and records its reads; the only place a session becomes watched. */
export function watchSession(
  core: PoolCore,
  id: SessionRecord["id"],
  secrets: readonly string[],
): void {
  const { deps } = core;
  const stopUpdates = deps.port.subscribe(id, updateListener(core, id));
  const stopReads = deps.delivery.watch(id);
  const unsubscribe = (): void => {
    stopUpdates();
    stopReads();
  };
  core.live.track(id, unsubscribe, secrets);
}
