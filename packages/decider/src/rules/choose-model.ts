import {
  type DomainError,
  type EmptyTier,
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
import { moveRule, reachableTier } from "./tier-walk.ts";

export type ChooseModelInput = {
  readonly candidates: readonly RuleCandidate[];
  readonly needs: readonly TagNeed[];
  readonly tier: ModelTier;
  readonly emptyTier: EmptyTier;
  /** Models that may be used but have no free slot; none of them is ever chosen. */
  readonly busy: readonly RuleCandidate[];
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

type Reach = { readonly used: ModelTier; readonly free: readonly RuleCandidate[] };

/** The tier to use and its free models, leaving `avoid` out of the free and the busy ones. */
function reach(input: ChooseModelInput, avoid?: ModelRef): Reach | undefined {
  const kept = (list: readonly RuleCandidate[]): readonly RuleCandidate[] =>
    avoid === undefined ? list : list.filter((candidate) => !sameModel(candidate.model, avoid));
  const free = kept(input.candidates);
  const present = new Set([...free, ...kept(input.busy)].map((candidate) => candidate.tier));
  const used = reachableTier(input.tier, present, input.emptyTier);
  return used === undefined
    ? undefined
    : { used, free: free.filter((candidate) => candidate.tier === used) };
}

/** A move is named by its direction, whatever the fit. */
function ruleOf(requested: ModelTier, used: ModelTier, chosen: Scored): ModelRule {
  const moved = moveRule(requested, used);
  if (moved !== undefined) return moved;
  if (chosen.fit < FIT_THRESHOLD) return "below-threshold";
  return requested === "frontier" ? "frontier" : "cut";
}

function choice(found: Scored, rule: ModelRule): Result<ModelChoice, NoCandidate> {
  return ok({ candidate: found.candidate, fit: found.fit, rule });
}

/**
 * The best usable free model of the tier that `reachableTier` gives, else the best free one. `avoid`
 * is left out unless that leaves no tier to use. `no-candidate` when there is no tier to use or
 * every model of the tier is busy.
 */
export function chooseModel(input: ChooseModelInput): Result<ModelChoice, NoCandidate> {
  const reached =
    (input.avoid === undefined ? undefined : reach(input, input.avoid)) ?? reach(input);
  const scored = score(reached?.free ?? [], input.needs);
  const found = best(scored.filter((item) => item.fit >= FIT_THRESHOLD)) ?? best(scored);
  if (reached === undefined || found === undefined) {
    return err(domainError("no-candidate", `no candidate for tier ${input.tier}`));
  }
  return choice(found, ruleOf(input.tier, reached.used, found));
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
