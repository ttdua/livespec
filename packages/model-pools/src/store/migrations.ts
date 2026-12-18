import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const poolsMigrations: ModuleMigrations = {
  module: "pools",
  migrations: {
    "202612190000_pools_orchestrator_providers": {
      up: async (trx) => {
        await sql`
          create table pool_orchestrator_providers (
            id text primary key,
            data text not null
          )
        `.execute(trx);
      },
    },
    "202612100000_pools_create_tables": {
      up: async (trx) => {
        await sql`
          create table pool_orchestrator_models (
            model_id text primary key,
            notes text not null
          )
        `.execute(trx);
        await sql`
          create table pool_agents (
            id text primary key,
            command text not null,
            args text not null,
            skill_delivery text not null,
            session_limit integer not null,
            enabled integer not null,
            last_check text
          )
        `.execute(trx);
        await sql`
          create table pool_models (
            agent_id text not null references pool_agents (id),
            model_id text not null,
            data text not null,
            primary key (agent_id, model_id)
          )
        `.execute(trx);
      },
    },
  },
};
