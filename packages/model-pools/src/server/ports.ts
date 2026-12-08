import type { AgentId, DomainError, ModelRef, Result } from "@livespec/contracts";
import type { OrchestratorModel, WorkerAgent, WorkerModel } from "../domain/values.ts";

export interface PoolsRepository {
  listOrchestrator(): Promise<readonly OrchestratorModel[]>;
  insertOrchestrator(m: OrchestratorModel): Promise<Result<void, DomainError<"model-exists">>>;
  removeOrchestrator(modelId: string): Promise<boolean>;
  listAgents(): Promise<readonly WorkerAgent[]>;
  findAgent(id: AgentId): Promise<WorkerAgent | undefined>;
  insertAgent(a: WorkerAgent): Promise<Result<void, DomainError<"agent-exists">>>;
  saveAgent(a: WorkerAgent): Promise<void>;
  listModels(agentId?: AgentId): Promise<readonly WorkerModel[]>;
  findModel(ref: ModelRef): Promise<WorkerModel | undefined>;
  /** Upserts by ref. */
  saveModels(models: readonly WorkerModel[]): Promise<void>;
}
