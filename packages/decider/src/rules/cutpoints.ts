import type { ModelTier, ProjectMode } from "@livespec/contracts";

export type CutPoints = {
  readonly basicMax: number;
  readonly broadMax: number;
  readonly frontierMin: number;
};

export type CutPointSource = "seed" | "window";

export const MODE_TARGETS: Readonly<
  Record<
    ProjectMode,
    {
      readonly basic: number;
      readonly broad: number;
      readonly deep: number;
      readonly frontierCap: number;
    }
  >
> = {
  budget: { basic: 50, broad: 40, deep: 10, frontierCap: 0 },
  standard: { basic: 20, broad: 53, deep: 26, frontierCap: 1 },
  premium: { basic: 0, broad: 50, deep: 47, frontierCap: 3 },
};

export const SEED_CUTPOINTS: Readonly<Record<ProjectMode, CutPoints>> = {
  budget: { basicMax: 1.36, broadMax: 1.868, frontierMin: Infinity },
  standard: { basicMax: 1.045, broadMax: 1.636, frontierMin: 2.055 },
  premium: { basicMax: -Infinity, broadMax: 1.36, frontierMin: 1.984 },
};

export const WINDOW_SIZE = 200;
export const WINDOW_MIN = 100;

// Score at the 1-based position for `percent` of n, in whole-percent integer math.
export function quantileAt(sorted: readonly number[], percent: number): number {
  const n = sorted.length;
  const pos = Math.min(Math.max(Math.floor((percent * n + 50) / 100), 1), n);
  return sorted[pos - 1] ?? Infinity;
}

// Lowest score above `broadMax` whose count at or above it fits the cap.
export function frontierCut(sorted: readonly number[], broadMax: number, cap: number): number {
  const limit = Math.floor((cap * sorted.length) / 100);
  if (limit <= 0) return Infinity;
  const above = sorted.filter((score) => score > broadMax);
  const fits = above.find((score, i) => above[i - 1] !== score && above.length - i <= limit);
  return fits ?? Infinity;
}

function windowCutPoints(
  scores: readonly number[],
  target: (typeof MODE_TARGETS)[ProjectMode],
): CutPoints {
  const sorted = scores.toSorted((a, b) => a - b);
  const basicMax = target.basic === 0 ? -Infinity : quantileAt(sorted, target.basic);
  const broadMax = quantileAt(sorted, target.basic + target.broad);
  return { basicMax, broadMax, frontierMin: frontierCut(sorted, broadMax, target.frontierCap) };
}

/** `scores` is oldest first; only the latest WINDOW_SIZE count. */
export function cutPointsFor(
  scores: readonly number[],
  mode: ProjectMode,
  frontierAllowed: boolean,
): { readonly cutPoints: CutPoints; readonly source: CutPointSource } {
  const recent = scores.slice(-WINDOW_SIZE);
  const source: CutPointSource = recent.length < WINDOW_MIN ? "seed" : "window";
  const base =
    source === "seed" ? SEED_CUTPOINTS[mode] : windowCutPoints(recent, MODE_TARGETS[mode]);
  const cutPoints = frontierAllowed ? base : { ...base, frontierMin: Infinity };
  return { cutPoints, source };
}

export function tierOf(score: number, cutPoints: CutPoints): ModelTier {
  if (score >= cutPoints.frontierMin) return "frontier";
  if (score <= cutPoints.basicMax) return "basic";
  if (score <= cutPoints.broadMax) return "broad";
  return "deep";
}
