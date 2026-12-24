import { domainError, err, ok } from "@livespec/contracts";
import { formatReference } from "@livespec/references";
import { gateFindingsRefusal, gateReviewQuery } from "../domain/findings.ts";
import { distinctReferences } from "../domain/request.ts";
import type { NewRequestValid } from "../domain/validate-request.ts";
import type { RequestsServiceDeps } from "./deps.ts";
import type { RequestResult } from "./run-command.ts";

/**
 * Loads the evidence and claim references, then requires every evidence reference to resolve (a
 * changed item counts). Missing references are reported before those that could not be checked.
 */
async function evidenceResolves(
  deps: RequestsServiceDeps,
  valid: NewRequestValid,
): Promise<RequestResult<undefined>> {
  const { projectId, content } = valid;
  const notLoaded = await deps.evidence.load(projectId, distinctReferences(content));
  const unchecked = new Set(notLoaded.map(formatReference));
  const resolutions = await deps.evidence.resolveMany(projectId, content.evidence);
  const missing = resolutions
    .filter((r) => r.status === "missing")
    .map((r) => formatReference(r.reference));
  if (missing.length === 0) return ok(undefined);
  const unresolved = missing.filter((ref) => !unchecked.has(ref));
  return err(
    unresolved.length > 0
      ? domainError("unresolved-evidence", "evidence does not resolve", { references: unresolved })
      : domainError("evidence-unavailable", "evidence could not be checked", {
          references: missing,
        }),
  );
}

/** A Define or Plan gate of a change is refused while its review has open findings. */
async function findingsClear(
  deps: RequestsServiceDeps,
  valid: NewRequestValid,
): Promise<RequestResult<undefined>> {
  const query = gateReviewQuery(valid);
  if (query === undefined) return ok(undefined);
  const report = await deps.findings.ofPhase(query);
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
