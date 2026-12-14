import * as v from "valibot";

const modelId = v.pipe(v.string(), v.minLength(1), v.maxLength(200));

/** Type checks only: range and finiteness are refused by `UsagePrices` so its issues reach the fields. */
export const priceOverrideFormSchema = v.object({
  modelId,
  rates: v.object({
    input: v.number(),
    output: v.number(),
    cacheRead: v.number(),
    cacheWrite: v.number(),
  }),
});

export const modelAliasFormSchema = v.object({ from: modelId, to: modelId });
export const removePriceFormSchema = v.object({ modelId });
export const removeAliasFormSchema = v.object({ from: modelId });
