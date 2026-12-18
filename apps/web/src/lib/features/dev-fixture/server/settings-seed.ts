import { idOf, type ProjectId, type Result } from "@livespec/contracts";
import type { ConfigSettings } from "@livespec/config";
import type { McpLibrary, ServerDefinition } from "@livespec/mcp-library";
import type { ModelPools } from "@livespec/model-pools/server";
import type { PacksService } from "@livespec/packs";
import type { ProjectService } from "@livespec/projects";
import type { SkillLibrary } from "@livespec/skills/server";
import type { FixtureHolders } from "./fixture-holders.ts";
import { rowServerName, rowToolName } from "./fixture-mcp.ts";
import { fixturePackSource } from "./fixture-pack.ts";
import type { FixturePaths } from "./fixture-paths.ts";
import { changeFixtureA, writePairFolders, writeRowsFolder } from "./fixture-skill-folders.ts";
import type { FixtureSpecInit } from "./fixture-spec-init.ts";
import { ensureFixtureModel } from "./fixture-model.ts";

export type SettingsVariant =
  | "skills-imported"
  | "skill-changed"
  | "spec-init-available"
  | "dsn-stored";

export type SettingsSeedOptions = { rows?: 1 | 20; variant?: SettingsVariant };

/** What the journeys need to know about the seeded data. */
export type SeededSettings = {
  projectId: string;
  heldProjectId: string;
  skillFolders: { pair: string; empty: string; outside: string };
  servers: string[];
};

export const FIXTURE_DSN = "https://fixture-key@fixture.invalid/1";
export const SEEDED_REPOS = { plain: "settings-a", held: "settings-held" } as const;
const OWNER = "acme";
const AGENT = idOf("agent", "pi");

/** What the seed created that did not exist before, so the reset removes only that. */
export type SeedLedger = { agent: boolean };

/** The services the seed writes through. */
export interface SettingsSeedPorts {
  projects: Pick<ProjectService, "add" | "list">;
  packs: Pick<PacksService, "install">;
  skills: Pick<SkillLibrary, "importSource">;
  mcp: Pick<McpLibrary, "addServer" | "reportRuntimeTools">;
  pools: Pick<ModelPools, "addAgent"> & Parameters<typeof ensureFixtureModel>[0];
  holders: Pick<FixtureHolders, "set">;
  specInit: Pick<FixtureSpecInit, "setAvailable">;
  config: Pick<ConfigSettings, "writeSettings">;
  paths: FixturePaths;
  ledger: SeedLedger;
}

const message = (error: { message: string }): string => error.message;

function expectOk<T, E extends { code: string; message: string }>(
  what: string,
  result: Result<T, E>,
  tolerated: string,
): void {
  if (!result.ok && result.error.code !== tolerated) {
    throw new Error(`${what}: ${message(result.error)}`);
  }
}

async function seedProject(ports: SettingsSeedPorts, name: string): Promise<ProjectId> {
  const added = await ports.projects.add({
    repo: { forge: "github", host: "github.com", owner: OWNER, name },
    integrationBranch: "main",
    connection: "conn-1",
    orchestratorModel: await ensureFixtureModel(ports.pools),
  });
  if (added.ok) return added.value.id;
  const existing = (await ports.projects.list()).find(
    (p) => p.repo.owner === OWNER && p.repo.name === name,
  );
  if (existing === undefined) throw new Error(`seeded project ${name}: ${added.error.message}`);
  return existing.id;
}

async function seedMcp(ports: SettingsSeedPorts, rows: number): Promise<string[]> {
  const stdio = (name: string, variables: string[]): ServerDefinition => ({
    name,
    transport: { kind: "stdio", command: `/usr/local/bin/${name}-mcp`, args: [] },
    variables,
  });
  const definitions = [
    stdio("docs", ["DOCS_TOKEN", "DOCS_URL"]),
    stdio("wiki", ["WIKI_TOKEN"]),
    ...Array.from({ length: rows }, (_, i) => stdio(rowServerName(i + 1), [])),
  ];
  for (const definition of definitions) {
    expectOk(`server ${definition.name}`, await ports.mcp.addServer(definition), "name-taken");
  }
  const added = await ports.pools.addAgent({
    id: AGENT,
    command: "pi-acp",
    args: [],
    skillDelivery: "flag",
    sessionLimit: 4,
  });
  expectOk("agent pi", added, "agent-exists");
  if (added.ok) ports.ledger.agent = true;
  await ports.mcp.reportRuntimeTools(AGENT, {
    servers: [{ name: "github", tools: [] }],
    tools: ["web_search", ...Array.from({ length: rows }, (_, i) => rowToolName(i + 1))],
  });
  return definitions.map((d) => d.name);
}

async function seedSkills(ports: SettingsSeedPorts, opts: SettingsSeedOptions): Promise<void> {
  const { paths } = ports;
  await writePairFolders(paths);
  const imported = opts.variant === "skills-imported" || opts.variant === "skill-changed";
  if (imported) {
    const result = await ports.skills.importSource({ kind: "folder", path: paths.pair });
    expectOk("import pair", result, "source-exists");
  }
  if (opts.variant === "skill-changed") await changeFixtureA(paths);
  if (opts.rows !== undefined) {
    await writeRowsFolder(paths, opts.rows);
    const result = await ports.skills.importSource({ kind: "folder", path: paths.rows });
    expectOk("import rows", result, "source-exists");
  }
}

/** Seeds the settings scenario (design D10); idempotent. */
export async function seedSettingsScenario(
  ports: SettingsSeedPorts,
  opts: SettingsSeedOptions = {},
): Promise<SeededSettings> {
  const pack = await ports.packs.install(fixturePackSource);
  if (!pack.ok) throw new Error(`fixture pack: ${message(pack.error)}`);
  const projectId = await seedProject(ports, SEEDED_REPOS.plain);
  const heldProjectId = await seedProject(ports, SEEDED_REPOS.held);
  ports.holders.set(heldProjectId, [{ kind: "change", id: "change-fixture", title: "Rate limit" }]);
  await seedSkills(ports, opts);
  const servers = await seedMcp(ports, opts.rows ?? 0);
  if (opts.variant === "spec-init-available") ports.specInit.setAvailable();
  if (opts.variant === "dsn-stored") {
    const written = await ports.config.writeSettings({ _dsn: FIXTURE_DSN });
    if (!written.ok) throw new Error(`dsn-stored: ${written.error.map(message).join("; ")}`);
  }
  const { pair, empty, outside } = ports.paths;
  return {
    projectId,
    heldProjectId,
    skillFolders: { pair, empty, outside },
    servers: servers.slice(0, 2),
  };
}
