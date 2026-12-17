import type { RequestId } from "@livespec/contracts";
import { transact } from "@livespec/store";
import type { DecisionAnswer } from "../domain/decision.ts";
import { answerOf, applyDecisionAnswer, RESUME_EFFECT } from "./answers.ts";
import { readRepo, type ReviewsServiceDeps } from "./deps.ts";
import { errorNameOf } from "./run-command.ts";

/** Retries after the first failed attempt to apply an answer in the event handler. */
const RETRIES = 3;

/**
 * Applies an answer read through `FindingDecisions`, retrying a failure; when it still fails it
 * logs a warning naming the finding and enqueues `reviews.resume`, so the effects dispatcher
 * applies it later without a restart.
 */
async function applyWithRetry(
  deps: ReviewsServiceDeps,
  requestId: RequestId,
  wake: () => void,
  read: () => Promise<DecisionAnswer | undefined>,
): Promise<void> {
  const finding = await readRepo(deps).findingByDecisionRequest(requestId);
  if (finding === undefined) return;
  let failure: unknown;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    try {
      const answer = await read();
      if (answer !== undefined) await applyDecisionAnswer(deps, requestId, answer);
      return;
    } catch (error) {
      failure = error;
    }
  }
  deps.logger.warn("reviews finding answer not applied", {
    findingId: finding.id,
    requestId,
    code: "answer-failed",
    errorName: errorNameOf(failure),
  });
  await transact(deps.db, deps.clock, (unit) =>
    unit.enqueueEffect({
      kind: RESUME_EFFECT,
      // Per failure, so an earlier finished resume never swallows a later one.
      idempotencyKey: `resume:${requestId}:${deps.clock.now().getTime()}`,
      payload: { requestId },
    }),
  );
  wake();
}

/**
 * Applies answers and withdrawals of finding decision requests; events of other requests
 * change nothing. An answer that cannot be applied is retried, then left to the effects
 * dispatcher (`reviews.resume`); `wake` nudges it. Returns the unsubscribe function.
 */
export function attachReviewsLifecycle(
  deps: ReviewsServiceDeps,
  wake: () => void = () => {},
): () => void {
  const stops = [
    deps.bus.subscribe("request.answered", (event) =>
      applyWithRetry(deps, event.payload.requestId, wake, () =>
        answerOf(deps, event.payload.requestId),
      ),
    ),
    deps.bus.subscribe("request.withdrawn", (event) =>
      applyWithRetry(deps, event.payload.requestId, wake, async () => "withdrawn"),
    ),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
