import type { RequestId } from "@livespec/contracts";
import { answerOf, applyDecisionAnswer } from "./answers.ts";
import { readRepo, type ReviewsServiceDeps } from "./deps.ts";

/** Records an answer read through `FindingDecisions`; other requests change nothing. */
async function requestAnswered(deps: ReviewsServiceDeps, requestId: RequestId): Promise<void> {
  if ((await readRepo(deps).findingByDecisionRequest(requestId)) === undefined) return;
  const answer = await answerOf(deps, requestId);
  if (answer !== undefined) await applyDecisionAnswer(deps, requestId, answer);
}

/**
 * Applies answers and withdrawals of finding decision requests; events of other requests
 * change nothing. A failing handler is reported by the bus, and `resumeDecisions` records
 * what it missed. Returns the unsubscribe function.
 */
export function attachReviewsLifecycle(deps: ReviewsServiceDeps): () => void {
  const stops = [
    deps.bus.subscribe("request.answered", (event) =>
      requestAnswered(deps, event.payload.requestId),
    ),
    deps.bus.subscribe("request.withdrawn", async (event) => {
      await applyDecisionAnswer(deps, event.payload.requestId, "withdrawn");
    }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
