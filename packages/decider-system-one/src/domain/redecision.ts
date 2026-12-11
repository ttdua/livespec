import type { Effort } from "@livespec/contracts";

export type RedecisionInput = {
  readonly sessionKind: "main" | "shaping" | "subagent";
  readonly breaksCache: boolean;
  readonly milestone?: { readonly kind: "phase" | "gate" | "answer"; readonly id: string };
  readonly current: Effort;
  readonly fixRound?: number;
  readonly highest: Effort;
};

export type RedecisionOutcome =
  | { readonly action: "ask" }
  | { readonly action: "keep"; readonly reason: string }
  | { readonly action: "fixed"; readonly level: Effort };

const FIX_ROUND_MAX = 5;

/** Whether the effort is asked from the list, kept, or fixed; dedupe by milestone id is the service's job. */
export function decideRedecision(input: RedecisionInput): RedecisionOutcome {
  if (input.fixRound === FIX_ROUND_MAX) return { action: "fixed", level: input.highest };
  if (input.sessionKind === "subagent") return { action: "keep", reason: "subagent session" };
  if (input.breaksCache) return { action: "keep", reason: "effort change breaks the cache" };
  if (input.milestone === undefined) return { action: "keep", reason: "no milestone" };
  return { action: "ask" };
}
