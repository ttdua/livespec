import {
  domainError,
  err,
  ok,
  type DomainError,
  type ModelRef,
  type Result,
} from "@livespec/contracts";
import { invalidProvider } from "./issues.ts";
import { PI_AI_AGENT_ID, type OrchestratorModel } from "./values.ts";

export const PROVIDER_WIRES = [
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
] as const;
export type ProviderWire = (typeof PROVIDER_WIRES)[number];

export const PROVIDER_AUTH_MODES = ["api-key", "none"] as const;
export type ProviderAuthMode = (typeof PROVIDER_AUTH_MODES)[number];

export const KEY_HEADERS = ["authorization", "x-api-key"] as const;
export type KeyHeader = (typeof KEY_HEADERS)[number];

export type ProviderModel = Readonly<{
  id: string;
  name: string;
  contextWindow: number;
  maxTokens: number;
  reasoning: boolean;
}>;

export type OrchestratorProvider =
  | Readonly<{ kind: "builtin"; id: string; name: string }>
  | Readonly<{
      kind: "custom";
      id: string;
      name: string;
      wire: ProviderWire;
      baseUrl: string;
      headers: Readonly<Record<string, string>>;
      auth: ProviderAuthMode;
      keyHeader: KeyHeader;
      models: readonly ProviderModel[];
    }>;

export type KeyState = "set" | "not-set" | "not-needed";

export type ProviderView = OrchestratorProvider &
  Readonly<{ keyState: KeyState; poolModels: readonly OrchestratorModel[] }>;

export type DiscoveredModel = Readonly<{ id: string; name: string; contextWindow?: number }>;

export type DiscoveryFailureReason = "http-status" | "network" | "timeout" | "invalid-response";

/** Splits `provider/id` at the first `/` only; `undefined` without a usable split. */
export function splitOrchestratorModelId(
  modelId: string,
): { provider: string; id: string } | undefined {
  const at = modelId.indexOf("/");
  if (at <= 0 || at === modelId.length - 1) return undefined;
  return { provider: modelId.slice(0, at), id: modelId.slice(at + 1) };
}

type AddError = DomainError<"unknown-provider" | "unknown-model" | "model-exists">;

export function decideAddOrchestratorModel(
  modelId: string,
  providers: readonly OrchestratorProvider[],
  pool: readonly OrchestratorModel[],
  builtinServes: (providerSlashId: string) => boolean,
): Result<void, AddError> {
  const split = splitOrchestratorModelId(modelId);
  const provider = split === undefined ? undefined : providers.find((p) => p.id === split.provider);
  if (split === undefined || provider === undefined) {
    return err(domainError("unknown-provider", `provider of ${modelId} is not registered`));
  }
  const serves =
    provider.kind === "builtin"
      ? builtinServes(modelId)
      : provider.models.some((m) => m.id === split.id);
  if (!serves) {
    return err(domainError("unknown-model", `provider ${provider.id} does not serve ${split.id}`));
  }
  if (pool.some((m) => m.ref.modelId === modelId)) {
    return err(domainError("model-exists", `model ${modelId} is already in the pool`));
  }
  return ok(undefined);
}

type ProviderInUse = DomainError<"provider-in-use">;

function inUse(providerId: string, models: readonly string[]): ProviderInUse {
  return domainError(
    "provider-in-use",
    `provider ${providerId} is used by pool models: ${models.join(", ")}`,
    { models: [...models] },
  );
}

const poolModelsOf = (providerId: string, pool: readonly OrchestratorModel[]): string[] =>
  pool
    .map((m) => m.ref.modelId)
    .filter((id) => splitOrchestratorModelId(id)?.provider === providerId);

export function decideRemoveProvider(
  providerId: string,
  pool: readonly OrchestratorModel[],
): Result<void, ProviderInUse> {
  const used = poolModelsOf(providerId, pool);
  return used.length === 0 ? ok(undefined) : err(inUse(providerId, used));
}

/** Custom providers only: pool models the edited provider no longer declares. */
export function decideEditProvider(
  next: OrchestratorProvider,
  pool: readonly OrchestratorModel[],
): Result<void, ProviderInUse> {
  if (next.kind !== "custom") return ok(undefined);
  const declared = new Set(next.models.map((m) => `${next.id}/${m.id}`));
  const dropped = poolModelsOf(next.id, pool).filter((id) => !declared.has(id));
  return dropped.length === 0 ? ok(undefined) : err(inUse(next.id, dropped));
}

type InvalidProvider = DomainError<"invalid-provider">;

/** A built-in provider or a custom one in `api-key` mode keeps a stored key. */
export const providerNeedsKey = (p: OrchestratorProvider): boolean =>
  p.kind === "builtin" || p.auth === "api-key";

/** Refuses a key for a provider that takes none, and an empty key. */
export function decideSetProviderKey(
  provider: OrchestratorProvider,
  key: string,
): Result<void, InvalidProvider> {
  const message = !providerNeedsKey(provider)
    ? "this provider takes no key"
    : key.length === 0
      ? "must not be empty"
      : undefined;
  return message === undefined ? ok(undefined) : err(invalidProvider([{ path: "key", message }]));
}

/** A provider keeps the kind it was registered with. */
export function decideKindUnchanged(
  current: OrchestratorProvider,
  next: OrchestratorProvider,
): Result<void, InvalidProvider> {
  return current.kind === next.kind
    ? ok(undefined)
    : err(invalidProvider([{ path: "kind", message: "cannot change after registration" }]));
}

/** An orchestrator pool model: a `pi-ai` model whose id is listed in the pool. */
export const isPoolModelRef = (ref: ModelRef, pool: readonly OrchestratorModel[]): boolean =>
  ref.agentId === PI_AI_AGENT_ID && pool.some((m) => m.ref.modelId === ref.modelId);
