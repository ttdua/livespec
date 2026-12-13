import { domainError, err, ok } from "@livespec/contracts";
import { formatReference } from "@livespec/references";
import { gateFindingsRefusal, gateReview } from "../domain/findings.ts";
import type { NewRequestValid } from "../domain/validate-request.ts";
import type { RequestsServiceDeps } from "./deps.ts";
import type { RequestResult } from "./run-command.ts";

/** Every evidence reference resolves (a changed item counts); one resolver call. */
async function evidenceResolves(
  deps: RequestsServiceDeps,
  valid: NewRequestValid,
): Promise<RequestResult<undefined>> {
  const resolutions = await deps.evidence.resolveMany(valid.projectId, valid.content.evidence);
  const missing = resolutions.filter((r) => r.status === "missing");
  if (missing.length === 0) return ok(undefined);
  return err(
    domainError("unresolved-evidence", "evidence does not resolve", {
      references: missing.map((r) => formatReference(r.reference)),
    }),
  );
}

/** A Define or Plan gate of a change is refused while its review has open findings. */
async function findingsClear(
  deps: RequestsServiceDeps,
  valid: NewRequestValid,
): Promise<RequestResult<undefined>> {
  const review = gateReview(valid.kind);
  const { phaseId, iteration } = valid.origin;
  if (
    review === undefined ||
    valid.subject.kind !== "change" ||
    phaseId === undefined ||
    iteration === undefined
  ) {
    return ok(undefined);
  }
  const report = await deps.findings.ofPhase({
    changeId: valid.subject.changeId,
    phaseId,
    iteration,
    review,
  });
  const refusal = gateFindingsRefusal(valid.kind, report);
  return refusal === undefined ? ok(undefined) : err(refusal);
}

/**
 * The port checks of opening and revising: evidence, then gate findings.
 * Runs outside any unit (the adapters share the store's single connection).
 */
export async function admit(
  deps: RequestsServiceDeps,
  valid: NewRequestValid,
): Promise<RequestResult<undefined>> {
  const evidence = await evidenceResolves(deps, valid);
  if (!evidence.ok) return evidence;
  return findingsClear(deps, valid);
}
