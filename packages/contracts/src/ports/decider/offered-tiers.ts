import type { ModelTier } from "../../kernel/values.ts";

/** Tiers a session decision may name; `frontier` only when the project allows it. */
export function offeredTiersFor(frontierAllowed: boolean): readonly ModelTier[] {
  return frontierAllowed ? ["basic", "broad", "deep", "frontier"] : ["basic", "broad", "deep"];
}
