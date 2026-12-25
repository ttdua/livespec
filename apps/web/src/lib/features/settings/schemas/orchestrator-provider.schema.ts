import type { KeyHeader, ProviderAuthMode, ProviderWire } from "@livespec/model-pools";
import * as v from "valibot";
import { wholeNumber } from "./fields.ts";

export const WIRES = [
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
] as const satisfies readonly ProviderWire[];
export const AUTH_MODES = ["api-key", "none"] as const satisfies readonly ProviderAuthMode[];
export const KEY_HEADERS = ["authorization", "x-api-key"] as const satisfies readonly KeyHeader[];

const text = v.pipe(v.string(), v.maxLength(2048));
const identifier = v.pipe(v.string(), v.minLength(1), v.maxLength(64));
const modelId = v.pipe(v.string(), v.minLength(1, "Enter a model."), v.maxLength(256));

const headerEntry = v.object({
  name: text,
  value: v.pipe(text, v.nonEmpty("must be a non-empty string")),
});

const providerModel = v.object({
  id: text,
  name: text,
  contextWindow: v.optional(wholeNumber, 0),
  maxTokens: v.optional(wholeNumber, 0),
  reasoning: v.optional(v.boolean(), false),
});

/**
 * Register a provider, or edit it when `originalId` is sent. Headers and models are lists the
 * domain validates, with `undefined` where the form dropped a row; a custom-only field is optional so a built-in provider submits only id/name.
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
  headers: v.optional(v.array(v.optional(headerEntry)), []),
  models: v.optional(v.array(v.optional(providerModel)), []),
});
export type ProviderForm = v.InferOutput<typeof providerFormSchema>;

export const providerIdFormSchema = v.object({ id: identifier });

/** `_key` is a form field so a refused submission never sends it back. */
export const providerKeyFormSchema = v.object({
  providerId: identifier,
  _key: v.pipe(v.string(), v.minLength(1, "Enter a key.")),
});

export const providerClearKeyFormSchema = v.object({ providerId: identifier });

export const poolModelAddFormSchema = v.object({
  modelId,
  notes: v.optional(v.pipe(v.string(), v.maxLength(2048))),
});

export const poolModelRemoveFormSchema = v.object({ modelId });

export const discoverArgumentSchema = identifier;
