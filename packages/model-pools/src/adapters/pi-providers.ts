import type {
  ApiKeyAuth,
  ApiKeyCredential,
  AuthResult,
  Model,
  Provider,
  ProviderStreams,
} from "@earendil-works/pi-ai";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { openAIResponsesApi } from "@earendil-works/pi-ai/api/openai-responses.lazy";
import { createProvider } from "@earendil-works/pi-ai/models";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import type { OrchestratorProvider, ProviderWire } from "../domain/orchestrator-providers.ts";

type CustomProvider = Extract<OrchestratorProvider, { kind: "custom" }>;

/** Placeholder key for a keyless provider: the OpenAI client refuses an empty one. */
const KEYLESS_PLACEHOLDER = "unused";

const LAZY_APIS: Readonly<Record<ProviderWire, () => ProviderStreams>> = {
  "openai-completions": openAICompletionsApi,
  "openai-responses": openAIResponsesApi,
  "anthropic-messages": anthropicMessagesApi,
};

const ZERO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

let builtins: ReadonlyMap<string, Provider> | undefined;

/** The pi-ai provider for a registered orchestrator provider; `undefined` for an unknown built-in. */
export function piProviderOf(provider: OrchestratorProvider): Provider | undefined {
  if (provider.kind === "builtin") {
    builtins ??= new Map(builtinProviders().map((p) => [p.id, p]));
    return builtins.get(provider.id);
  }
  return customProvider(provider);
}

function customProvider(provider: CustomProvider): Provider<ProviderWire> {
  const baseUrl = sdkBaseUrl(provider);
  const models: Model<ProviderWire>[] = provider.models.map((m) => ({
    id: m.id,
    name: m.name,
    api: provider.wire,
    provider: provider.id,
    baseUrl,
    headers: { ...provider.headers },
    input: ["text"],
    cost: { ...ZERO_COST },
    contextWindow: m.contextWindow,
    maxTokens: m.maxTokens,
    reasoning: m.reasoning,
  }));
  return createProvider<ProviderWire>({
    id: provider.id,
    name: provider.name,
    baseUrl,
    headers: { ...provider.headers },
    models,
    api: LAZY_APIS[provider.wire](),
    auth: { apiKey: apiKeyAuth(provider) },
  });
}

/**
 * The Anthropic SDK appends `/v1/messages` to its base URL, so the stored `…/v1` loses its final
 * `/v1` on that wire; the OpenAI clients append `/chat/completions` or `/responses` to it as is.
 */
function sdkBaseUrl(provider: CustomProvider): string {
  if (provider.wire !== "anthropic-messages") return provider.baseUrl;
  return provider.baseUrl.replace(/\/v1$/, "");
}

/** Reads only the stored credential, never the auth context's environment or files. */
function apiKeyAuth(provider: CustomProvider): ApiKeyAuth {
  const name = `${provider.name} API key`;
  if (provider.auth === "none") {
    return { name, resolve: async () => ({ auth: { apiKey: KEYLESS_PLACEHOLDER } }) };
  }
  const bearerHeader =
    provider.wire === "anthropic-messages" && provider.keyHeader === "authorization";
  return {
    name,
    resolve: async ({ credential }: { credential?: ApiKeyCredential }) =>
      keyAuth(credential?.key, bearerHeader),
  };
}

function keyAuth(key: string | undefined, bearerHeader: boolean): AuthResult | undefined {
  if (key === undefined || key === "") return undefined;
  return bearerHeader
    ? { auth: { headers: { authorization: `Bearer ${key}` } } }
    : { auth: { apiKey: key } };
}
