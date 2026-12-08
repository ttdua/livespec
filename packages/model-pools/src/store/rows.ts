import { omit } from "../domain/fields.ts";
import {
  PI_AI_AGENT_ID,
  type OrchestratorModel,
  type WorkerAgent,
  type WorkerModel,
} from "../domain/values.ts";
import type { AgentModelsTable, AgentsTable, OrchestratorModelsTable } from "./schema.ts";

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
  return {
    agent_id: m.ref.agentId,
    model_id: m.ref.modelId,
    data: JSON.stringify(omit(m, ["ref"])),
  };
}
