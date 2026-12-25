import type { Effort, ModelTier, SessionRole } from "@livespec/contracts";
import type { RulesSessionDecision } from "@livespec/decider";
import type { EffortParameters } from "../domain/effort-params.ts";
import type { SessionTierBlock } from "../domain/records.ts";
import { RUBRIC_VERSION } from "../domain/rubric.ts";
import type { EffortChoiceData } from "../domain/session-choice.ts";
import type { TierParameters } from "../domain/tier-params.ts";
import type { DecisionDraft } from "./decision-events.ts";
import type { DecisionContext, SessionChoice } from "./types.ts";

export type SessionBase = {
  ctx: DecisionContext;
  requestId: string;
  role: SessionRole;
  offeredTiers: readonly ModelTier[];
  tierParams: TierParameters;
  effortParams: EffortParameters;
  /** Length of the brief's JSON, 0 without one. */
  briefChars: number;
};

/** What a decider entry reached when its answer chose no model: no tier to use, or a busy one. */
export type Reached = {
  readonly entry: string;
  readonly effort: EffortChoiceData;
  readonly tier: SessionTierBlock;
};

function baseDraft({ ctx, requestId, role, briefChars }: SessionBase) {
  return {
    projectId: ctx.projectId,
    ...(ctx.changeId === undefined ? {} : { changeId: ctx.changeId }),
    ...(ctx.sessionId === undefined ? {} : { sessionId: ctx.sessionId }),
    kind: "session" as const,
    mode: ctx.mode,
    role,
    requestId,
    rubricVersion: RUBRIC_VERSION,
    briefChars,
  };
}

function effortBlock(base: SessionBase, data: EffortChoiceData, level: Effort) {
  return {
    ...(data.probabilities === undefined ? {} : { probabilities: data.probabilities }),
    ...(data.score === undefined ? {} : { score: data.score }),
    params: base.effortParams,
    level,
    noop: false,
  };
}

/** The result a rules decision stands for. */
export function choiceOfRules(
  rules: RulesSessionDecision,
  requestedTier: ModelTier,
): SessionChoice {
  return {
    model: rules.model,
    effort: rules.effort,
    reason: rules.reason,
    tier: rules.tier,
    requestedTier,
    rule: rules.rule,
  };
}

/** Answered by an entry inside the requested tier, or the tier it moved to. */
export function answeredDraft(
  base: SessionBase,
  entry: string,
  failed: readonly string[],
  choice: SessionChoice,
  data: EffortChoiceData,
  tier: SessionTierBlock,
): DecisionDraft {
  return {
    ...baseDraft(base),
    entry,
    failedEntries: failed,
    answer: choice,
    reason: choice.reason,
    tier,
    effort: {
      ...effortBlock(base, data, choice.effort),
      ...(data.risk === undefined ? {} : { risk: data.risk }),
    },
  };
}

/** Decided by the rules, after every entry failed or with no tier to use. */
export function rulesDraft(
  base: SessionBase,
  failed: readonly string[],
  choice: SessionChoice,
  reached: Reached | undefined,
): DecisionDraft {
  const tier: SessionTierBlock = {
    ...(reached?.tier ?? {
      offeredTiers: base.offeredTiers,
      cutPoints: base.tierParams,
      requested: choice.requestedTier,
    }),
    used: choice.tier,
    rule: choice.rule,
  };
  return {
    ...baseDraft(base),
    entry: "rules",
    failedEntries: failed,
    answer: choice,
    reason: choice.reason,
    tier,
    ...(reached === undefined
      ? {}
      : { effort: effortBlock(base, reached.effort, choice.effort), answeredBy: reached.entry }),
  };
}

/** No model was chosen, by the rules or because the tier is busy: only what the entry reached is kept. */
export function noCandidateDraft(
  base: SessionBase,
  failed: readonly string[],
  reached: Reached | undefined,
): DecisionDraft {
  return {
    ...baseDraft(base),
    entry: "rules",
    failedEntries: failed,
    answer: null,
    reason: "no candidate could be chosen",
    ...(reached === undefined ? {} : { tier: reached.tier, answeredBy: reached.entry }),
  };
}
