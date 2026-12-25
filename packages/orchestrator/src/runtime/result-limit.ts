import type { Context } from "@earendil-works/chord/context";
import {
  AgentDoc,
  hook,
  LiveDoc,
  ToolTask,
  type HookApi,
  type HookRegistration,
  type ToolDiagnostic,
  type ToolExecutionResult,
} from "@earendil-works/pi-durable";
import { estimateTokens, shareOf, shorten, type ModelLimits } from "../domain/context-budget.ts";
import { limitsOf } from "./model-limits.ts";

/** The most tokens each text may take so that all of them fit `maxTokens`; no limit when they do. */
function evenLimit(sizes: readonly number[], maxTokens: number): number {
  let left = maxTokens;
  const ascending = sizes.toSorted((a, b) => a - b);
  for (const [i, size] of ascending.entries()) {
    const limit = Math.floor(left / (ascending.length - i));
    if (size > limit) return limit;
    left -= size;
  }
  return Infinity;
}

/**
 * `texts` within `maxTokens` together. The ones below an even share stay whole, and the others share
 * what is left evenly, each shortened with the number of characters left out.
 */
export function shortenEvenly(texts: readonly string[], maxTokens: number): readonly string[] {
  const limit = evenLimit(texts.map(estimateTokens), maxTokens);
  return limit === Infinity ? texts : texts.map((text) => shorten(text, limit));
}

/** The limits of the model the conversation is set to; both 0 without a known model. */
export async function currentLimits(api: HookApi, context: Context): Promise<ModelLimits> {
  const model = (await api.snapshot(AgentDoc, api.conversationId, context))?.model;
  return model === undefined ? { contextWindow: 0, maxTokens: 0 } : limitsOf(api.models, model);
}

/** Tokens one result may take: its own share, or less when its round has more calls than fit. */
async function resultTokens(api: HookApi, context: Context): Promise<number> {
  const limits = await currentLimits(api, context);
  const calls = (await api.snapshot(LiveDoc, api.conversationId, context))?.tools?.length ?? 1;
  return Math.min(
    shareOf(limits, "toolResult"),
    Math.floor(shareOf(limits, "toolRound") / Math.max(calls, 1)),
  );
}

/** Tokens pi-durable adds around the diagnostics it appends to the content of a result. */
function diagnosticsOverhead(diagnostics: readonly ToolDiagnostic[]): number {
  if (diagnostics.length === 0) return 0;
  const heads = diagnostics.map(({ severity }) => `[${severity}] \n`).join("");
  return estimateTokens(`\n<harness>\n${heads}</harness>`);
}

/** `result` with its output and diagnostics within `maxTokens`; the same object when they fit. */
function limited(result: ToolExecutionResult, maxTokens: number): ToolExecutionResult {
  const { output = [], diagnostics = [] } = result;
  const texts = [
    ...output.map((block) => (block.type === "text" ? block.text : "")),
    ...diagnostics.map(({ message }) => message),
  ];
  const short = shortenEvenly(texts, maxTokens - diagnosticsOverhead(diagnostics));
  if (short === texts) return result;
  return {
    ...result,
    output: output.map((block, i) =>
      block.type === "text" ? { ...block, text: short[i] ?? "" } : block,
    ),
    diagnostics: diagnostics.map((diagnostic, i) => ({
      ...diagnostic,
      message: short[output.length + i] ?? "",
    })),
  };
}

/**
 * Shortens every tool result, also an error pi-durable writes itself, to its share of the model's
 * context window, and the results of one round to the share of a round.
 */
export function resultLimitHook(): HookRegistration {
  return hook(ToolTask, {
    afterTool: async (_call, result, api, context) =>
      limited(result, await resultTokens(api, context)),
  });
}
