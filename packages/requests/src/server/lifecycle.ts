import type { ChangeId, EventBus } from "@livespec/contracts";
import type { RequestsService } from "./requests-service.ts";

type Service = Pick<RequestsService, "withdrawOpenOf">;

const withdrawOn =
  (service: Service, reason: string) =>
  async (event: { readonly payload: { readonly changeId: ChangeId } }): Promise<void> => {
    await service.withdrawOpenOf(event.payload.changeId, reason);
  };

/**
 * Withdraws every open request of a change when it is abandoned or merged.
 * A failing handler is reported by the bus; returns the unsubscribe function.
 */
export function attachRequestLifecycle(bus: EventBus, service: Service): () => void {
  const stops = [
    bus.subscribe("change.abandoned", withdrawOn(service, "change abandoned")),
    bus.subscribe("change.merged", withdrawOn(service, "change merged")),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
