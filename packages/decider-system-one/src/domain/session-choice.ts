import { sameModel, type Effort, type ModelRef, type ModelTier } from "@livespec/contracts";
import type { SessionDecision, SessionDecisionRequest } from "@livespec/contracts";
import { tierOf, type CutPoints } from "@livespec/decider";
import type { EffortParameters } from "./effort-params.ts";
import { effortLevel } from "./effort-level.ts";
import { effortScore } from "./effort-score.ts";
import type { SessionTierBlock, SessionTierRule } from "./records.ts";
import type { TierParameters } from "./tier-params.ts";
import { tierScore } from "./tier-score.ts";

export type EffortChoiceData = {
  readonly level: Effort;
  readonly score?: number;
  readonly probabilities?: Readonly<Partial<Record<Effort, number>>>;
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
function cutPointsOf(p: TierParameters, frontierAllowed: boolean): CutPoints {
  return {
    basicMax: p.basicMax ?? -Infinity,
    broadMax: p.broadMax,
    frontierMin: frontierAllowed ? (p.frontierMin ?? Infinity) : Infinity,
  };
}

function requestedTier(i: SessionChoiceInput, score: number | undefined): Requested {
  const { answer, request } = i;
  if (score !== undefined) {
    const tier = tierOf(score, cutPointsOf(i.tierParams, request.frontierAllowed));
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

/** Highest probability inside the tier, the earliest on a tie; else the answered model if it is in the tier. */
function modelInTier(
  answer: SessionDecision,
  request: SessionDecisionRequest,
  used: ModelTier,
): ModelRef | string {
  const probabilities = answer.modelProbabilities;
  if (probabilities === undefined) {
    const found = request.candidates.find(
      (c) => sameModel(c.model, answer.model) && c.tier === used,
    );
    return found?.model ?? "the answered model is not in the used tier";
  }
  const best = request.candidates.reduce<{ model: ModelRef; p: number } | undefined>(
    (acc, c, index) => {
      const p = probabilities[index] ?? 0;
      if (c.tier !== used || (acc !== undefined && acc.p >= p)) return acc;
      return { model: c.model, p };
    },
    undefined,
  );
  return best?.model ?? "no candidate in the used tier";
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
  return {
    level,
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

  const model = modelInTier(answer, request, used);
  if (typeof model === "string") return { kind: "invalid", reason: model };
  const rule = used === requested.tier ? requested.rule : "tier-down";
  return { kind: "chosen", model, effort, tier: { ...block, used, rule } };
}
