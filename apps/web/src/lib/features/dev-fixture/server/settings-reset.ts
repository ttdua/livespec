import type { ConfigSettings, SettingField } from "@livespec/config";
import { SETTING_FIELDS } from "@livespec/config";
import type { ProjectService } from "@livespec/projects";
import type { Store } from "#lib/server/composition/tokens.ts";
import type { FixtureHolders } from "./fixture-holders.ts";
import type { FixturePaths } from "./fixture-paths.ts";
import { removeFixtureFolders, writePairFolders } from "./fixture-skill-folders.ts";
import type { FixtureSpecInit } from "./fixture-spec-init.ts";
import { SEEDED_REPOS } from "./settings-seed.ts";

const DEFAULT_PACK = "agent-skills";

/** The services and stores the reset clears. */
export interface SettingsResetPorts {
  db: Store;
  projects: Pick<ProjectService, "list" | "changeSettings">;
  holders: Pick<FixtureHolders, "clear">;
  specInit: Pick<FixtureSpecInit, "reset">;
  config: Pick<ConfigSettings, "readSettingsView" | "writeSettings">;
  paths: FixturePaths;
}

async function clearLibraries(db: Store): Promise<void> {
  await db.deleteFrom("project_skill_settings").execute();
  await db.deleteFrom("skill_versions").execute();
  await db.deleteFrom("skills").execute();
  await db.deleteFrom("skill_sources").execute();
  await db.deleteFrom("skill_files").execute();
  await db.deleteFrom("runtime_tool_denials").execute();
  await db.deleteFrom("project_mcp_servers").execute();
  await db.deleteFrom("mcp_servers").execute();
  await db.deleteFrom("runtime_tool_reports").execute();
  await db.deleteFrom("pool_agents").where("id", "=", "pi").execute();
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

/** Removes the keys the config file holds (not those set by environment or command line). */
async function clearConfigFile(config: SettingsResetPorts["config"]): Promise<void> {
  const view = await config.readSettingsView();
  const patch: Partial<Record<SettingField, null>> = {};
  for (const field of SETTING_FIELDS) {
    if (view[field].source === "file") patch[field] = null;
  }
  if (Object.keys(patch).length === 0) return;
  const written = await config.writeSettings(patch);
  if (!written.ok)
    throw new Error(`clearing config.toml: ${written.error.map((i) => i.message).join("; ")}`);
}

/**
 * Undoes `seedSettingsScenario` and what journeys added to the libraries. `fixture-pack` stays
 * installed (packs are insert-only); the fixture folders get their original content back.
 */
export async function resetSettingsScenario(ports: SettingsResetPorts): Promise<void> {
  ports.holders.clear();
  ports.specInit.reset();
  await clearLibraries(ports.db);
  await restorePacks(ports);
  await removeFixtureFolders(ports.paths);
  await writePairFolders(ports.paths);
  await clearConfigFile(ports.config);
}
