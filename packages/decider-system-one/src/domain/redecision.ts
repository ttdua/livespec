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
};

export type RedecisionOutcome =
  | { readonly action: "ask" }
  | { readonly action: "keep"; readonly reason: string }
  | { readonly action: "fixed"; readonly level: Effort };

const FIX_ROUND_MAX = 5;

/** Whether the effort is asked from the list, kept, or fixed; dedupe by trigger id is the service's job. */
export function decideRedecision(input: RedecisionInput): RedecisionOutcome {
  if (input.fixRound === FIX_ROUND_MAX) return { action: "fixed", level: input.highest };
  if (input.sessionKind === "subagent") return { action: "keep", reason: "subagent session" };
  if (input.breaksCache) return { action: "keep", reason: "effort change breaks the cache" };
  if (input.triggers.length === 0) return { action: "keep", reason: "no trigger" };
  return { action: "ask" };
}
