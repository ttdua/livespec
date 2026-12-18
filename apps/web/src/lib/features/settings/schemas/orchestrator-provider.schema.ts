import * as v from "valibot";

const text = v.pipe(v.string(), v.maxLength(2048));
const identifier = v.pipe(v.string(), v.minLength(1), v.maxLength(64));
const modelId = v.pipe(v.string(), v.minLength(1), v.maxLength(256));

const headerEntry = v.object({ name: text, value: text });

const providerModel = v.object({
  id: text,
  name: text,
  contextWindow: v.number(),
  maxTokens: v.number(),
  reasoning: v.optional(v.boolean(), false),
});

/**
 * Register a provider, or edit it when `originalId` is sent. Headers and models are lists the
 * domain validates; a custom-only field is optional so a built-in provider submits only id/name.
 */
export const providerFormSchema = v.object({
  originalId: v.optional(identifier),
  kind: v.picklist(["builtin", "custom"]),
  id: text,
  name: text,
  wire: v.optional(text),
  baseUrl: v.optional(text),
  auth: v.optional(text),
  keyHeader: v.optional(text),
  headers: v.optional(v.array(headerEntry), []),
  models: v.optional(v.array(providerModel), []),
});
export type ProviderForm = v.InferOutput<typeof providerFormSchema>;

export const providerIdFormSchema = v.object({ id: identifier });

/** `_key` is a form field so a refused submission never sends it back. */
export const providerKeyFormSchema = v.object({
  providerId: identifier,
  _key: v.pipe(v.string(), v.minLength(1)),
});

export const providerClearKeyFormSchema = v.object({ providerId: identifier });

export const poolModelAddFormSchema = v.object({
  modelId,
  notes: v.optional(v.pipe(v.string(), v.maxLength(2048))),
});

export const poolModelRemoveFormSchema = v.object({ modelId });

export const discoverArgumentSchema = identifier;
