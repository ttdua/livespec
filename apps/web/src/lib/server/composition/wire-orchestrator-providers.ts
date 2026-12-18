import { ok, domainError, err } from "@livespec/contracts";
import { singleton, type Registry, type Resolver } from "@livespec/di";
import { inMemoryCredentialStore } from "@livespec/model-pools/fakes";
import {
  createOrchestratorModelSource,
  fileCredentialStore,
  type CredentialStore,
  piModelRegistry,
  type OrchestratorModelUsage,
} from "@livespec/model-pools/server";
import { isolatedAuthContext } from "@livespec/orchestrator/server";
import type { OrchestratorModelGuard } from "@livespec/projects";
import {
  ModelPoolsToken,
  OrchestratorCredentialsToken,
  OrchestratorModelSourceToken,
  ProjectsToken,
} from "./tokens.ts";
import type { AppAdapters } from "./wire.ts";

type ProviderAdapters = Pick<
  AppAdapters,
  | "orchestratorCredentials"
  | "orchestratorCredentialsPath"
  | "modelRegistry"
  | "orchestratorModelGuard"
>;

/** The key store: the override, else the key file, else an in-memory store (tests). */
function credentialsOf(a: ProviderAdapters): CredentialStore {
  if (a.orchestratorCredentials !== undefined) return a.orchestratorCredentials;
  return a.orchestratorCredentialsPath === undefined
    ? inMemoryCredentialStore()
    : fileCredentialStore(a.orchestratorCredentialsPath);
}

/**
 * Projects that use an orchestrator model, named `owner/name`; projects resolve at call time, so
 * no cycle forms with the project service that holds the guard.
 */
export function modelUsageOf(r: Resolver): OrchestratorModelUsage {
  return {
    projectsUsing: async (modelId) =>
      (await r.resolve(ProjectsToken).list())
        .filter((p) => p.settings.value.orchestratorModel.modelId === modelId)
        .map((p) => ({ id: p.id, name: `${p.repo.owner}/${p.repo.name}` })),
  };
}

/** Accepts a `pi-ai` model that is listed in the orchestrator pool; resolves the pool lazily. */
export function poolGuardOf(r: Resolver): OrchestratorModelGuard {
  return {
    check: async (ref) => {
      const pool = await r.resolve(ModelPoolsToken).listOrchestrator();
      return ref.agentId === "pi-ai" && pool.some((m) => m.ref.modelId === ref.modelId)
        ? ok(undefined)
        : err(
            domainError(
              "model-not-in-pool",
              `model ${ref.modelId} is not in the orchestrator pool`,
              { agentId: ref.agentId, modelId: ref.modelId },
            ),
          );
    },
  };
}

/** The model guard of the project service: the override, else the pool guard. */
export const modelGuardOf = (r: Resolver, a: ProviderAdapters): OrchestratorModelGuard =>
  a.orchestratorModelGuard ?? poolGuardOf(r);

/** Binds the key store and the orchestrator's model source over the pool and the key store. */
export function bindOrchestratorProviders(registry: Registry, a: ProviderAdapters): Registry {
  return registry
    .bind(
      OrchestratorCredentialsToken,
      singleton(() => credentialsOf(a)),
    )
    .bind(
      OrchestratorModelSourceToken,
      singleton((r) =>
        createOrchestratorModelSource({
          pools: r.resolve(ModelPoolsToken),
          registry: a.modelRegistry ?? piModelRegistry(),
          credentials: r.resolve(OrchestratorCredentialsToken),
          authContext: isolatedAuthContext,
        }),
      ),
    );
}
