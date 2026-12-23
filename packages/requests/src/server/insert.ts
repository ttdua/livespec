import { domainError, err, ok } from "@livespec/contracts";
import { gateOrigin } from "../domain/findings.ts";
import { decideOpen } from "../domain/open.ts";
import type { Request } from "../domain/request.ts";
import type { NewRequestValid } from "../domain/validate-request.ts";
import { factsOf, unitRepo, type InUnitDeps, type RequestUnit } from "./deps.ts";
import type { RequestRepository } from "./ports.ts";
import type { RequestResult } from "./run-command.ts";

/** The open gate of the same kind and origin, if `valid` is a gate of a change. */
function openGateOf(
  repo: RequestRepository,
  valid: NewRequestValid,
): Promise<Request | undefined> | undefined {
  const origin = gateOrigin(valid);
  if (origin === undefined) return undefined;
  return repo.openGate(valid.kind, origin.changeId, origin.phaseId, origin.iteration);
}

/** Idempotency key first, then one open gate per kind and origin. */
export async function existingOrBlocked(
  repo: RequestRepository,
  valid: NewRequestValid,
): Promise<RequestResult<Request> | undefined> {
  if (valid.key !== undefined) {
    const existing = await repo.byKey(valid.projectId, valid.key);
    if (existing !== undefined) return ok(existing);
  }
  const blocking = await openGateOf(repo, valid);
  if (blocking === undefined) return undefined;
  return err(
    domainError("gate-already-open", "a gate with that origin is open", {
      requestId: blocking.id,
    }),
  );
}

/**
 * Stores `valid` as an open request in the unit and records `request.opened` on it, unless the
 * key or an open gate settles it first. Runs no port check.
 */
export async function insertInUnit(
  deps: InUnitDeps,
  unit: RequestUnit,
  valid: NewRequestValid,
): Promise<RequestResult<Request>> {
  const repo = unitRepo(deps, unit);
  const settled = await existingOrBlocked(repo, valid);
  if (settled !== undefined) return settled;
  const outcome = decideOpen(valid, deps.ids.next("request"), factsOf(deps));
  const [first] = outcome.rounds;
  if (first === undefined) throw new Error("an opened request has its first round");
  await repo.insert(outcome.request, first, valid.key);
  for (const event of outcome.events) unit.recordEvent(event);
  return ok(outcome.request);
}
