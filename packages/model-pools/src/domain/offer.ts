import { EFFORTS, type Effort } from "@livespec/contracts";
import type { ModelCost } from "./values.ts";

/** Thinking levels that name an effort, in effort order. */
export function offeredEfforts(levels: readonly string[]): readonly Effort[] {
  return EFFORTS.filter((e) => levels.includes(e));
}

/** Blended USD per million tokens: (3 × input + output) / 4. */
export function blendedCost(c: ModelCost): number | undefined {
  if (c.input === undefined || c.output === undefined) return undefined;
  return (3 * c.input + c.output) / 4;
}
