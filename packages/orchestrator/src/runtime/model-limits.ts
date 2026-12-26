import type { Context } from "@earendil-works/chord/context";
import type { Models } from "@earendil-works/pi-ai";
import { AgentDoc, type HookApi } from "@earendil-works/pi-durable";
import type { ModelLimits } from "../domain/context-budget.ts";
import type { ReadyModel } from "./model-source.ts";

/** The limits the model lists; both 0 for a model `models` does not have. */
export function limitsOf(models: Models, ref: ReadyModel): ModelLimits {
  const model = models.getModel(ref.provider, ref.modelId);
  return { contextWindow: model?.contextWindow ?? 0, maxTokens: model?.maxTokens ?? 0 };
}

/** The limits of the model the conversation is set to; both 0 without a known model. */
export async function currentLimits(api: HookApi, context: Context): Promise<ModelLimits> {
  const model = (await api.snapshot(AgentDoc, api.conversationId, context))?.model;
  return model === undefined ? { contextWindow: 0, maxTokens: 0 } : limitsOf(api.models, model);
}
