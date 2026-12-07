import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const projectsMigrations: ModuleMigrations = {
  module: "projects",
  migrations: {
    "202612080000_projects_create_tables": {
      up: async (trx) => {
        await sql`
          create table projects (
            id text primary key,
            forge text not null,
            host text not null,
            owner text not null,
            name text not null,
            integration_branch text not null,
            clone_path text not null,
            created_at integer not null,
            settings_version integer not null,
            settings text not null
          )
        `.execute(trx);
        await sql`
          create unique index projects_repo_unique on projects (host, owner, name)
        `.execute(trx);
        await sql`
          create table project_settings_versions (
            project_id text not null references projects (id),
            version integer not null,
            settings text not null,
            changed text not null,
            changed_at integer not null,
            primary key (project_id, version)
          )
        `.execute(trx);
        await sql`
          create table app_settings (
            id integer primary key check (id = 1),
            version integer not null,
            settings text not null
          )
        `.execute(trx);
        await sql`
          create table app_settings_versions (
            version integer primary key,
            settings text not null,
            changed text not null,
            changed_at integer not null
          )
        `.execute(trx);
      },
    },
  },
};
