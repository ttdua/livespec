import { domainError, err, ok, type AgentId, type ModelRef } from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { OrchestratorModel, WorkerAgent, WorkerModel } from "../domain/values.ts";
import type { PoolsRepository } from "../server/ports.ts";
import type { OrchestratorProvider } from "../domain/orchestrator-providers.ts";
import {
  agentToRow,
  modelToRow,
  orchestratorToRow,
  providerToRow,
  rowToOrchestrator,
} from "./rows.ts";
import { parseStoredAgent, parseStoredModel, parseStoredProvider } from "./parse-stored.ts";

import type { PoolsTables } from "./schema.ts";

const PRIMARY_KEY_CODES = ["SQLITE_CONSTRAINT_PRIMARYKEY", "SQLITE_CONSTRAINT_UNIQUE"];

/** True when the error is a primary-key or unique violation, the duplicate-row case. */
function isDuplicateKey(error: unknown): boolean {
  return (
    error instanceof Error && "code" in error && PRIMARY_KEY_CODES.includes(String(error.code))
  );
}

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
      try {
        await db.insertInto("pool_orchestrator_models").values(orchestratorToRow(m)).execute();
      } catch (error) {
        if (isDuplicateKey(error)) {
          return err(domainError("model-exists", `model ${m.ref.modelId} is already in the pool`));
        }
        throw error;
      }
      return ok(undefined);
    },

    async removeOrchestrator(modelId) {
      const deleted = await db
        .deleteFrom("pool_orchestrator_models")
        .where("model_id", "=", modelId)
        .executeTakeFirst();
      return deleted.numDeletedRows > 0n;
    },

    async listProviders() {
      const rows = await db
        .selectFrom("pool_orchestrator_providers")
        .selectAll()
        .orderBy("id")
        .execute();
      return rows.map(parseStoredProvider);
    },

    async findProvider(id: string) {
      const row = await db
        .selectFrom("pool_orchestrator_providers")
        .selectAll()
        .where("id", "=", id)
        .executeTakeFirst();
      return row === undefined ? undefined : parseStoredProvider(row);
    },

    async insertProvider(p: OrchestratorProvider) {
      try {
        await db.insertInto("pool_orchestrator_providers").values(providerToRow(p)).execute();
      } catch (error) {
        if (isDuplicateKey(error)) {
          return err(domainError("provider-exists", `provider ${p.id} already exists`));
        }
        throw error;
      }
      return ok(undefined);
    },

    async saveProvider(p: OrchestratorProvider) {
      const { id, data } = providerToRow(p);
      await db
        .updateTable("pool_orchestrator_providers")
        .set({ data })
        .where("id", "=", id)
        .execute();
    },

    async removeProvider(id: string) {
      const deleted = await db
        .deleteFrom("pool_orchestrator_providers")
        .where("id", "=", id)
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
      try {
        await db.insertInto("pool_agents").values(agentToRow(a)).execute();
      } catch (error) {
        if (isDuplicateKey(error)) {
          return err(domainError("agent-exists", `agent ${a.id} already exists`));
        }
        throw error;
      }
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
      // Kysely nests transactions poorly, so join the caller's transaction when there is one.
      const write = async (trx: Kysely<PoolsTables>) => {
        for (const m of models) {
          const row = modelToRow(m);
          await trx
            .insertInto("pool_models")
            .values(row)
            .onConflict((oc) =>
              oc.columns(["agent_id", "model_id"]).doUpdateSet({ data: row.data }),
            )
            .execute();
        }
      };
      if (db.isTransaction) await write(db);
      else await db.transaction().execute(write);
    },
  };
}
