import type { RequestId } from "@livespec/contracts";
import { answerAmendment, type AmendmentAnswer } from "./amendments.ts";
import { readRepo, type UnitsServiceDeps } from "./deps.ts";
import { continueStuck } from "./stuck-requests.ts";

/**
 * Routes an answer or a withdrawal to the amendment or the stuck unit opened with the request.
 * A Stuck request changes only on `continue`: `stop` and a withdrawal keep the unit stuck.
 * Events of other requests change nothing.
 */
async function onRequest(
  deps: UnitsServiceDeps,
  requestId: RequestId,
  answer: AmendmentAnswer | "continue" | "other",
): Promise<void> {
  const repo = readRepo(deps);
  const amendment = await repo.amendmentByRequest(requestId);
  if (amendment) {
    await answerAmendment(deps, amendment, answer === "approve" ? "approve" : "reject");
    return;
  }
  if (answer !== "continue") return;
  const unit = await repo.unitByStuck(requestId);
  if (unit) await continueStuck(deps, unit);
}

const answerOf = (optionId: string) =>
  optionId === "approve" || optionId === "reject" || optionId === "continue" ? optionId : "other";

export const requestAnswered = (deps: UnitsServiceDeps, requestId: RequestId, optionId: string) =>
  onRequest(deps, requestId, answerOf(optionId));

export const requestWithdrawn = (deps: UnitsServiceDeps, requestId: RequestId) =>
  onRequest(deps, requestId, "withdrawn");
