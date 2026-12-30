import type {
  Async,
  ChangeId,
  FindingId,
  ProjectId,
  ReviewId,
  SessionId,
} from "@livespec/contracts";
import type { BatchAnswer, ReviewErrorCode } from "../domain/errors.ts";
import type { Finding, FindingDecision } from "../domain/finding.ts";
import { resumeDecisions } from "./answers.ts";
import type { Round } from "../domain/round.ts";
import { closeFindings } from "./closing.ts";
import { requestFindingDecision, type DecisionCode } from "./decisions.ts";
import type { ReviewsServiceDeps } from "./deps.ts";
import { rebutFindings, submitFindings, submitVerdicts } from "./findings.ts";
import { cancelRound, completeReview, openRound } from "./rounds.ts";
import {
  exitCheck,
  reviewFindings,
  unitReviews,
  type ReviewsExitCheck,
  type ReviewsFindingsReport,
  type ReviewsUnitReviews,
} from "./adapters.ts";
import {
  findingsForContext,
  handOverIncoming,
  incomingFindings,
  listDeferredFindings,
  listFindings,
  type DeferredRow,
  type IncomingFinding,
  type RoundView,
} from "./reads.ts";

/** The reviews service; every command runs in a span `reviews.<name>`. */
export type ReviewsService = {
  /** A cap refusal carries `details.requestId`; an open-findings refusal `details.findingIds`. */
  openRound(input: unknown): Async<Round, ReviewErrorCode>;
  submitFindings(
    roundId: ReviewId,
    items: unknown[],
  ): Async<BatchAnswer<Finding>, "round-not-found" | "round-not-open" | "batch-too-large">;
  completeReview(
    roundId: ReviewId,
    summary?: string,
  ): Async<Round, "round-not-found" | "round-not-open">;
  /**
   * Cancels an open round with a non-empty one-line `reason` as its summary. Its findings stay
   * open. Publishes `reviews.changed`, never `review.finished`.
   */
  cancelRound(
    roundId: ReviewId,
    reason: string,
  ): Async<Round, "round-not-found" | "round-not-open">;
  /** Item: `{ findingId; verdict: "confirmed" | "refuted" | "unclear"; reason }`. */
  submitVerdicts(
    sessionId: SessionId,
    items: unknown[],
  ): Async<BatchAnswer<Finding>, "batch-too-large">;
  /** Item: `{ findingId; evidence }`. */
  rebutFindings(
    changeId: ChangeId,
    items: unknown[],
  ): Async<BatchAnswer<Finding>, "batch-too-large">;
  closeFindings(
    changeId: ChangeId,
    items: unknown[],
  ): Async<BatchAnswer<Finding>, "batch-too-large">;
  /** Input: `{ reason; changeName; shapingTitle; consequences; recommended? }`. */
  requestFindingDecision(
    findingId: FindingId,
    input: unknown,
  ): Async<FindingDecision, DecisionCode>;
  /** Records answered decisions the subscription missed; returns how many. */
  resumeDecisions(): Promise<number>;
  listFindings(changeId: ChangeId): Promise<readonly RoundView[]>;
  listDeferredFindings(projectId: ProjectId): Promise<readonly DeferredRow[]>;
  incomingFindings(changeId: ChangeId): Promise<readonly IncomingFinding[]>;
  /** Those a new context Input of the change lists: without the ones handed off to its session. */
  findingsForContext(changeId: ChangeId): Promise<readonly IncomingFinding[]>;
  /** Enqueues the handoff of each incoming finding the main session, given its context, lacks. */
  handOverIncoming(changeId: ChangeId): Promise<void>;
  readonly exitCheck: ReviewsExitCheck;
  readonly reviewFindings: ReviewsFindingsReport;
  readonly unitReviews: ReviewsUnitReviews;
};

export function createReviewsService(deps: ReviewsServiceDeps): ReviewsService {
  return {
    openRound: (input) => openRound(deps, input),
    submitFindings: (roundId, items) => submitFindings(deps, roundId, items),
    completeReview: (roundId, summary) => completeReview(deps, roundId, summary),
    cancelRound: (roundId, reason) => cancelRound(deps, roundId, reason),
    submitVerdicts: (sessionId, items) => submitVerdicts(deps, sessionId, items),
    rebutFindings: (changeId, items) => rebutFindings(deps, changeId, items),
    closeFindings: (changeId, items) => closeFindings(deps, changeId, items),
    requestFindingDecision: (findingId, input) => requestFindingDecision(deps, findingId, input),
    resumeDecisions: () => resumeDecisions(deps),
    listFindings: (changeId) => listFindings(deps, changeId),
    listDeferredFindings: (projectId) => listDeferredFindings(deps, projectId),
    incomingFindings: (changeId) => incomingFindings(deps, changeId),
    findingsForContext: (changeId) => findingsForContext(deps, changeId),
    handOverIncoming: (changeId) => handOverIncoming(deps, changeId),
    exitCheck: exitCheck(deps),
    reviewFindings: reviewFindings(deps),
    unitReviews: unitReviews(deps),
  };
}
