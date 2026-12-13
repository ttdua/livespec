import {
  domainError,
  err,
  ok,
  type DomainError,
  type ProjectMode,
  type Result,
} from "@livespec/contracts";
import { SEED_CUTPOINTS } from "@livespec/decider";

/** Stored tier cut points of a mode; an absent cut means none (never reached). */
export type TierParameters = {
  readonly mode: ProjectMode;
  readonly basicMax?: number;
  readonly broadMax: number;
  readonly frontierMin?: number;
};

const finiteOrAbsent = (v: number): number | undefined => (Number.isFinite(v) ? v : undefined);

/** Initial parameters, derived from the rules' seed cut points. */
export const TIER_SEED: readonly TierParameters[] = (
  ["budget", "standard", "premium"] as const
).map((mode) => {
  const cut = SEED_CUTPOINTS[mode];
  const basicMax = finiteOrAbsent(cut.basicMax);
  const frontierMin = finiteOrAbsent(cut.frontierMin);
  return {
    mode,
    ...(basicMax === undefined ? {} : { basicMax }),
    broadMax: cut.broadMax,
    ...(frontierMin === undefined ? {} : { frontierMin }),
  };
});

export function validateTierParameters(
  p: TierParameters,
): Result<TierParameters, DomainError<"invalid-parameters">> {
  if (typeof p.broadMax !== "number")
    return err(domainError("invalid-parameters", "broadMax is required"));
  const present = [p.basicMax, p.broadMax, p.frontierMin].filter(
    (c): c is number => c !== undefined,
  );
  const finite = present.every(Number.isFinite);
  const inRange = present.every((c) => c >= 0 && c <= 3);
  const ordered =
    (p.basicMax === undefined || p.basicMax < p.broadMax) &&
    (p.frontierMin === undefined || p.broadMax < p.frontierMin);
  if (finite && inRange && ordered) return ok(p);
  return err(
    domainError(
      "invalid-parameters",
      "tier cuts must be finite, in 0..3 and increasing (basicMax < broadMax < frontierMin)",
    ),
  );
}
