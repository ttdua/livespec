import type { AuthContext, CredentialStore, Models } from "@earendil-works/pi-ai";
import { createModels } from "@earendil-works/pi-ai/models";
import {
  domainError,
  err,
  ok,
  type DomainError,
  type ModelRef,
  type Result,
} from "@livespec/contracts";
import {
  splitOrchestratorModelId,
  type OrchestratorProvider,
} from "../domain/orchestrator-providers.ts";
import { PI_AI_AGENT_ID, type ModelRegistry } from "../domain/values.ts";
import type { ModelPools } from "../server/model-pools.ts";
import { piProviderOf } from "./pi-providers.ts";

export type OrchestratorModelSourceDeps = Readonly<{
  pools: Pick<ModelPools, "listOrchestrator" | "findProvider">;
  registry: ModelRegistry;
  credentials: CredentialStore;
  authContext: AuthContext;
}>;

export type ReadyOrchestratorModel = Readonly<{ provider: string; modelId: string }>;

type ModelUnavailable = DomainError<"model-unavailable">;
type UnavailableReason = "not-in-pool" | "unknown-provider" | "no-credential";

/** Structurally the orchestrator's `OrchestratorModelSource` (model-pools does not import it). */
export type OrchestratorModelSourceShape = Readonly<{
  models(): Models;
  check(ref: ModelRef): Promise<Result<ReadyOrchestratorModel, ModelUnavailable>>;
}>;

/** Equal to the orchestrator's `modelUnavailable` (checked by a composition test). */
function modelUnavailableError(reason: UnavailableReason): ModelUnavailable {
  return domainError("model-unavailable", `orchestrator model unavailable: ${reason}`, { reason });
}

/**
 * One isolated `Models` for the orchestrator. Each `check` syncs the checked model's provider
 * from the registry into it and drops the providers it registered earlier that are gone, so a
 * request always uses the current base URL, headers and key.
 */
export function createOrchestratorModelSource(
  deps: OrchestratorModelSourceDeps,
): OrchestratorModelSourceShape {
  const { pools, registry, credentials, authContext } = deps;
  const models = createModels({ credentials, authContext });
  const registered = new Set<string>();

  const serves = (provider: OrchestratorProvider, id: string): boolean =>
    provider.kind === "builtin"
      ? registry.lookup(`${provider.id}/${id}`) !== undefined
      : provider.models.some((m) => m.id === id);

  async function sync(provider: OrchestratorProvider): Promise<boolean> {
    for (const id of registered) {
      if (id !== provider.id && (await pools.findProvider(id)) === undefined) {
        models.deleteProvider(id);
        registered.delete(id);
      }
    }
    const pi = piProviderOf(provider);
    if (pi === undefined) return false;
    models.setProvider(pi);
    registered.add(provider.id);
    return true;
  }

  return {
    models: () => models,
    async check(ref) {
      const pool = await pools.listOrchestrator();
      const split = splitOrchestratorModelId(ref.modelId);
      const pooled = pool.some((m) => m.ref.modelId === ref.modelId);
      if (ref.agentId !== PI_AI_AGENT_ID || !pooled || split === undefined) {
        return err(modelUnavailableError("not-in-pool"));
      }
      const provider = await pools.findProvider(split.provider);
      if (provider === undefined || !serves(provider, split.id) || !(await sync(provider))) {
        return err(modelUnavailableError("unknown-provider"));
      }
      const keyless = provider.kind === "custom" && provider.auth === "none";
      if (!keyless && (await models.checkAuth(provider.id)) === undefined) {
        return err(modelUnavailableError("no-credential"));
      }
      return ok({ provider: provider.id, modelId: split.id });
    },
  };
}
