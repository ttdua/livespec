import type { DeliveryWarning } from "../domain/values.ts";
import type { ItemResult } from "./record.ts";

/** One `skill-collision` warning per delivered skill whose name the agent already owns. */
export function collisionWarnings(
  own: ReadonlySet<string>,
  results: readonly ItemResult[],
): DeliveryWarning[] {
  return results
    .filter((r) => r.outcome === "delivered" && own.has(r.name))
    .map((r) => ({ code: "skill-collision", skill: r.name }));
}
