import type { EventBus, PhaseKind } from "@livespec/contracts";
import { checkReportOrDefer } from "./base-reports.ts";
import type { UnitsServiceDeps } from "./deps.ts";
import { applyOrDefer, checkEpisodesOrDefer } from "./resume-answers.ts";
import type { UnitsService } from "./units-service.ts";

type Service = Pick<UnitsService, "lock" | "unlock">;

/** Phase kinds at or before the plan phase: entering them never locks, returning to them unlocks. */
const isPlanSide = (kind: PhaseKind): boolean => kind === "specify" || kind === "plan";

/**
 * Locks the plan when its change enters a phase after plan and unlocks it on a return to a
 * specify or plan phase; the service re-reads the change, so a stale event changes nothing.
 * Request answers and withdrawals apply or reject amendments and answer Stuck requests; events
 * of other requests change nothing. Every change of a change's reviews or units ends its stuck
 * episodes that are over. A finished Verify run ends the awaited message about base runs when no
 * run is going. A failed request outcome, episode check or run check is logged and left to a
 * `units.resume` effect; any other failing handler is reported by the bus. Returns the
 * unsubscribe function.
 */
export function attachUnitsLifecycle(
  bus: EventBus,
  service: Service,
  deps: UnitsServiceDeps,
): () => void {
  const stops = [
    bus.subscribe("change.phase-entered", async (event) => {
      const { changeId, phaseKind } = event.payload;
      if (!isPlanSide(phaseKind)) await service.lock(changeId);
    }),
    bus.subscribe("change.phase-returned", async (event) => {
      if (isPlanSide(event.payload.phaseKind)) await service.unlock(event.payload.changeId);
    }),
    bus.subscribe("request.answered", (event) => {
      const { requestId, optionId } = event.payload;
      return applyOrDefer(deps, requestId, { kind: "answered", optionId });
    }),
    bus.subscribe("request.withdrawn", (event) =>
      applyOrDefer(deps, event.payload.requestId, { kind: "withdrawn" }),
    ),
    bus.subscribe("reviews.changed", (event) => checkEpisodesOrDefer(deps, event.payload.changeId)),
    bus.subscribe("verify.finished", (event) => checkReportOrDefer(deps, event.payload.changeId)),
    bus.subscribe("units.changed", (event) => checkEpisodesOrDefer(deps, event.payload.changeId)),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
