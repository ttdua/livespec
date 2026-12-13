import {
  type DomainError,
  domainError,
  err,
  MODEL_TIERS,
  type ModelRef,
  type ModelTier,
  ok,
  type Result,
  sameModel,
  type TagNeed,
} from "@livespec/contracts";
import type { ModelChoice, ModelRule, RuleCandidate } from "./candidate.ts";
import { FIT_THRESHOLD, fit } from "./fit.ts";
import type { RoundFourOffer } from "./fix-loop.ts";

export type ChooseModelInput = {
  readonly candidates: readonly RuleCandidate[];
  readonly needs: readonly TagNeed[];
  readonly tier: ModelTier;
  readonly allowTierDown: boolean;
  readonly avoid?: ModelRef;
};

type Scored = { readonly candidate: RuleCandidate; readonly fit: number };
type NoCandidate = DomainError<"no-candidate">;

const rankOf = (tier: ModelTier): number => MODEL_TIERS.indexOf(tier);

/** Fit desc, then cost asc (missing last), then input order. */
function best(items: readonly Scored[]): Scored | undefined {
  const cost = (item: Scored): number => item.candidate.costPerMTokens ?? Number.POSITIVE_INFINITY;
  let top: Scored | undefined;
  for (const item of items) {
    if (
      top === undefined ||
      item.fit > top.fit ||
      (item.fit === top.fit && cost(item) < cost(top))
    ) {
      top = item;
    }
  }
  return top;
}

function score(candidates: readonly RuleCandidate[], needs: readonly TagNeed[]): Scored[] {
  return candidates.map((candidate) => ({ candidate, fit: fit(candidate.scores, needs) }));
}

/** The cut tier alone; with `allowTierDown`, then lower tiers nearest first. Never frontier below the cut, never upward. */
function tierWalk(cut: ModelTier, allowTierDown: boolean): ModelTier[] {
  if (!allowTierDown) return [cut];
  const cutRank = rankOf(cut);
  const lower = MODEL_TIERS.filter(
    (tier) => tier !== "frontier" && rankOf(tier) < cutRank,
  ).toSorted((a, b) => rankOf(b) - rankOf(a));
  return [cut, ...lower];
}

/** Drop `avoid` only when another candidate remains. */
function withoutAvoided(
  candidates: readonly RuleCandidate[],
  avoid?: ModelRef,
): readonly RuleCandidate[] {
  if (avoid === undefined) return candidates;
  const others = candidates.filter((candidate) => !sameModel(candidate.model, avoid));
  return others.length > 0 ? others : candidates;
}

function walk(
  scored: readonly Scored[],
  tier: ModelTier,
  usableOnly: boolean,
  allowTierDown: boolean,
): { found: Scored; inCut: boolean } | undefined {
  for (const step of tierWalk(tier, allowTierDown)) {
    const pool = scored.filter(
      (item) => item.candidate.tier === step && (!usableOnly || item.fit >= FIT_THRESHOLD),
    );
    const found = best(pool);
    if (found !== undefined) return { found, inCut: step === tier };
  }
  return undefined;
}

function choice(found: Scored, rule: ModelRule): Result<ModelChoice, NoCandidate> {
  return ok({ candidate: found.candidate, fit: found.fit, rule });
}

export function chooseModel(input: ChooseModelInput): Result<ModelChoice, NoCandidate> {
  const scored = score(withoutAvoided(input.candidates, input.avoid), input.needs);
  const usable = walk(scored, input.tier, true, input.allowTierDown);
  if (usable !== undefined) {
    const cutRule: ModelRule = input.tier === "frontier" ? "frontier" : "cut";
    return choice(usable.found, usable.inCut ? cutRule : "tier-down");
  }
  const weak = walk(scored, input.tier, false, input.allowTierDown);
  if (weak !== undefined) return choice(weak.found, "below-threshold");
  return err(domainError("no-candidate", `no candidate for tier ${input.tier}`));
}

export function chooseRoundFour(
  offer: RoundFourOffer,
  needs: readonly TagNeed[],
): Result<ModelChoice, NoCandidate> {
  const scored = score(offer.candidates, needs);
  const tiers = [...new Set(scored.map((item) => item.candidate.tier))].toSorted(
    (a, b) => rankOf(a) - rankOf(b),
  );
  for (const tier of tiers) {
    const found = best(
      scored.filter((item) => item.candidate.tier === tier && item.fit >= FIT_THRESHOLD),
    );
    if (found !== undefined) return choice(found, "fix-round-four");
  }
  const any = best(scored);
  if (any !== undefined) return choice(any, "fix-round-four");
  return err(domainError("no-candidate", "round four offer is empty"));
}
