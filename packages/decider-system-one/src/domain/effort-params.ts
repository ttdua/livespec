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

/**
 * Initial parameters, written into the store once by `seed()`.
 *
 * Taken from 1988 answered main decisions of the owner's pi-jev-pilot ledger (a pi coding
 * workload, not livespec's). The cut points are the effort-score values at the cumulative
 * 10%/40%/80% positions of those decisions, giving the owner's chosen 10/30/40/20 mix of
 * low/medium/high/xhigh. The three modes share the values; this is a starting point for the
 * later tune change.
 */
export const EFFORT_SEED: readonly EffortParameters[] = (
  ["budget", "standard", "premium"] as const
).map((mode) => ({ mode, lowMax: 0.38, mediumMax: 0.98, highMax: 1.83, lowerMargin: 0.1 }));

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
