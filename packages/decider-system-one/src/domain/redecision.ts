import type { Effort } from "@livespec/contracts";
import type { EffortTrigger } from "./triggers.ts";

export type RedecisionInput = {
  readonly sessionKind: "main" | "shaping" | "subagent";
  readonly breaksCache: boolean;
  /** The batch decided together; empty means no trigger. */
  readonly triggers: readonly EffortTrigger[];
  readonly current: Effort;
  readonly fixRound?: number;
  readonly highest: Effort;
  /** The efforts a decider may be offered (`offerableEfforts` of the model's support). */
  readonly offered: readonly Effort[];
};

export type RedecisionOutcome =
  | { readonly action: "ask" }
  | { readonly action: "keep"; readonly reason: string }
  | { readonly action: "fixed"; readonly level: Effort; readonly reason: string };

const FIX_ROUND_MAX = 5;
const FIX_ROUND_REASON = "fix round 5 uses the highest supported level";

/** Whether the effort is asked from the list, kept, or fixed; dedupe by trigger id is the service's job. */
export function decideRedecision(input: RedecisionInput): RedecisionOutcome {
  if (input.fixRound === FIX_ROUND_MAX) {
    return { action: "fixed", level: input.highest, reason: FIX_ROUND_REASON };
  }
  if (input.sessionKind === "subagent") return { action: "keep", reason: "subagent session" };
  if (input.breaksCache) return { action: "keep", reason: "effort change breaks the cache" };
  if (input.triggers.length === 0) return { action: "keep", reason: "no trigger" };
  const [only, ...rest] = input.offered;
  if (only === undefined) return { action: "keep", reason: "no offerable effort" };
  if (rest.length === 0) return { action: "fixed", level: only, reason: "single offered level" };
  return { action: "ask" };
}
