import type { EventBus, PhaseKind } from "@livespec/contracts";
import { requestAnswered, requestWithdrawn } from "./request-answers.ts";
import type { UnitsServiceDeps } from "./deps.ts";
import type { UnitsService } from "./units-service.ts";

type Service = Pick<UnitsService, "lock" | "unlock">;

/** Phase kinds at or before the plan phase: entering them never locks, returning to them unlocks. */
const isPlanSide = (kind: PhaseKind): boolean => kind === "specify" || kind === "plan";

/**
 * Locks the plan when its change enters a phase after plan and unlocks it on a return to a
 * specify or plan phase; the service re-reads the change, so a stale event changes nothing.
 * Request answers and withdrawals apply or reject amendments and answer Stuck requests; events
 * of other requests change nothing. A failing handler is reported by the bus; returns the
 * unsubscribe function.
 */
export function attachUnitsLifecycle(
  bus: EventBus,
  service: Service,
  deps: UnitsServiceDeps,
): () => void {
  const stops = [
    bus.subscribe("change.phase-entered", async (event) => {
      const { changeId, phaseId, phaseKind } = event.payload;
      if (!isPlanSide(phaseKind)) await service.lock(changeId, { id: phaseId, kind: phaseKind });
    }),
    bus.subscribe("change.phase-returned", async (event) => {
      if (isPlanSide(event.payload.phaseKind)) await service.unlock(event.payload.changeId);
    }),
    bus.subscribe("request.answered", (event) =>
      requestAnswered(deps, event.payload.requestId, event.payload.optionId),
    ),
    bus.subscribe("request.withdrawn", (event) => requestWithdrawn(deps, event.payload.requestId)),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
