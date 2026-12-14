import { frontierCut, quantileAt } from "@livespec/decider";
import type { EffortParameters } from "../effort-params.ts";
import type { TierParameters } from "../tier-params.ts";
import { roundTo } from "./round.ts";
import type { EffortSample, TierSample } from "./samples.ts";
import { EPS, type EffortShares, type TierShares, type TunedValue } from "./types.ts";

const MAX_CUT = 3;

const sortedScores = (samples: readonly { readonly score: number }[]): readonly number[] =>
  samples.map((s) => s.score).toSorted((a, b) => a - b);

const cut = (sorted: readonly number[], percent: number): number =>
  roundTo(quantileAt(sorted, percent), 3);

/** New effort cuts by the position rule; the margin and mode stay as stored. */
export function effortCuts(
  samples: readonly EffortSample[],
  target: EffortShares,
  current: EffortParameters,
): EffortParameters {
  const sorted = sortedScores(samples);
  return {
    ...current,
    lowMax: cut(sorted, target.low),
    mediumMax: cut(sorted, target.low + target.medium),
    highMax: cut(sorted, target.low + target.medium + target.high),
  };
}

/** A cut that is infinite (no score fits) is absent, never stored. */
const finiteOrAbsent = (v: number): number | undefined => (Number.isFinite(v) ? v : undefined);

/**
 * New tier cuts by the position rule. `frontierMin` comes from the frontier-offered samples
 * only, and stays as stored when fewer than `minWindow` of them exist.
 */
export function tierCuts(
  samples: readonly TierSample[],
  target: TierShares,
  current: TierParameters,
  minWindow: number,
): TierParameters {
  const sorted = sortedScores(samples);
  const offered = sortedScores(samples.filter((s) => s.frontierOffered));
  const basicMax = target.basic === 0 ? undefined : finiteOrAbsent(cut(sorted, target.basic));
  const broadMax = finiteOrAbsent(cut(sorted, target.basic + target.broad)) ?? current.broadMax;
  const frontierMin =
    offered.length < minWindow
      ? current.frontierMin
      : finiteOrAbsent(roundTo(frontierCut(offered, broadMax, target.frontier), 3));
  return {
    mode: current.mode,
    ...(basicMax === undefined ? {} : { basicMax }),
    broadMax,
    ...(frontierMin === undefined ? {} : { frontierMin }),
  };
}

type Cuts = Readonly<Record<string, number | undefined>>;

const cutsOf = (v: TunedValue): Cuts => v;

/** Each present cut within its seed ± `anchor` and within 0..3; a cut with no seed only 0..3. */
export function withinAnchor(
  computed: TunedValue,
  seed: TunedValue,
  anchor: number,
): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  const seeds = cutsOf(seed);
  for (const [key, value] of Object.entries(cutsOf(computed))) {
    if (value === undefined) continue;
    if (value < -EPS || value > MAX_CUT + EPS) {
      return { ok: false, reason: `${key} ${value} is outside 0..${MAX_CUT}` };
    }
    const base = seeds[key];
    if (base !== undefined && Math.abs(value - base) > anchor + EPS) {
      return { ok: false, reason: `${key} ${value} is outside the anchor ${base} ± ${anchor}` };
    }
  }
  return { ok: true };
}

/** Same present cuts, each equal within EPS. */
export function sameCuts(a: TunedValue, b: TunedValue): boolean {
  const left = cutsOf(a);
  const right = cutsOf(b);
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every((key) => {
    const x = left[key];
    const y = right[key];
    if (x === undefined || y === undefined) return x === y;
    return Math.abs(x - y) <= EPS;
  });
}
