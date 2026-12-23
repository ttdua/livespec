export * from "./domain/shaping.ts";
export type { Decision, Facts, NewStep, Outcome } from "./domain/decision.ts";
export { SOURCE_CONTENT_MAX, validateOpen, validateSources } from "./domain/validate-open.ts";
export { validateFindings, type NewFinding } from "./domain/validate-findings.ts";
export { validateBrief, type BriefContext } from "./domain/validate-brief.ts";
export { MAX_NAME_LENGTH, NAME_PATTERN } from "./domain/names.ts";
export { decideOpen, type OpenContext } from "./domain/open.ts";
export { decideActivate } from "./domain/activation.ts";
export {
  decideAddSources,
  decideRecordFindings,
  decideRecordProgress,
  decideRecordRelated,
  freshSources,
  toFindings,
} from "./domain/records.ts";
export { decideDecline, decideRequestChanges, decideSubmitBrief } from "./domain/review.ts";
export { checkRecording, checkReviewDecision, type ReviewOp } from "./domain/review-guard.ts";
export type { ReviewContent } from "./domain/review-content.ts";
export { approvalOrder, decideApproved } from "./domain/approval.ts";
export * from "./domain/effects.ts";
export { contextOf, latestSources, sourceRef } from "./domain/context.ts";
export type {
  FindingCounts,
  FindingRow,
  ShapingRepository,
  ShapingRepositoryFactory,
  SourceRow,
  StoredSource,
} from "./server/ports.ts";
export {
  shapingsMigrations,
  sqliteShapingRepositories,
  type ShapingsDb,
  type ShapingsTables,
} from "./store/index.ts";
export { deriveShapingStatus, type StatusFacts } from "./domain/status.ts";
export { validateRelated } from "./domain/validate-related.ts";
export { shapingItemSource } from "./server/item-source.ts";
export type {
  ChangeCreator,
  ChangeStageOf,
  NewChangeRequest,
  PackPins,
  ShapingForge,
  ShapingLimit,
  ShapingReviews,
  ShapingSignals,
  ShapingUnit,
} from "./server/ports.ts";
export type { ShapingsServiceDeps } from "./server/deps.ts";
export {
  createShapingsService,
  type ListedSource,
  type ShapingDetail,
  type ShapingRow,
  type ShapingsService,
} from "./server/shapings-service.ts";
export { shapingEffectHandlers } from "./server/effect-handlers.ts";
export {
  createShapingHolderSource,
  type ShapingHolder,
  type ShapingHolderSource,
} from "./server/holder-source.ts";
