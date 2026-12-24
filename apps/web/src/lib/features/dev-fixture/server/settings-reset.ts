import type { ConfigSettings, SettingField } from "@livespec/config";
import type { AppSettingsService, ProjectService } from "@livespec/projects";
import type { Store } from "#lib/server/composition/tokens.ts";
import { MAX_FIXTURE_ROWS, rowServerName } from "./fixture-mcp.ts";
import type { FixtureHolders } from "./fixture-holders.ts";
import type { FixturePaths } from "./fixture-paths.ts";
import { removeFixtureFolders, writePairFolders } from "./fixture-skill-folders.ts";
import type { FixtureSpecInit } from "./fixture-spec-init.ts";
import { SEEDED_REPOS, type SeedLedger } from "./settings-seed.ts";

const DEFAULT_PACK = "agent-skills";

/** The services and stores the reset clears. */
export interface SettingsResetPorts {
  db: Store;
  projects: Pick<ProjectService, "list" | "changeSettings">;
  holders: Pick<FixtureHolders, "clear">;
  specInit: Pick<FixtureSpecInit, "reset">;
  config: Pick<ConfigSettings, "readSettingsView" | "writeSettings">;
  appSettings: Pick<AppSettingsService, "get" | "change" | "history">;
  paths: FixturePaths;
  ledger: SeedLedger;
}

const ids = (rows: { id: number }[]): number[] => rows.map((r) => r.id);

function isFolderUnder(spec: unknown, root: string): boolean {
  if (typeof spec !== "object" || spec === null) return false;
  return "path" in spec && typeof spec.path === "string" && spec.path.startsWith(`${root}/`);
}

/** Skill sources whose folder lies under the fixture skills root, with their skills and versions. */
async function clearFixtureSkills(db: Store, skillsRoot: string): Promise<void> {
  const rows = await db.selectFrom("skill_sources").select(["id", "spec"]).execute();
  const own = rows.filter((r) => {
    const spec: unknown = JSON.parse(r.spec);
    return isFolderUnder(spec, skillsRoot);
  });
  if (own.length === 0) return;
  const sourceIds = ids(own);
  const skills = await db
    .selectFrom("skills")
    .select("name")
    .where("source_id", "in", sourceIds)
    .execute();
  const names = skills.map((s) => s.name);
  if (names.length > 0) {
    const versions = await db
      .selectFrom("skill_versions")
      .select("content_hash")
      .where("name", "in", names)
      .execute();
    await db.deleteFrom("project_skill_settings").where("name", "in", names).execute();
    await db.deleteFrom("skill_versions").where("name", "in", names).execute();
    await db.deleteFrom("skills").where("name", "in", names).execute();
    await deleteOrphanFiles(
      db,
      versions.map((v) => v.content_hash),
    );
  }
  await db.deleteFrom("skill_sources").where("id", "in", sourceIds).execute();
}

async function deleteOrphanFiles(db: Store, hashes: string[]): Promise<void> {
  if (hashes.length === 0) return;
  const kept = await db
    .selectFrom("skill_versions")
    .select("content_hash")
    .where("content_hash", "in", hashes)
    .execute();
  const keep = new Set(kept.map((k) => k.content_hash));
  const drop = hashes.filter((h) => !keep.has(h));
  if (drop.length > 0)
    await db.deleteFrom("skill_files").where("content_hash", "in", drop).execute();
}

/** The MCP servers the seed, the journeys and the checks add. */
const FIXTURE_SERVERS: readonly string[] = [
  "docs",
  "wiki",
  "notes",
  "remote",
  "kept",
  ...Array.from({ length: MAX_FIXTURE_ROWS }, (_, i) => rowServerName(i + 1)),
];

async function clearSeededProjectData(db: Store, projectIds: string[]): Promise<void> {
  if (projectIds.length === 0) return;
  await db.deleteFrom("runtime_tool_denials").where("project_id", "in", projectIds).execute();
  await db.deleteFrom("project_mcp_servers").where("project_id", "in", projectIds).execute();
}

