import { sameCuts } from "./position.ts";
import type { QualityGroup, TunedValue, TuningHistoryEntry, TuningPolicy } from "./types.ts";
import { EPS } from "./types.ts";

export type RevertVerdict = "revert" | "keep" | "wait" | "skip";

const POINTS = 100;

/** True while the parameter still holds the values the entry stored (its own fields only). */
export function ownFieldsHold(entry: TuningHistoryEntry, current: TunedValue): boolean {
  if ("lowerMargin" in entry.to) {
    return "lowerMargin" in current && Math.abs(current.lowerMargin - entry.to.lowerMargin) <= EPS;
  }
  return sameCuts(entry.to, current);
}

function worse(
  pair: NonNullable<TuningHistoryEntry["metrics"]["guard"]>["pairs"][number],
  now: QualityGroup<string>,
  policy: TuningPolicy,
): boolean {
  const green = now.firstAttemptGreenRate;
  const greenFell =
    pair.lowerGreen !== undefined &&
    green !== undefined &&
    (pair.lowerGreen - green) * POINTS > policy.qualityGap;
  const rounds = now.roundsPerUnit;
  const roundsRose =
    pair.lowerRounds !== undefined &&
    rounds !== undefined &&
    rounds - pair.lowerRounds > policy.roundsGap;
  return greenFell || roundsRose;
}

/**
 * Whether an applied lowering is to be reverted, from the quality since the change. `skip` when
 * its own fields were changed since; `wait` while a lower level has fewer than `minUnits` units.
 */
export function revertDue(
  entry: TuningHistoryEntry,
  current: TunedValue,
  groups: readonly QualityGroup<string>[],
  raised: number | undefined,
  policy: TuningPolicy,
): RevertVerdict {
  if (!ownFieldsHold(entry, current)) return "skip";
  const snapshot = entry.metrics.guard;
  if (snapshot === undefined || "lowerMargin" in entry.to) return "keep";
  if (raised !== undefined && entry.parameter === "effort-cuts" && raised > policy.raisedMax) {
    return "revert";
  }
  const nows = snapshot.pairs.map((p) => ({
    pair: p,
    now: groups.find((g) => g.key === p.lower),
  }));
  if (nows.some(({ now }) => now === undefined || now.units < policy.minUnits)) return "wait";
  return nows.some(({ pair, now }) => now !== undefined && worse(pair, now, policy))
    ? "revert"
    : "keep";
}

/** The margin rise is reverted when the flip-flop share since is not lower than at the rise. */
export function marginRevertDue(
  entry: TuningHistoryEntry,
  shareAfter: number,
  countAfter: number,
  policy: TuningPolicy,
): "revert" | "keep" | "wait" {
  if (countAfter < policy.minWindow) return "wait";
  const before = entry.metrics.flipFlopShare;
  if (before === undefined) return "keep";
  return shareAfter >= before - EPS ? "revert" : "keep";
}
