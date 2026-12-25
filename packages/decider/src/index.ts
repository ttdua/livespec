export { type RuleOutcome, orRules } from "./fallback.ts";
export {
  BUILD_MODE_SETTINGS,
  type BuildModeInput,
  type BuildModeRule,
  type BuildModeSetting,
  decideBuildMode,
} from "./rules/build-mode.ts";
export type { ModelChoice, ModelRule, RuleCandidate } from "./rules/candidate.ts";
export { type ChooseModelInput, chooseModel, chooseRoundFour } from "./rules/choose-model.ts";
export { moveRule, reachableTier } from "./rules/tier-walk.ts";
export {
  type CutPoints,
  type CutPointSource,
  cutPointsFor,
  frontierCut,
  MODE_TARGETS,
  quantileAt,
  SEED_CUTPOINTS,
  tierOf,
  WINDOW_MIN,
  WINDOW_SIZE,
} from "./rules/cutpoints.ts";
export { decideEffort, type EffortRule, workEffort } from "./rules/effort.ts";
export { FIT_THRESHOLD, fit } from "./rules/fit.ts";
export {
  type FixLoopStep,
  fixLoopStep,
  type RoundFourOffer,
  roundFourOffer,
  roundFourShortlist,
} from "./rules/fix-loop.ts";
export { knowledgeScore } from "./rules/knowledge.ts";
export { inferUnitTags, isDataFile, workProfile } from "./rules/profile.ts";
export {
  knownSignals,
  RISK_SIGNAL_MEANINGS,
  RISK_SIGNALS,
  type RiskSignal,
  riskSignalsOf,
} from "./rules/risk.ts";
export {
  decideSessionByRules,
  type RulesSessionDecision,
  type SessionRulesInput,
} from "./rules/session.ts";
export type {
  ImplementerWork,
  MainWork,
  ReviewerPersona,
  ReviewerWork,
  ScoutWork,
  ShapingWork,
  VerifierWork,
  Work,
} from "./rules/work.ts";
export {
  boundWorkBrief,
  LIST_MAX,
  LONG_TEXT_MAX,
  SHORT_TEXT_MAX,
  WORK_BRIEF_MAX_CHARS,
  workBrief,
  type WorkBriefSource,
} from "./rules/brief.ts";
export { cutText } from "@livespec/contracts";
export { workFactsOf } from "./rules/facts.ts";
