import type { RequestId } from "@livespec/contracts";
import { answerAmendment } from "./amendments.ts";
import { readRepo, type UnitsServiceDeps } from "./deps.ts";
import type { RequestOutcome } from "./ports.ts";
import { continueStuck } from "./stuck-requests.ts";

const picked = (outcome: RequestOutcome, optionId: string): boolean =>
  outcome.kind === "answered" && outcome.optionId === optionId;

/**
 * Applies the outcome of a request to the amendment or the stuck unit opened with it.
 * A Stuck request changes only on `continue`: `stop` and a withdrawal keep the unit stuck.
 * Outcomes of other requests change nothing, and so does an outcome applied before.
 */
export async function applyOutcome(
  deps: UnitsServiceDeps,
  requestId: RequestId,
  outcome: RequestOutcome,
): Promise<void> {
  const repo = readRepo(deps);
  const amendment = await repo.amendmentByRequest(requestId);
  if (amendment) {
    await answerAmendment(deps, amendment, picked(outcome, "approve") ? "approve" : "reject");
    return;
  }
  if (!picked(outcome, "continue")) return;
  const unit = await repo.unitByStuck(requestId);
  if (unit) await continueStuck(deps, unit);
}
