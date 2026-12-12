import { storedId } from "@livespec/store";
import * as v from "valibot";
import { validateAppSettings, validateProjectSettings } from "../domain/validate-settings.ts";
import {
  FORGE_KINDS,
  type AppSettings,
  type HistoryEntry,
  type Project,
  type ProjectSettings,
} from "../domain/values.ts";
import type {
  AppSettingsVersionsTable,
  ProjectSettingsVersionsTable,
  ProjectsTable,
} from "./schema.ts";

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function describe(issues: readonly { path: string; message: string }[]): string {
  return issues.map((i) => `${i.path}: ${i.message}`).join("; ");
}

/** Parses stored project settings; throws `corrupt settings for project <id>: …` on any defect. */
export function parseProjectSettings(id: string, text: string): ProjectSettings {
  const checked = validateProjectSettings(parseJson(text));
  if (checked.ok) return checked.value;
  throw new Error(`corrupt settings for project ${id}: ${describe(checked.error.details.issues)}`);
}

/** Parses stored app settings; throws `corrupt app settings: …` on any defect. */
export function parseAppSettings(text: string): AppSettings {
  const checked = validateAppSettings(parseJson(text));
  if (checked.ok) return checked.value;
  throw new Error(`corrupt app settings: ${describe(checked.error.details.issues)}`);
}

const changedSchema = v.array(v.string());
const forgeSchema = v.picklist(FORGE_KINDS);

function parseChanged(text: string, owner: string): readonly string[] {
  const parsed = v.safeParse(changedSchema, parseJson(text));
  if (!parsed.success) {
    throw new Error(`corrupt settings history for ${owner}: changed is not a string list`);
  }
  return parsed.output;
}

export function projectToRow(project: Project): ProjectsTable {
  return {
    id: project.id,
    forge: project.repo.forge,
    host: project.repo.host,
    owner: project.repo.owner,
    name: project.repo.name,
    integration_branch: project.integrationBranch,
    clone_path: project.clonePath,
    created_at: project.createdAt.getTime(),
    settings_version: project.settings.version,
    settings: JSON.stringify(project.settings.value),
  };
}

export function rowToProject(row: ProjectsTable): Project {
  const parsedForge = v.safeParse(forgeSchema, row.forge);
  if (!parsedForge.success) {
    throw new Error(`corrupt forge for project ${row.id}: ${JSON.stringify(row.forge)}`);
  }
  const forge = parsedForge.output;
  return {
    id: storedId("project", `project ${row.id}`, row.id),
    repo: { forge, host: row.host, owner: row.owner, name: row.name },
    integrationBranch: row.integration_branch,
    clonePath: row.clone_path,
    createdAt: new Date(row.created_at),
    settings: { version: row.settings_version, value: parseProjectSettings(row.id, row.settings) },
  };
}

export function projectHistoryToRow(
  id: string,
  entry: HistoryEntry<ProjectSettings>,
): ProjectSettingsVersionsTable {
  return {
    project_id: id,
    version: entry.version,
    settings: JSON.stringify(entry.settings),
    changed: JSON.stringify(entry.changed),
    changed_at: entry.changedAt.getTime(),
  };
}

export function rowToProjectHistory(
  row: ProjectSettingsVersionsTable,
): HistoryEntry<ProjectSettings> {
  return {
    version: row.version,
    settings: parseProjectSettings(row.project_id, row.settings),
    changed: parseChanged(row.changed, `project ${row.project_id}`),
    changedAt: new Date(row.changed_at),
  };
}

export function appHistoryToRow(entry: HistoryEntry<AppSettings>): AppSettingsVersionsTable {
  return {
    version: entry.version,
    settings: JSON.stringify(entry.settings),
    changed: JSON.stringify(entry.changed),
    changed_at: entry.changedAt.getTime(),
  };
}

export function rowToAppHistory(row: AppSettingsVersionsTable): HistoryEntry<AppSettings> {
  return {
    version: row.version,
    settings: parseAppSettings(row.settings),
    changed: parseChanged(row.changed, "app settings"),
    changedAt: new Date(row.changed_at),
  };
}
