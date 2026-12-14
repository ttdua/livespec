import type { GuardPair, GuardSnapshot, QualityGroup, TuningPolicy } from "./types.ts";

export type GuardResult = {
  readonly holds: boolean;
  readonly reason?: string;
  readonly snapshot: GuardSnapshot;
};

type Pair = { readonly lower: string; readonly higher: string };

const POINTS = 100;

const groupOf = (groups: readonly QualityGroup<string>[], key: string) =>
  groups.find((g) => g.key === key);

function snapshotPair(pair: Pair, groups: readonly QualityGroup<string>[]): GuardPair {
  const lower = groupOf(groups, pair.lower);
  const higher = groupOf(groups, pair.higher);
  return {
    lower: pair.lower,
    higher: pair.higher,
    ...(lower?.firstAttemptGreenRate === undefined
      ? {}
      : { lowerGreen: lower.firstAttemptGreenRate }),
    ...(higher?.firstAttemptGreenRate === undefined
      ? {}
      : { higherGreen: higher.firstAttemptGreenRate }),
    ...(lower?.roundsPerUnit === undefined ? {} : { lowerRounds: lower.roundsPerUnit }),
    ...(higher?.roundsPerUnit === undefined ? {} : { higherRounds: higher.roundsPerUnit }),
    lowerUnits: lower?.units ?? 0,
    higherUnits: higher?.units ?? 0,
  };
}

/** The reason a pair fails the guard, or undefined when it holds. Rates are fractions 0..1. */
function pairFailure(pair: GuardPair, policy: TuningPolicy): string | undefined {
  if (pair.lowerUnits < policy.minUnits || pair.higherUnits < policy.minUnits) {
    return "too few units";
  }
  if (pair.lowerGreen === undefined || pair.higherGreen === undefined) return "no green rate";
  if (pair.lowerRounds === undefined || pair.higherRounds === undefined) return "no rounds";
  if ((pair.higherGreen - pair.lowerGreen) * POINTS > policy.qualityGap) return "quality";
  if (pair.lowerRounds > pair.higherRounds + policy.roundsGap) {
    return "rounds";
  }
  return undefined;
}

/**
 * The quality guard of a lowering over the pairs whose boundary moves up. No pairs holds,
 * raised share included; with pairs, effort also needs the raised share (percent) within
 * `raisedMax`.
 */
export function guard(
  pairs: readonly Pair[],
  groups: readonly QualityGroup<string>[],
  raised: number | undefined,
  policy: TuningPolicy,
  kind: "effort" | "tier",
): GuardResult {
  const snapshot: GuardSnapshot = {
    pairs: pairs.map((p) => snapshotPair(p, groups)),
    ...(kind === "effort" && raised !== undefined ? { raisedShare: raised } : {}),
  };
  const failures = snapshot.pairs.flatMap((p) => pairFailure(p, policy) ?? []);
  if (kind === "effort" && pairs.length > 0 && raised !== undefined && raised > policy.raisedMax) {
    failures.push("raised share");
  }
  const [reason] = failures;
  return reason === undefined ? { holds: true, snapshot } : { holds: false, reason, snapshot };
}
