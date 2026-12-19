import { PI_AI_AGENT_ID, type ProviderModel } from "@livespec/model-pools";
import type { ModelPools } from "@livespec/model-pools/server";
import type { ModelRef } from "@livespec/contracts";

type Pools = Pick<
  ModelPools,
  | "registerProvider"
  | "editProvider"
  | "findProvider"
  | "addOrchestratorModel"
  | "builtinProviderChoices"
>;

/** The pool model every seeded project uses; its provider has no key, so the chat stays unavailable. */
export const FIXTURE_MODEL_ID = "fixture/m-1";
export const FIXTURE_MODEL_REF: ModelRef = { agentId: PI_AI_AGENT_ID, modelId: FIXTURE_MODEL_ID };

const PLACEHOLDER_BASE_URL = "http://127.0.0.1:1";

const declared = (id: string): ProviderModel => ({
  id,
  name: id,
  contextWindow: 128000,
  maxTokens: 16384,
  reasoning: false,
});

const keylessProvider = (id: string, models: readonly ProviderModel[]) => ({
  kind: "custom" as const,
  id,
  name: id,
  wire: "openai-completions" as const,
  baseUrl: PLACEHOLDER_BASE_URL,
  headers: {},
  auth: "api-key" as const,
  keyHeader: "authorization" as const,
  models,
});

function failed(what: string, error: { message: string }): never {
  throw new Error(`${what}: ${error.message}`);
}

/** Adds `provider/id` to the pool, tolerating a model that is already there. */
async function addPoolModel(pools: Pools, modelId: string): Promise<void> {
  const added = await pools.addOrchestratorModel(modelId);
  if (!added.ok && added.error.code !== "model-exists")
    failed(`pool model ${modelId}`, added.error);
}

/** Registers the custom keyless provider of `provider/id` declaring `id`, or extends an existing one. */
async function ensureCustomModel(pools: Pools, provider: string, id: string): Promise<void> {
  const existing = await pools.findProvider(provider);
  if (existing === undefined) {
    const registered = await pools.registerProvider(keylessProvider(provider, [declared(id)]));
    if (!registered.ok) failed(`provider ${provider}`, registered.error);
    return;
  }
  if (existing.kind !== "custom" || existing.models.some((m) => m.id === id)) return;
  const edited = await pools.editProvider({
    ...existing,
    models: [...existing.models, declared(id)],
  });
  if (!edited.ok) failed(`provider ${provider}`, edited.error);
}

/** Registers provider `fixture` with model `m-1` and adds the pool model `fixture/m-1`, if absent. */
export async function ensureFixtureModel(pools: Pools): Promise<ModelRef> {
  await ensureCustomModel(pools, "fixture", "m-1");
  await addPoolModel(pools, FIXTURE_MODEL_ID);
  return FIXTURE_MODEL_REF;
}

/**
 * Registers the provider of `provider/id` — the built-in one when the fixture registry knows the
 * model and pi-ai has that provider, else a keyless custom one declaring it — then adds the model.
 */
export async function seedPoolModel(
  pools: Pools,
  knownToRegistry: boolean,
  modelId: string,
): Promise<void> {
  const at = modelId.indexOf("/");
  if (at <= 0 || at === modelId.length - 1) {
    throw new Error("seedOrchestratorModel: model id must be provider/id");
  }
  const provider = modelId.slice(0, at);
  const id = modelId.slice(at + 1);
  const builtin = pools.builtinProviderChoices().find((p) => p.id === provider);
  if (knownToRegistry && builtin !== undefined) {
    if ((await pools.findProvider(provider)) === undefined) {
      const registered = await pools.registerProvider({ kind: "builtin", ...builtin });
      if (!registered.ok) failed(`provider ${provider}`, registered.error);
    }
  } else {
    await ensureCustomModel(pools, provider, id);
  }
  await addPoolModel(pools, modelId);
}
