import type { RequestId } from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import { isGateKind, type Request } from "../domain/request.ts";
import type { NewRequest } from "../domain/validate-request.ts";
import { validateNewRequest } from "../validate/validate-request.ts";
import type { InUnitDeps, RequestUnit } from "./deps.ts";
import { insertInUnit } from "./insert.ts";
import type { IterationStuck } from "./requests-service.ts";
import type { RequestResult } from "./run-command.ts";

/**
 * Opens a request inside the caller's unit, reading and writing only through it. A refusal has
 * written nothing. A used key returns the stored request without an event.
 *
 * Evidence is not resolved: cite only items the caller read or writes in the unit. The caller
 * publishes the unit's events after commit.
 *
 * @throws for a gate kind, so that the caller's unit rolls back.
 */
export function openInUnit(
  deps: InUnitDeps,
  unit: RequestUnit,
  input: NewRequest,
): Promise<RequestResult<Request>> {
  return traced(
    deps.tracer,
    "requests.openInUnit",
    { "project.id": input.projectId },
    async (span) => {
      if (isGateKind(input.kind)) {
        throw new Error(`${input.kind} cannot be opened inside a caller's unit`);
      }
      const valid = validateNewRequest(input);
      if (!valid.ok) return valid;
      const opened = await insertInUnit(deps, unit, valid.value);
      if (opened.ok) span.setAttribute("request.id", opened.value.id);
      return opened;
    },
  );
}

/** The application's Stuck request of the change-iterations cap. */
function stuckRequest(q: IterationStuck): NewRequest {
  return {
    projectId: q.projectId,
    kind: "stuck",
    subject: { kind: "change", changeId: q.changeId },
    origin: q.origin,
    content: {
      ask: `Change iterations cap reached (${q.iterations})`,
      whyNow: q.reason,
      evidence: [{ kind: "change", id: q.changeId, version: q.changeVersion }],
      options: [
        {
          id: "continue",
          label: "Continue",
          consequence: "The change returns and its iteration budget restarts",
          recommended: false,
        },
        {
          id: "stop",
          label: "Stop",
          consequence: "The change stays where it is",
          recommended: false,
        },
      ],
      ifNotAnswered: { blocking: true, onLater: "The change stays stuck" },
    },
    key: `stuck:${q.changeId}:${q.iterations}`,
  };
}

/**
 * Raises the Stuck request of the change-iterations cap inside the caller's unit, once per change
 * and iteration count. Evidence is not resolved: the caller reads the change and its version
 * through the unit. The caller publishes the unit's events after commit.
 *
 * @throws when the request is refused.
 */
export function raiseIterationStuckInUnit(
  deps: InUnitDeps,
  unit: RequestUnit,
  cap: IterationStuck,
): Promise<RequestId> {
  return deps.tracer.span(
    "requests.raiseIterationStuckInUnit",
    async (span) => {
      const opened = await openInUnit(deps, unit, stuckRequest(cap));
      if (!opened.ok) {
        span.setAttribute("error.code", opened.error.code);
        throw new Error(`stuck request of ${cap.changeId} refused: ${opened.error.code}`);
      }
      return opened.value.id;
    },
    { "change.id": cap.changeId, "project.id": cap.projectId },
  );
}