async function clearLibraries(ports: SettingsResetPorts, projectIds: string[]): Promise<void> {
  const { db, paths, ledger } = ports;
  await clearFixtureSkills(db, paths.skillsRoot);
  await clearSeededProjectData(db, projectIds);
  await db.deleteFrom("project_mcp_servers").where("server_name", "in", FIXTURE_SERVERS).execute();
  await db.deleteFrom("mcp_servers").where("name", "in", FIXTURE_SERVERS).execute();
  if (ledger.agent) {
    await db.deleteFrom("runtime_tool_reports").where("agent_id", "=", "pi").execute();
    await db.deleteFrom("pool_agents").where("id", "=", "pi").execute();
    ledger.agent = false;
  }
}

async function seededProjectIds(ports: SettingsResetPorts): Promise<string[]> {
  const seeded = new Set<string>(Object.values(SEEDED_REPOS));
  const projects = await ports.projects.list();
  return projects
    .filter((p) => p.repo.owner === "acme" && seeded.has(p.repo.name))
    .map((p) => p.id);
}

/** Puts the seeded projects back on the bundled pack; holders are cleared first so the guard passes. */
async function restorePacks(ports: SettingsResetPorts): Promise<void> {
  const seeded = new Set<string>(Object.values(SEEDED_REPOS));
  for (const project of await ports.projects.list()) {
    if (project.repo.owner !== "acme" || !seeded.has(project.repo.name)) continue;
    if (project.settings.value.workflowPack === DEFAULT_PACK) continue;
    const result = await ports.projects.changeSettings(project.id, project.settings.version, {
      workflowPack: DEFAULT_PACK,
    });
    if (!result.ok) throw new Error(`restoring the pack of ${project.id}: ${result.error.message}`);
  }
}

const PAGE_FIELDS: readonly SettingField[] = [
  "_dsn",
  "environment",
  "tracesSampleRate",
  "logs",
  "level",
];

/** Unsets the config-page fields the journeys write; keys outside the page are left alone. */
async function clearPageConfig(config: SettingsResetPorts["config"]): Promise<void> {
  const view = await config.readSettingsView();
  const patch: Partial<Record<SettingField, null>> = {};
  for (const field of PAGE_FIELDS) {
    if (view[field].editable && view[field].source === "file") patch[field] = null;
  }
  if (Object.keys(patch).length === 0) return;
  const written = await config.writeSettings(patch);
  if (!written.ok)
    throw new Error(`clearing config.toml: ${written.error.map((i) => i.message).join("; ")}`);
}

/** Puts the app settings back to the first stored version (the defaults), as a user change. */
async function restoreAppSettings(service: SettingsResetPorts["appSettings"]): Promise<void> {
  const initial = (await service.history()).find((h) => h.version === 1);
  const current = await service.get();
  if (initial === undefined) return;
  const { projectsRoot, limits } = initial.settings;
  const same =
    current.value.projectsRoot === projectsRoot &&
    current.value.limits.totalSessions === limits.totalSessions &&
    current.value.limits.shapingSessions === limits.shapingSessions;
  if (same) return;
  const result = await service.change(current.version, { projectsRoot, limits });
  if (!result.ok) throw new Error(`restoring app settings: ${result.error.message}`);
}

/**
 * Undoes `seedSettingsScenario` and what journeys added to the libraries. `fixture-pack` stays
 * installed (packs are insert-only); the fixture folders get their original content back.
 */
export async function resetSettingsScenario(ports: SettingsResetPorts): Promise<void> {
  ports.holders.clear();
  ports.specInit.reset();
  await clearLibraries(ports, await seededProjectIds(ports));
  await restorePacks(ports);
  await removeFixtureFolders(ports.paths);
  await writePairFolders(ports.paths);
  await clearPageConfig(ports.config);
  await restoreAppSettings(ports.appSettings);
}
