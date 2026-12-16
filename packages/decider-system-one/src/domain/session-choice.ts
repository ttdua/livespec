import { sameModel, type Effort, type ModelRef, type ModelTier } from "@livespec/contracts";
import type { SessionDecision, SessionDecisionRequest } from "@livespec/contracts";
import { knownSignals, tierOf, type CutPoints } from "@livespec/decider";
import { decodeDeciderContext } from "./context.ts";
import type { EffortParameters } from "./effort-params.ts";
import { effortLevel } from "./effort-level.ts";
import { effortScore } from "./effort-score.ts";
import type { RiskBlock, SessionTierBlock, SessionTierRule } from "./records.ts";
import { riskFloor } from "./risk-floor.ts";
import { SESSION_RUBRIC } from "./rubric.ts";
import type { TierParameters } from "./tier-params.ts";
import { tierScore } from "./tier-score.ts";

export type EffortChoiceData = {
  readonly level: Effort;
  readonly score?: number;
  readonly probabilities?: Readonly<Partial<Record<Effort, number>>>;
  readonly risk?: RiskBlock;
};

export type SessionChoiceInput = {
  readonly answer: SessionDecision;
  readonly request: SessionDecisionRequest;
  readonly tierParams: TierParameters;
  readonly effortParams: EffortParameters;
  readonly allowTierDown: boolean;
};

export type SessionChoice =
  | {
      readonly kind: "chosen";
      readonly model: ModelRef;
      readonly effort: EffortChoiceData;
      readonly tier: SessionTierBlock;
    }
  | {
      readonly kind: "empty-tier";
      readonly effort: EffortChoiceData;
      readonly tier: SessionTierBlock;
    }
  | { readonly kind: "invalid"; readonly reason: string };

type Requested =
  | { readonly ok: true; readonly tier: ModelTier; readonly rule: SessionTierRule }
  | { readonly ok: false; readonly reason: string };

/** Stored cut points as numbers: absent is never reached; frontier off disables its cut. */
export function tierCutPointsOf(p: TierParameters, frontierAllowed: boolean): CutPoints {
  return {
    basicMax: p.basicMax ?? -Infinity,
    broadMax: p.broadMax,
    frontierMin: frontierAllowed ? (p.frontierMin ?? Infinity) : Infinity,
  };
}

function requestedTier(i: SessionChoiceInput, score: number | undefined): Requested {
  const { answer, request } = i;
  if (score !== undefined) {
    const tier = tierOf(score, tierCutPointsOf(i.tierParams, request.frontierAllowed));
    return { ok: true, tier, rule: "cut" };
  }
  if (answer.tier !== undefined) return { ok: true, tier: answer.tier, rule: "answered-tier" };
  if (answer.tierProbabilities !== undefined)
    return { ok: false, reason: "tier probabilities carry no score and no tier was answered" };
  const candidate = request.candidates.find((c) => sameModel(c.model, answer.model));
  if (candidate === undefined)
    return { ok: false, reason: "the answered model is not among the candidates" };
  return { ok: true, tier: candidate.tier, rule: "answered-model" };
}

const LOWER_FIRST: readonly ModelTier[] = ["deep", "broad", "basic"];

/** The requested tier when it has a candidate; else the nearest lower one if allowed, never frontier. */
function usedTier(
  requested: ModelTier,
  candidateTiers: ReadonlySet<ModelTier>,
  allowTierDown: boolean,
): ModelTier | undefined {
  if (candidateTiers.has(requested)) return requested;
  if (!allowTierDown) return undefined;
  const start = LOWER_FIRST.indexOf(requested);
  const below = start < 0 ? LOWER_FIRST : LOWER_FIRST.slice(start + 1);
  return below.find((t) => candidateTiers.has(t));
}

type ModelPick =
  | { readonly found: true; readonly model: ModelRef }
  | { readonly found: false; readonly reason: string };

/**
 * Highest probability inside the tier, the earliest on a tie; the answered model as is when
 * there is no tier question or no probabilities, if it is in the used tier.
 */
function modelInTier(
  answer: SessionDecision,
  request: SessionDecisionRequest,
  used: ModelTier,
  rule: SessionTierRule,
): ModelPick {
  const probabilities = rule === "answered-model" ? undefined : answer.modelProbabilities;
  if (probabilities === undefined) {
    const answered = request.candidates.find(
      (c) => sameModel(c.model, answer.model) && c.tier === used,
    );
    if (answered === undefined)
      return { found: false, reason: "the answered model is not in the used tier" };
    return { found: true, model: answered.model };
  }
  const best = request.candidates.reduce<{ model: ModelRef; p: number } | undefined>(
    (acc, c, index) => {
      const p = probabilities[index] ?? 0;
      if (c.tier !== used || (acc !== undefined && acc.p >= p)) return acc;
      return { model: c.model, p };
    },
    undefined,
  );
  if (best === undefined) return { found: false, reason: "no candidate in the used tier" };
  return { found: true, model: best.model };
}

/** Effort at creation: score from the probabilities, no lowering margin. */
function effortAtCreation(i: SessionChoiceInput): EffortChoiceData {
  const { answer, request, effortParams } = i;
  const score = effortScore(answer.effortProbabilities, request.offeredEfforts);
  const { level } = effortLevel({
    score,
    answered: answer.effort,
    params: effortParams,
    offered: request.offeredEfforts,
  });
  const floored = riskFloor({
    level,
    offered: request.offeredEfforts,
    signals: knownSignals(decodeDeciderContext(request.context).riskSignals),
    probabilities: answer.riskProbabilities,
    threshold: SESSION_RUBRIC.riskThreshold,
  });
  return {
    level: floored.level,
    risk: floored.block,
    ...(score === undefined ? {} : { score }),
    ...(answer.effortProbabilities === undefined
      ? {}
      : { probabilities: answer.effortProbabilities }),
  };
}

export function chooseSession(i: SessionChoiceInput): SessionChoice {
  const { answer, request } = i;
  const score = tierScore(answer.tierProbabilities, request.offeredTiers);
  const requested = requestedTier(i, score);
  if (!requested.ok) return { kind: "invalid", reason: requested.reason };

  const candidateTiers = new Set(request.candidates.map((c) => c.tier));
  const used = usedTier(requested.tier, candidateTiers, i.allowTierDown);
  const block: SessionTierBlock = {
    offeredTiers: request.offeredTiers,
    ...(answer.tierProbabilities === undefined
      ? {}
      : { tierProbabilities: answer.tierProbabilities }),
    ...(score === undefined ? {} : { tierScore: score }),
    cutPoints: i.tierParams,
    requested: requested.tier,
    rule: requested.rule,
    ...(answer.modelProbabilities === undefined
      ? {}
      : { modelProbabilities: answer.modelProbabilities }),
  };
  const effort = effortAtCreation(i);
  if (used === undefined) return { kind: "empty-tier", effort, tier: block };

  const pick = modelInTier(answer, request, used, requested.rule);
  if (!pick.found) return { kind: "invalid", reason: pick.reason };
  const rule = used === requested.tier ? requested.rule : "tier-down";
  return { kind: "chosen", model: pick.model, effort, tier: { ...block, used, rule } };
}
