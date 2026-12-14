import type { EffortTrigger } from "../domain/triggers.ts";
import type { DecisionContext } from "./types.ts";

/** The triggers whose id is not decided yet, in batch order. */
export function pendingTriggers(
  decided: ReadonlySet<string>,
  triggers: readonly EffortTrigger[],
): readonly EffortTrigger[] {
  return triggers.filter((t) => !decided.has(t.id));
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
