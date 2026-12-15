import type { EffortTrigger } from "../domain/triggers.ts";
import type { DecisionContext } from "./types.ts";

/** The triggers whose id is not decided yet, in batch order; a repeated id keeps its first. */
export function pendingTriggers(
  decided: ReadonlySet<string>,
  triggers: readonly EffortTrigger[],
): readonly EffortTrigger[] {
  const seen = new Set<string>();
  return triggers.filter((t) => {
    if (decided.has(t.id) || seen.has(t.id)) return false;
    seen.add(t.id);
    return true;
  });
}

/**
 * One effort decision runs per key: the session id, or the sorted trigger ids when there is
 * no session (the store's unique index does not cover a NULL session).
 */
export function inFlightKey(ctx: DecisionContext): string {
  return (
    ctx.sessionId ??
    ctx.triggers
      .map((t) => t.id)
      .toSorted()
      .join(",")
  );
}
