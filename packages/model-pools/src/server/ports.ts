import type { AgentId, DomainError, ModelRef, Result } from "@livespec/contracts";
import type { DiscoveredModel, OrchestratorProvider } from "../domain/orchestrator-providers.ts";
import type { OrchestratorModel, WorkerAgent, WorkerModel } from "../domain/values.ts";
export interface PoolsRepository {
  listOrchestrator(): Promise<readonly OrchestratorModel[]>;
  insertOrchestrator(m: OrchestratorModel): Promise<Result<void, DomainError<"model-exists">>>;
  removeOrchestrator(modelId: string): Promise<boolean>;
  listProviders(): Promise<readonly OrchestratorProvider[]>;
  findProvider(id: string): Promise<OrchestratorProvider | undefined>;
  insertProvider(p: OrchestratorProvider): Promise<Result<void, DomainError<"provider-exists">>>;
  /** Updates a stored provider only; an unknown id is a no-op. */
  saveProvider(p: OrchestratorProvider): Promise<void>;
  removeProvider(id: string): Promise<boolean>;
  listAgents(): Promise<readonly WorkerAgent[]>;
  findAgent(id: AgentId): Promise<WorkerAgent | undefined>;
  insertAgent(a: WorkerAgent): Promise<Result<void, DomainError<"agent-exists">>>;
  saveAgent(a: WorkerAgent): Promise<void>;
  listModels(agentId?: AgentId): Promise<readonly WorkerModel[]>;
  findModel(ref: ModelRef): Promise<WorkerModel | undefined>;
  /** Upserts by ref. */
  saveModels(models: readonly WorkerModel[]): Promise<void>;
}

/** Reads which projects use an orchestrator model; wired lazily by the composition root. */
export interface OrchestratorModelUsage {
  projectsUsing(modelId: string): Promise<readonly { id: string; name: string }[]>;
}

/** pi-ai's built-in providers and their models; serving a model stays `ModelRegistry.lookup`. */
export interface BuiltinCatalog {
  providers(): readonly { id: string; name: string }[];
  models(providerId: string): readonly DiscoveredModel[];
}
