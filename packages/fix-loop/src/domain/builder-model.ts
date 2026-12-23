import { sameModel, type ModelRef } from "@livespec/contracts";

/** The model that built the most units, the first in plan order on a tie. */
export function builderModel(
  built: readonly { readonly position: number; readonly model: ModelRef }[],
): ModelRef | undefined {
  const inPlanOrder = built.toSorted((a, b) => a.position - b.position);
  const units = (model: ModelRef) => inPlanOrder.filter((u) => sameModel(u.model, model)).length;
  let best: ModelRef | undefined;
  for (const { model } of inPlanOrder) {
    if (best === undefined || units(model) > units(best)) best = model;
  }
  return best;
}
