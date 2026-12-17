import type { Async, ChangeId, FindingId, ReviewId, SessionId } from "@livespec/contracts";
import type { BatchAnswer, ReviewErrorCode } from "../domain/errors.ts";
import type { Finding, FindingDecision } from "../domain/finding.ts";
import { resumeDecisions } from "./answers.ts";
import type { Round } from "../domain/round.ts";
import { closeFindings } from "./closing.ts";
import { requestFindingDecision, type DecisionCode } from "./decisions.ts";
import type { ReviewsServiceDeps } from "./deps.ts";
import { rebutFindings, submitFindings, submitVerdicts } from "./findings.ts";
import { completeReview, openRound } from "./rounds.ts";

/** The reviews service; every command runs in a span `reviews.<name>`. */
export type ReviewsService = {
  /** A cap refusal carries `details.requestId`; an open-findings refusal `details.findingIds`. */
  openRound(input: unknown): Async<Round, ReviewErrorCode>;
  submitFindings(
    roundId: ReviewId,
    items: unknown[],
  ): Async<BatchAnswer<Finding>, "round-not-found" | "round-not-open">;
  completeReview(
    roundId: ReviewId,
    summary?: string,
  ): Async<Round, "round-not-found" | "round-not-open">;
  /** Item: `{ findingId; verdict: "confirmed" | "refuted"; reason }`. */
  submitVerdicts(sessionId: SessionId, items: unknown[]): Async<BatchAnswer<Finding>, never>;
  /** Item: `{ findingId; evidence }`. */
  rebutFindings(changeId: ChangeId, items: unknown[]): Async<BatchAnswer<Finding>, never>;
  closeFindings(changeId: ChangeId, items: unknown[]): Async<BatchAnswer<Finding>, never>;
  /** Input: `{ reason; changeName; shapingTitle; consequences; recommended? }`. */
  requestFindingDecision(
    findingId: FindingId,
    input: unknown,
  ): Async<FindingDecision, DecisionCode>;
  /** Records answered decisions the subscription missed; returns how many. */
  resumeDecisions(): Promise<number>;
};

export function createReviewsService(deps: ReviewsServiceDeps): ReviewsService {
  return {
    openRound: (input) => openRound(deps, input),
    submitFindings: (roundId, items) => submitFindings(deps, roundId, items),
    completeReview: (roundId, summary) => completeReview(deps, roundId, summary),
    submitVerdicts: (sessionId, items) => submitVerdicts(deps, sessionId, items),
    rebutFindings: (changeId, items) => rebutFindings(deps, changeId, items),
    closeFindings: (changeId, items) => closeFindings(deps, changeId, items),
    requestFindingDecision: (findingId, input) => requestFindingDecision(deps, findingId, input),
    resumeDecisions: () => resumeDecisions(deps),
  };
}
