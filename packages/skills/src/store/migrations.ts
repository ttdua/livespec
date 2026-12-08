import type { ModuleMigrations } from "@livespec/store";
import { sql } from "kysely";

export const skillsMigrations: ModuleMigrations = {
  module: "skills",
  migrations: {
    "202612110000_skills_create_tables": {
      up: async (trx) => {
        await sql`
          create table skill_sources (
            id integer primary key autoincrement,
            spec text not null,
            revision text not null,
            fetched_at text not null
          )
        `.execute(trx);
        await sql`
          create table skills (
            name text primary key,
            description text not null,
            source_id integer not null references skill_sources (id),
            latest_version integer not null,
            orphaned integer not null
          )
        `.execute(trx);
        await sql`
          create table skill_versions (
            name text not null references skills (name),
            version integer not null,
            content_hash text not null,
            revision text not null,
            fetched_at text not null,
            primary key (name, version)
          )
        `.execute(trx);
        await sql`
          create table skill_files (
            content_hash text not null,
            path text not null,
            bytes blob not null,
            primary key (content_hash, path)
          )
        `.execute(trx);
        await sql`
          create table project_skill_settings (
            project_id text not null,
            name text not null,
            enabled integer not null,
            roles text,
            phase_kinds text,
            primary key (project_id, name)
          )
        `.execute(trx);
        await sql`
          create table skill_deliveries (
            session_id text primary key,
            project_id text not null,
            agent_id text not null,
            role text not null,
            phase_kind text,
            pack_version_id text,
            method text not null,
            worktree_dir text,
            created_at text not null
          )
        `.execute(trx);
        await sql`
          create table skill_delivery_items (
            session_id text not null references skill_deliveries (session_id),
            position integer not null,
            name text not null,
            kind text not null,
            version integer,
            content_hash text not null,
            path text,
            outcome text not null,
            reason text,
            primary key (session_id, position)
          )
        `.execute(trx);
        await sql`
          create table skill_delivery_warnings (
            session_id text not null references skill_deliveries (session_id),
            seq integer not null,
            code text not null,
            skill text not null,
            path text,
            primary key (session_id, seq)
          )
        `.execute(trx);
      },
    },
  },
};
