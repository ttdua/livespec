import type { PoolCore } from "./context.ts";
import { scheduleDelivery } from "./delivery.ts";

/**
 * Delivers what any producer stores in the Input queue; returns the unsubscribe function. The bus
 * awaits its handlers, so the delivery is not returned: the producer must not wait for the agent.
 */
export function subscribeQueuedInputs(core: PoolCore): () => void {
  return core.deps.bus.subscribe("input.queued", (e) => {
    void scheduleDelivery(core, e.payload.sessionId);
  });
}
