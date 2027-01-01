import type { ChangeId, RequestId } from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import { isGateKind, type Request } from "../domain/request.ts";
import { decideWithdraw } from "../domain/rounds.ts";
import type { NewRequest } from "../domain/validate-request.ts";
import { validateNewRequest } from "../validate/validate-request.ts";
import { factsOf, unitRepo, type InUnitDeps, type RequestUnit } from "./deps.ts";
import { insertInUnit } from "./insert.ts";
import { approvedGate, iterationStuckKeys, stuckAnswerOf } from "./queries.ts";
import type { RequestRepository } from "./ports.ts";
import type { IterationStuck } from "./requests-service.ts";
import { writeOutcome, type RequestResult } from "./run-command.ts";

/**
 * Opens a request inside the caller's unit, reading and writing only through it. A refusal has
 * written nothing. A used key returns the stored request without an event.
 *
 * Evidence is not resolved: cite only items the caller read or writes in the unit. The caller
 * publishes the unit's events after commit.
 *
 * @throws for a gate kind other than `shaping-review`, so that the caller's unit rolls back.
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
      if (isGateKind(input.kind) && input.kind !== "shaping-review") {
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

/** Whether a gate of that origin was answered `approve`, read only through the unit. */
export async function gateApprovedInUnit(
  deps: Pick<InUnitDeps, "repos">,
  unit: RequestUnit,
  changeId: ChangeId,
  phaseId: string,
  iteration: number,
): Promise<boolean> {
  const approved = await approvedGate(unitRepo(deps, unit), changeId, phaseId, iteration);
  return approved !== undefined;
}

async function withdrawStoredIn(
  deps: InUnitDeps,
  repo: RequestRepository,
  unit: RequestUnit,
  request: Request,
  reason: string,
): Promise<void> {
  const decision = decideWithdraw(request, reason, factsOf(deps));
  if (!decision.ok) throw new Error(`withdraw ${request.id} refused: ${decision.error.code}`);
  await writeOutcome(repo, unit, request, decision.value);
}

/**
 * Withdraws an open request inside the caller's unit, reading and writing only through it, and
 * records `request.withdrawn` on it for the caller to publish after commit. Does nothing for a
 * request that is closed or not stored.
 */
export function withdrawInUnit(
  deps: InUnitDeps,
  unit: RequestUnit,
  id: RequestId,
  reason: string,
): Promise<void> {
  return deps.tracer.span(
    "requests.withdrawInUnit",
    async (span) => {
      const repo = unitRepo(deps, unit);
      const request = await repo.get(id);
      if (request === undefined) return;
      span.setAttribute("project.id", request.projectId);
      await withdrawStoredIn(deps, repo, unit, request, reason);
    },
    { "request.id": id },
  );
}

/**
 * Withdraws every open gate request of the change inside the caller's unit, also one that awaits a
 * revision, and records `request.withdrawn` per gate on it. Other requests stay as they are.
 */
export function withdrawOpenGatesInUnit(
  deps: InUnitDeps,
  unit: RequestUnit,
  changeId: ChangeId,
  reason: string,
): Promise<void> {
  return deps.tracer.span(
    "requests.withdrawOpenGatesInUnit",
    async () => {
      const repo = unitRepo(deps, unit);
      for (const request of await repo.openByChange(changeId)) {
        if (!isGateKind(request.kind)) continue;
        await withdrawStoredIn(deps, repo, unit, request, reason);
      }
    },
    { "change.id": changeId },
  );
}

/** `stored`: the request was already there; `first` and `again` opened one. */
export type RaisedStuck = Readonly<{ id: RequestId; was: "stored" | "first" | "again" }>;

/** The application's Stuck request of the change-iterations cap. */
function stuckRequest(q: IterationStuck, key: string): NewRequest {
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
    key,
  };
}

/**
 * Raises the Stuck request of the change-iterations cap inside the caller's unit. While the newest
 * one of the change and iteration count is open or answered `continue`, answers that one; after
 * `stop` or a withdrawal opens the next one. Evidence is not resolved: the caller reads the change
 * and its version through the unit. The caller publishes the unit's events after commit.
 *
 * @throws when the request is refused.
 */
export function raiseIterationStuckInUnit(
  deps: InUnitDeps,
  unit: RequestUnit,
  cap: IterationStuck,
): Promise<RaisedStuck> {
  return deps.tracer.span(
    "requests.raiseIterationStuckInUnit",
    async (span): Promise<RaisedStuck> => {
      const repo = unitRepo(deps, unit);
      const { newest, nextKey } = await iterationStuckKeys(repo, cap.changeId, cap.iterations);
      if (newest !== undefined && stuckAnswerOf(newest) !== "not-allowing") {
        return { id: newest.id, was: "stored" };
      }
      const opened = await openInUnit(deps, unit, stuckRequest(cap, nextKey));
      if (!opened.ok) {
        span.setAttribute("error.code", opened.error.code);
        throw new Error(`stuck request of ${cap.changeId} refused: ${opened.error.code}`);
      }
      return { id: opened.value.id, was: newest === undefined ? "first" : "again" };
    },
    { "change.id": cap.changeId, "project.id": cap.projectId },
  );
}
