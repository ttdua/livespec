import type { ShapingStep, ShapingStepKind } from "./shaping.ts";

const RAISING: ReadonlySet<ShapingStepKind> = new Set([
  "sources-added",
  "related-issues-recorded",
  "findings-recorded",
]);

/**
 * The reference version of a Shaping: 1 plus the number of its `sources-added`,
 * `related-issues-recorded` and `findings-recorded` timeline rows.
 */
export function referenceVersion(steps: readonly Pick<ShapingStep, "kind">[]): number {
  return 1 + steps.filter((step) => RAISING.has(step.kind)).length;
}
