import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";
import type {
  DiscoveredModel,
  DiscoveryFailureReason,
  OrchestratorProvider,
  ProviderWire,
} from "../domain/orchestrator-providers.ts";
import type { ProviderModelCatalog } from "./ports.ts";

type Custom = Extract<OrchestratorProvider, { kind: "custom" }>;
type Failure = DomainError<"discovery-failed">;

const DEFAULT_TIMEOUT_MS = 10_000;

const WIRE_ENDPOINT: Record<ProviderWire, string> = {
  "openai-completions": "/chat/completions",
  "openai-responses": "/responses",
  "anthropic-messages": "/messages",
};

/** Messages carry the reason and status only, never a body or a header value. */
function failure(reason: DiscoveryFailureReason, status?: number): Failure {
  const details = status === undefined ? { reason } : { reason, status };
  const message =
    reason === "http-status"
      ? `provider discovery failed: http-status ${status}`
      : `provider discovery failed: ${reason}`;
  return domainError("discovery-failed", message, details);
}

function requestHeaders(provider: Custom, key: string | undefined): Headers {
  const headers = new Headers(provider.headers);
  if (provider.wire === "anthropic-messages") headers.set("anthropic-version", "2023-06-01");
  if (provider.auth === "api-key" && key !== undefined) {
    if (provider.keyHeader === "x-api-key") headers.set("x-api-key", key);
    else headers.set("authorization", `Bearer ${key}`);
  }
  return headers;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toModel(item: unknown, endpoint: string): DiscoveredModel | undefined {
  if (!isRecord(item) || typeof item["id"] !== "string") return undefined;
  const endpoints = item["supported_endpoints"];
  if (Array.isArray(endpoints) && !endpoints.includes(endpoint)) return undefined;
  const name = typeof item["name"] === "string" ? item["name"] : item["id"];
  const context = item["context_length"];
  return typeof context === "number" && Number.isInteger(context) && context > 0
    ? { id: item["id"], name, contextWindow: context }
    : { id: item["id"], name };
}

function parseModels(body: unknown, wire: ProviderWire): Result<DiscoveredModel[], Failure> {
  if (!isRecord(body) || !Array.isArray(body["data"])) return err(failure("invalid-response"));
  const endpoint = WIRE_ENDPOINT[wire];
  const models: DiscoveredModel[] = [];
  for (const item of body["data"]) {
    const model = toModel(item, endpoint);
    if (model) models.push(model);
  }
  return ok(models);
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

export function httpProviderModelCatalog(
  opts: { fetch?: typeof fetch; timeoutMs?: number } = {},
): ProviderModelCatalog {
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    async list(provider, key) {
      let response: Response;
      try {
        response = await doFetch(`${provider.baseUrl}/models`, {
          method: "GET",
          headers: requestHeaders(provider, key),
          redirect: "manual",
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        return err(failure(isTimeout(error) ? "timeout" : "network"));
      }
      if (response.status < 200 || response.status >= 300) {
        void response.body?.cancel();
        return err(failure("http-status", response.status));
      }
      let body: unknown;
      try {
        body = await response.json();
      } catch (error) {
        return err(failure(isTimeout(error) ? "timeout" : "invalid-response"));
      }
      return parseModels(body, provider.wire);
    },
  };
}
