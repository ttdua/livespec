import type { EventBus, PhaseKind } from "@livespec/contracts";
import type { UnitsService } from "./units-service.ts";

type Service = Pick<UnitsService, "lock" | "unlock">;

/** Phase kinds at or before the plan phase: entering them never locks, returning to them unlocks. */
const isPlanSide = (kind: PhaseKind): boolean => kind === "specify" || kind === "plan";

/**
 * Locks the plan when its change enters a phase after plan and unlocks it on a return to a
 * specify or plan phase. The service re-reads the change, so a stale event changes nothing.
 * A failing handler is reported by the bus; returns the unsubscribe function.
 */
export function attachUnitsLifecycle(bus: EventBus, service: Service): () => void {
  const stops = [
    bus.subscribe("change.phase-entered", async (event) => {
      if (!isPlanSide(event.payload.phaseKind)) await service.lock(event.payload.changeId);
    }),
    bus.subscribe("change.phase-returned", async (event) => {
      if (isPlanSide(event.payload.phaseKind)) await service.unlock(event.payload.changeId);
    }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
