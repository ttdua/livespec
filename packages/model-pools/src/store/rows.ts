import {
  PI_AI_AGENT_ID,
  type OrchestratorModel,
  type WorkerAgent,
  type WorkerModel,
} from "../domain/values.ts";
import type { OrchestratorProvider } from "../domain/orchestrator-providers.ts";
import type {
  AgentModelsTable,
  AgentsTable,
  OrchestratorModelsTable,
  OrchestratorProvidersTable,
} from "./schema.ts";

/** Row codecs: the mapping from domain values to table rows. Reads go through `parse-stored.ts`. */
export function orchestratorToRow(m: OrchestratorModel): OrchestratorModelsTable {
  return { model_id: m.ref.modelId, notes: m.notes };
}

export function rowToOrchestrator(row: OrchestratorModelsTable): OrchestratorModel {
  return { ref: { agentId: PI_AI_AGENT_ID, modelId: row.model_id }, notes: row.notes };
}

export function agentToRow(a: WorkerAgent): AgentsTable {
  return {
    id: a.id,
    command: a.command,
    args: JSON.stringify(a.args),
    skill_delivery: a.skillDelivery,
    session_limit: a.sessionLimit,
    enabled: a.enabled ? 1 : 0,
    last_check: a.lastCheck === undefined ? null : JSON.stringify(a.lastCheck),
  };
}

export function modelToRow(m: WorkerModel): AgentModelsTable {
  const { ref, ...data } = m;
  return {
    agent_id: ref.agentId,
    model_id: ref.modelId,
    data: JSON.stringify(data),
  };
}

export function providerToRow(p: OrchestratorProvider): OrchestratorProvidersTable {
  const { id, ...data } = p;
  return { id, data: JSON.stringify(data) };
}
