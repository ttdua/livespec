import type { Effort } from "@livespec/contracts";

const OFFERABLE: readonly Effort[] = ["low", "medium", "high", "xhigh"];

/** Levels the decider may be offered, in rank order; `max` is never offered. */
export function offerableEfforts(supported: readonly Effort[]): readonly Effort[] {
  return OFFERABLE.filter((effort) => supported.includes(effort));
}
