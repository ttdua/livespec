import { domainError, err, ok } from "@livespec/contracts";
import { gateOrigin } from "../domain/findings.ts";
import { decideOpen } from "../domain/open.ts";
import type { Request } from "../domain/request.ts";
import type { NewRequestValid } from "../domain/validate-request.ts";
import { factsOf, unitRepo, type InUnitDeps, type RequestUnit } from "./deps.ts";
import type { RequestRepository } from "./ports.ts";
import { approvedGate } from "./queries.ts";
import type { RequestResult } from "./run-command.ts";

const gateRefusal = (
  code: "gate-already-open" | "gate-approved",
  message: string,
  gate: Request,
): RequestResult<never> => err(domainError(code, message, { requestId: gate.id }));

/**
 * The refusal of a gate of a change: one open gate per kind and origin, and no Define or Plan gate
 * for an approved origin, because the approval froze what it covers.
 */
async function blockedGate(
  repo: RequestRepository,
  valid: NewRequestValid,
): Promise<RequestResult<never> | undefined> {
  const origin = gateOrigin(valid);
  if (origin === undefined) return undefined;
  const { changeId, phaseId, iteration } = origin;
  const open = await repo.openGate(valid.kind, changeId, phaseId, iteration);
  if (open !== undefined) {
    return gateRefusal("gate-already-open", "a gate with that origin is open", open);
  }
  if (valid.kind !== "define-gate" && valid.kind !== "plan-gate") return undefined;
  const approved = await approvedGate(repo, changeId, phaseId, iteration);
  if (approved === undefined) return undefined;
  return gateRefusal("gate-approved", "a gate with that origin was approved", approved);
}

/** Idempotency key first, then what the gates of the origin allow. */
export async function existingOrBlocked(
  repo: RequestRepository,
  valid: NewRequestValid,
): Promise<RequestResult<Request> | undefined> {
  if (valid.key !== undefined) {
    const existing = await repo.byKey(valid.projectId, valid.key);
    if (existing !== undefined) return ok(existing);
  }
  return blockedGate(repo, valid);
}

/**
 * Stores `valid` as an open request in the unit and records `request.opened` on it, unless the
 * key or a gate of its origin settles it first. Runs no port check.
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
