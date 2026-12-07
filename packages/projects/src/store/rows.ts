import type { ProjectId } from "@livespec/contracts";
import { isObject } from "../domain/fields.ts";
import {
  validateAppSettingsPatch,
  validateProjectSettingsPatch,
} from "../domain/validate-settings.ts";
import type {
  AppSettings,
  ForgeKind,
  HistoryEntry,
  Project,
  ProjectSettings,
} from "../domain/values.ts";
import type {
  AppSettingsVersionsTable,
  ProjectSettingsVersionsTable,
  ProjectsTable,
} from "./schema.ts";

const PROJECT_KEYS = [
  "connection",
  "orchestratorModel",
  "mode",
  "frontier",
  "planGate",
  "dependencyBlock",
  "specConcurrency",
  "workflowPack",
] as const;

// Placeholder only used to bound `shapingSessions`; completeness is checked separately.
const LIMITS_CONTEXT: AppSettings = {
  projectsRoot: "/",
  limits: { totalSessions: 2 ** 31, shapingSessions: 1 },
};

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
  const raw = parseJson(text);
  const checked = validateProjectSettingsPatch(
    isObject(raw) ? Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v])) : raw,
  );
  const fail = (why: string): never => {
    throw new Error(`corrupt settings for project ${id}: ${why}`);
  };
  if (!checked.ok) return fail(describe(checked.error.details.issues));
  const missing = PROJECT_KEYS.filter((k) => !(k in checked.value));
  if (missing.length > 0) return fail(`missing ${missing.join(", ")}`);
  return checked.value as ProjectSettings;
}

/** Parses stored app settings; throws `corrupt app settings: …` on any defect. */
export function parseAppSettings(text: string): AppSettings {
  const raw = parseJson(text);
  const checked = validateAppSettingsPatch(raw, LIMITS_CONTEXT);
  const fail = (why: string): never => {
    throw new Error(`corrupt app settings: ${why}`);
  };
  if (!checked.ok) return fail(describe(checked.error.details.issues));
  const { projectsRoot, limits } = checked.value;
  if (
    projectsRoot === undefined ||
    limits?.totalSessions === undefined ||
    limits.shapingSessions === undefined
  ) {
    return fail("missing keys");
  }
  return {
    projectsRoot,
    limits: { totalSessions: limits.totalSessions, shapingSessions: limits.shapingSessions },
  };
}

function parseChanged(text: string): readonly string[] {
  const raw = parseJson(text);
  if (!Array.isArray(raw) || !raw.every((x) => typeof x === "string")) {
    throw new Error(`corrupt settings history: changed is not a string list`);
  }
  return raw;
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
  return {
    id: row.id as ProjectId,
    repo: { forge: row.forge as ForgeKind, host: row.host, owner: row.owner, name: row.name },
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
    changed: parseChanged(row.changed),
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
    changed: parseChanged(row.changed),
    changedAt: new Date(row.changed_at),
  };
}
