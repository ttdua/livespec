import type { Models } from "@earendil-works/pi-ai";
import type { ModelLimits } from "../domain/context-budget.ts";
import type { ReadyModel } from "./model-source.ts";

/** The limits the model lists; both 0 for a model `models` does not have. */
export function limitsOf(models: Models, ref: ReadyModel): ModelLimits {
  const model = models.getModel(ref.provider, ref.modelId);
  return { contextWindow: model?.contextWindow ?? 0, maxTokens: model?.maxTokens ?? 0 };
}
