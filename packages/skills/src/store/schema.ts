import type { OutboxTables } from "@livespec/store";
import type { Generated } from "kysely";

/** Row of `skill_sources`; `spec` is JSON of a `SourceSpec`, `fetched_at` an ISO date. */
export interface SkillSourcesTable {
  id: Generated<number>;
  spec: string;
  revision: string;
  fetched_at: string;
}

/** Row of `skills`; `orphaned` is 0 or 1. Only shared skills are stored. */
export interface SkillsTable {
  name: string;
  description: string;
  source_id: number;
  latest_version: number;
  orphaned: number;
}

export interface SkillVersionsTable {
  name: string;
  version: number;
  content_hash: string;
  revision: string;
  fetched_at: string;
}

export interface SkillFilesTable {
  content_hash: string;
  path: string;
  bytes: Uint8Array;
}

/** `roles` and `phase_kinds` are JSON arrays or null; `enabled` is 0 or 1. */
export interface ProjectSkillSettingsTable {
  project_id: string;
  name: string;
  enabled: number;
  roles: string | null;
  phase_kinds: string | null;
}

export interface SkillDeliveriesTable {
  session_id: string;
  project_id: string;
  agent_id: string;
  role: string;
  phase_kind: string | null;
  pack_version_id: string | null;
  method: string;
  worktree_dir: string | null;
  created_at: string;
}

export interface SkillDeliveryItemsTable {
  session_id: string;
  position: number;
  name: string;
  kind: string;
  version: number | null;
  content_hash: string;
  path: string | null;
  outcome: string;
  reason: string | null;
}

export interface SkillDeliveryWarningsTable {
  session_id: string;
  seq: number;
  code: string;
  skill: string;
  path: string | null;
}

/** Handle the repository runs on: a plain connection or a unit's transaction. */
export type SkillsDb = OutboxTables & SkillsTables;

export interface SkillsTables {
  skill_sources: SkillSourcesTable;
  skills: SkillsTable;
  skill_versions: SkillVersionsTable;
  skill_files: SkillFilesTable;
  project_skill_settings: ProjectSkillSettingsTable;
  skill_deliveries: SkillDeliveriesTable;
  skill_delivery_items: SkillDeliveryItemsTable;
  skill_delivery_warnings: SkillDeliveryWarningsTable;
}
