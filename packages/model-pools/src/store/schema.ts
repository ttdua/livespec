/** Row of `pool_orchestrator_models`; the reserved agent id `pi-ai` is implied. */
export interface OrchestratorModelsTable {
  model_id: string;
  notes: string;
}

/** Row of `pool_agents`. `args` and `last_check` are JSON text; `enabled` is 0 or 1. */
export interface AgentsTable {
  id: string;
  command: string;
  args: string;
  skill_delivery: string;
  session_limit: number;
  enabled: number;
  last_check: string | null;
}

/** Row of `pool_models`; `data` is JSON of the `WorkerModel` without its ref. */
export interface AgentModelsTable {
  agent_id: string;
  model_id: string;
  data: string;
}

/** Row of `pool_orchestrator_providers`; `data` is JSON of the provider without its id. */
export interface OrchestratorProvidersTable {
  id: string;
  data: string;
}

export interface PoolsTables {
  pool_orchestrator_providers: OrchestratorProvidersTable;
  pool_orchestrator_models: OrchestratorModelsTable;
  pool_agents: AgentsTable;
  pool_models: AgentModelsTable;
}
