import type { ChangeCostRef } from "../schemas/change-cost.schema.ts";
import { getChangeCost, getChangeCostBreakdown } from "../remote/usage.remote.ts";

export interface ChangeCostView {
  /** Batched with every other cell of the render. */
  readonly cost: ReturnType<typeof getChangeCost>;
  readonly breakdown: ReturnType<typeof getChangeCostBreakdown>;
}

export function useChangeCost(ref: () => ChangeCostRef): ChangeCostView {
  return {
    get cost() {
      return getChangeCost(ref());
    },
    get breakdown() {
      return getChangeCostBreakdown(ref());
    },
  };
}
