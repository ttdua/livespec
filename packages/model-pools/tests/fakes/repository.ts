import { domainError, err, ok, type AgentId, type ModelRef } from "@livespec/contracts";
import type { OrchestratorProvider } from "../../src/domain/orchestrator-providers.ts";
import type { OrchestratorModel, WorkerAgent, WorkerModel } from "../../src/domain/values.ts";
import type { PoolsRepository } from "../../src/server/ports.ts";

const copy = <T>(value: T): T => structuredClone(value);
const modelKey = (ref: ModelRef): string => JSON.stringify([ref.agentId, ref.modelId]);

/** In-memory `PoolsRepository`; every read and write is a structured clone. */
export class InMemoryPoolsRepository implements PoolsRepository {
  private readonly orchestrator = new Map<string, OrchestratorModel>();
  private readonly providers = new Map<string, OrchestratorProvider>();
  private readonly agents = new Map<string, WorkerAgent>();
  private readonly models = new Map<string, WorkerModel>();

  async listOrchestrator(): Promise<readonly OrchestratorModel[]> {
    return copy([...this.orchestrator.values()].toSorted(byModelId));
  }

  async insertOrchestrator(m: OrchestratorModel) {
    if (this.orchestrator.has(m.ref.modelId)) {
      return err(domainError("model-exists", `model ${m.ref.modelId} is already in the pool`));
    }
    this.orchestrator.set(m.ref.modelId, copy(m));
    return ok(undefined);
  }

  async removeOrchestrator(modelId: string): Promise<boolean> {
    return this.orchestrator.delete(modelId);
  }

  async listProviders(): Promise<readonly OrchestratorProvider[]> {
    return copy([...this.providers.values()].toSorted((a, b) => byText(a.id, b.id)));
  }

  async findProvider(id: string): Promise<OrchestratorProvider | undefined> {
    const provider = this.providers.get(id);
    return provider === undefined ? undefined : copy(provider);
  }

  async insertProvider(p: OrchestratorProvider) {
    if (this.providers.has(p.id)) {
      return err(domainError("provider-exists", `provider ${p.id} already exists`));
    }
    this.providers.set(p.id, copy(p));
    return ok(undefined);
  }

  /** Updates a stored provider only; an unknown id is a no-op, as in the SQLite repository. */
  async saveProvider(p: OrchestratorProvider): Promise<void> {
    if (this.providers.has(p.id)) this.providers.set(p.id, copy(p));
  }

  async removeProvider(id: string): Promise<boolean> {
    return this.providers.delete(id);
  }

  async listAgents(): Promise<readonly WorkerAgent[]> {
    return copy([...this.agents.values()].toSorted((a, b) => byText(a.id, b.id)));
  }

  async findAgent(id: AgentId): Promise<WorkerAgent | undefined> {
    const agent = this.agents.get(id);
    return agent === undefined ? undefined : copy(agent);
  }

  async insertAgent(a: WorkerAgent) {
    if (this.agents.has(a.id))
      return err(domainError("agent-exists", `agent ${a.id} already exists`));
    this.agents.set(a.id, copy(a));
    return ok(undefined);
  }

  /** Updates a stored agent only; an unknown id is a no-op, as in the SQLite repository. */
  async saveAgent(a: WorkerAgent): Promise<void> {
    if (this.agents.has(a.id)) this.agents.set(a.id, copy(a));
  }

  async listModels(agentId?: AgentId): Promise<readonly WorkerModel[]> {
    const all = [...this.models.values()].filter(
      (m) => agentId === undefined || m.ref.agentId === agentId,
    );
    return copy(
      all.toSorted(
        (a, b) => byText(a.ref.agentId, b.ref.agentId) || byText(a.ref.modelId, b.ref.modelId),
      ),
    );
  }

  async findModel(ref: ModelRef): Promise<WorkerModel | undefined> {
    const model = this.models.get(modelKey(ref));
    return model === undefined ? undefined : copy(model);
  }

  async saveModels(models: readonly WorkerModel[]): Promise<void> {
    for (const m of models) this.models.set(modelKey(m.ref), copy(m));
  }
}

const byModelId = (a: OrchestratorModel, b: OrchestratorModel): number =>
  byText(a.ref.modelId, b.ref.modelId);

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
