import type { TuningPolicy, TuningState } from "./types.ts";

/** How many instants fall strictly after `at`. */
export const countAfter = (times: readonly Date[], at: Date): number =>
  times.filter((t) => t > at).length;

/**
 * Samples still missing before a parameter may change by `tune`: its cooldown minus the samples
 * after its latest change. A target set after that change lifts the cooldown.
 */
export function cooldownLeft(
  state: TuningState,
  target: { readonly setAt: Date } | undefined,
  samples: readonly Date[],
  policy: TuningPolicy,
): number {
  const { lastChangeAt } = state;
  if (lastChangeAt === undefined) return 0;
  if (target !== undefined && target.setAt > lastChangeAt) return 0;
  return Math.max(0, policy.cooldown - countAfter(samples, lastChangeAt));
}
