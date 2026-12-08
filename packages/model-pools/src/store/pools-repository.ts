import { domainError, err, ok, type AgentId, type ModelRef } from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { OrchestratorModel, WorkerAgent, WorkerModel } from "../domain/values.ts";
import type { PoolsRepository } from "../server/ports.ts";
import {
  agentToRow,
  modelToRow,
  orchestratorToRow,
  parseStoredAgent,
  parseStoredModel,
  rowToOrchestrator,
} from "./rows.ts";
import type { PoolsTables } from "./schema.ts";

export function sqlitePoolsRepository(db: Kysely<PoolsTables>): PoolsRepository {
  return {
    async listOrchestrator() {
      const rows = await db
        .selectFrom("pool_orchestrator_models")
        .selectAll()
        .orderBy("model_id")
        .execute();
      return rows.map(rowToOrchestrator);
    },

    async insertOrchestrator(m: OrchestratorModel) {
      const exists = await db
        .selectFrom("pool_orchestrator_models")
        .select("model_id")
        .where("model_id", "=", m.ref.modelId)
        .executeTakeFirst();
      if (exists !== undefined) {
        return err(domainError("model-exists", `model ${m.ref.modelId} is already in the pool`));
      }
      await db.insertInto("pool_orchestrator_models").values(orchestratorToRow(m)).execute();
      return ok(undefined);
    },

    async removeOrchestrator(modelId) {
      const deleted = await db
        .deleteFrom("pool_orchestrator_models")
        .where("model_id", "=", modelId)
        .executeTakeFirst();
      return deleted.numDeletedRows > 0n;
    },

    async listAgents() {
      const rows = await db.selectFrom("pool_agents").selectAll().orderBy("id").execute();
      return rows.map(parseStoredAgent);
    },

    async findAgent(id: AgentId) {
      const row = await db
        .selectFrom("pool_agents")
        .selectAll()
        .where("id", "=", id)
        .executeTakeFirst();
      return row === undefined ? undefined : parseStoredAgent(row);
    },

    async insertAgent(a: WorkerAgent) {
      const exists = await db
        .selectFrom("pool_agents")
        .select("id")
        .where("id", "=", a.id)
        .executeTakeFirst();
      if (exists !== undefined) {
        return err(domainError("agent-exists", `agent ${a.id} already exists`));
      }
      await db.insertInto("pool_agents").values(agentToRow(a)).execute();
      return ok(undefined);
    },

    async saveAgent(a: WorkerAgent) {
      const { id, ...fields } = agentToRow(a);
      await db.updateTable("pool_agents").set(fields).where("id", "=", id).execute();
    },

    async listModels(agentId?: AgentId) {
      let query = db.selectFrom("pool_models").selectAll();
      if (agentId !== undefined) query = query.where("agent_id", "=", agentId);
      const rows = await query.orderBy("agent_id").orderBy("model_id").execute();
      return rows.map(parseStoredModel);
    },

    async findModel(ref: ModelRef) {
      const row = await db
        .selectFrom("pool_models")
        .selectAll()
        .where("agent_id", "=", ref.agentId)
        .where("model_id", "=", ref.modelId)
        .executeTakeFirst();
      return row === undefined ? undefined : parseStoredModel(row);
    },

    async saveModels(models: readonly WorkerModel[]) {
      for (const m of models) {
        const row = modelToRow(m);
        await db
          .insertInto("pool_models")
          .values(row)
          .onConflict((oc) => oc.columns(["agent_id", "model_id"]).doUpdateSet({ data: row.data }))
          .execute();
      }
    },
  };
}
