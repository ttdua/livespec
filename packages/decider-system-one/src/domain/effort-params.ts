import {
  domainError,
  err,
  ok,
  type DomainError,
  type ProjectMode,
  type Result,
} from "@livespec/contracts";

export type EffortParameters = {
  readonly mode: ProjectMode;
  readonly lowMax: number;
  readonly mediumMax: number;
  readonly highMax: number;
  readonly lowerMargin: number;
};

/** Initial parameters, written into the store once by `seed()`. */
export const EFFORT_SEED: readonly EffortParameters[] = (
  ["budget", "standard", "premium"] as const
).map((mode) => ({ mode, lowMax: 0.98, mediumMax: 1.43, highMax: 2.06, lowerMargin: 0.1 }));

export function validateParameters(
  p: EffortParameters,
): Result<EffortParameters, DomainError<"invalid-parameters">> {
  const cuts = [p.lowMax, p.mediumMax, p.highMax];
  const finite = [...cuts, p.lowerMargin].every(Number.isFinite);
  const inRange = cuts.every((c) => c >= 0 && c <= 3);
  const increasing = p.lowMax < p.mediumMax && p.mediumMax < p.highMax;
  const marginOk = p.lowerMargin >= 0 && p.lowerMargin <= 1;
  if (finite && inRange && increasing && marginOk) return ok(p);
  return err(
    domainError(
      "invalid-parameters",
      "cuts must be finite, in 0..3 and increasing; margin in 0..1",
    ),
  );
}
