import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { idOf } from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { createTestConfigSettings } from "@livespec/config/testing";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { installBundledPacks } from "@livespec/packs";
import { ScriptedAgentProbe, StaticModelRegistry } from "@livespec/model-pools/fakes";
import { createTestStore } from "@livespec/store/testing";
import { fixturePackSource } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-pack.ts";
import { createFixtureHolders } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-holders.ts";
import { createFixtureMcp } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-mcp.ts";
import { fixturePaths } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-paths.ts";
import { createFixtureSpecInit } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-spec-init.ts";
import { resetSettingsScenario } from "../../../apps/web/src/lib/features/dev-fixture/server/settings-reset.ts";
import {
  FIXTURE_DSN,
  seedSettingsScenario,
  type SettingsSeedOptions,
} from "../../../apps/web/src/lib/features/dev-fixture/server/settings-seed.ts";
import {
  ModelPoolsToken,
  PacksToken,
  ProjectsToken,
  SkillLibraryToken,
  McpLibraryToken,
  AppSettingsToken,
  StoreToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { verifyFakes } from "../composition/verify-fakes.ts";
import { MODULES } from "../support/app-modules.ts";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), "settings-seed-"));
  dirs.push(dir);
  const paths = fixturePaths(dir);
  const holders = createFixtureHolders();
  const mcp = createFixtureMcp();
  const specInit = createFixtureSpecInit();
  const config = createTestConfigSettings();
  const ts = await createTestStore<AppDatabase>({ modules: MODULES });
  const app = wireApp({
    bus: new InMemoryEventBus(),
    store: ts.db,
    clock: new ManualClock(new Date("2026-12-14T00:00:00Z")),
    ids: new SequentialIdGenerator(),
    logger: noopLogger,
    tracer: noopTracer,
    forge: fakeForgeAdapters(),
    git: new InMemoryGit(),
    ...verifyFakes(),
    skills: { root: join(dir, "skills"), home: join(dir, "home"), folderRoots: [paths.skillsRoot] },
    agentProbe: new ScriptedAgentProbe({}),
    modelRegistry: new StaticModelRegistry([]),
    mcpLibrary: { secrets: mcp.secrets, probe: mcp.probe },
    holderSources: [holders.source],
    specInit: specInit.port,
    configSettings: config.settings,
  });
  await app.resolve(AppSettingsToken).ensure(join(dir, "home"));
  await installBundledPacks(app.resolve(PacksToken));
  const ledger = { agent: false };
  const seedPorts = {
    projects: app.resolve(ProjectsToken),
    packs: app.resolve(PacksToken),
    skills: app.resolve(SkillLibraryToken),
    mcp: app.resolve(McpLibraryToken),
    pools: app.resolve(ModelPoolsToken),
    holders,
    specInit,
    config: config.settings,
    paths,
    ledger,
  };
  const seed = (opts?: SettingsSeedOptions) => seedSettingsScenario(seedPorts, opts);
  const reset = () =>
    resetSettingsScenario({
      db: app.resolve(StoreToken),
      projects: seedPorts.projects,
      holders,
      specInit,
      config: config.settings,
      appSettings: app.resolve(AppSettingsToken),
      paths,
      ledger,
    });
  return {
    app,
    seed,
    reset,
    seedPorts,
    paths,
    config,
    specInit,
    mcp,
    dispose: () => app.dispose(),
  };
}

describe("seedSettingsScenario", () => {
  test("seeds packs, holders, folders, servers and the runtime report", async () => {
    const t = await setup();
    const seeded = await t.seed();
    const projectId = idOf("project", seeded.projectId);
    const heldId = idOf("project", seeded.heldProjectId);

    const packs = await t.seedPorts.packs.list(projectId);
    expect(packs.packs.map((p) => p.pack.id).toSorted()).toEqual(["agent-skills", "fixture-pack"]);
    expect(packs.holders).toEqual([]);
    expect((await t.seedPorts.packs.list(heldId)).holders).toEqual([
      { kind: "change", id: "change-fixture", title: "Rate limit" },
    ]);

    expect(
      await readFile(join(seeded.skillFolders.pair, "fixture-a", "SKILL.md"), "utf8"),
    ).toContain("name: fixture-a");
    const imported = await t.seedPorts.skills.importSource({
      kind: "folder",
      path: seeded.skillFolders.pair,
    });
    expect(imported.ok && imported.value.skills.toSorted()).toEqual(["fixture-a", "fixture-b"]);
    const none = await t.seedPorts.skills.importSource({
      kind: "folder",
      path: seeded.skillFolders.empty,
    });
    expect(!none.ok && none.error.code).toBe("no-skills");
    const outside = await t.seedPorts.skills.importSource({
      kind: "folder",
      path: seeded.skillFolders.outside,
    });
    expect(!outside.ok && outside.error.code).toBe("invalid-source");

    const mcp = t.app.resolve(McpLibraryToken);
    expect((await mcp.listServers()).map((s) => s.name).toSorted()).toEqual(["docs", "wiki"]);
    const docs = await mcp.checkServer("docs");
    expect(docs.ok && docs.value.tools.map((x) => x.name)).toEqual(["search", "fetch"]);
    expect(docs.ok && docs.value.variables).toEqual([
      { name: "DOCS_TOKEN", resolution: "environment" },
      { name: "DOCS_URL", resolution: "keychain" },
    ]);
    const wiki = await mcp.checkServer("wiki");
    expect(wiki.ok && wiki.value.variables).toEqual([
      { name: "WIKI_TOKEN", resolution: "missing" },
    ]);
    const runtime = await mcp.runtimeTools({ projectId, agentId: idOf("agent", "pi") });
    expect(runtime.servers.map((s) => s.name)).toEqual(["github"]);
    expect(runtime.tools.map((x) => x.name)).toEqual(["web_search"]);
    expect(seeded.servers).toEqual(["docs", "wiki"]);
    await t.dispose();
  });

  test("seeding twice is idempotent", async () => {
    const t = await setup();
    const first = await t.seed();
    const second = await t.seed();
    expect(second).toEqual(first);
    expect(await t.app.resolve(McpLibraryToken).listServers()).toHaveLength(2);
    expect((await t.seedPorts.packs.list()).packs).toHaveLength(2);
    expect(await t.seedPorts.projects.list()).toHaveLength(2);
    await t.dispose();
  });

  test("rows: 20 gives 20 skills, 20 servers and 20 reported tools", async () => {
    const t = await setup();
    const seeded = await t.seed({ rows: 20 });
    const skills = t.app.resolve(SkillLibraryToken);
    expect(await skills.listSkills()).toHaveLength(20);
    const servers = await t.app.resolve(McpLibraryToken).listServers();
    expect(servers.filter((s) => s.name.startsWith("row-server-"))).toHaveLength(20);
    const view = await t.app
      .resolve(McpLibraryToken)
      .runtimeTools({ projectId: idOf("project", seeded.projectId), agentId: idOf("agent", "pi") });
    expect(view.tools.filter((x) => x.name.startsWith("row_tool_"))).toHaveLength(20);
    await t.dispose();
  });

  test("rows: 1 gives one row of each kind", async () => {
    const t = await setup();
    await t.seed({ rows: 1 });
    expect(await t.app.resolve(SkillLibraryToken).listSkills()).toHaveLength(1);
    const servers = await t.app.resolve(McpLibraryToken).listServers();
    expect(servers.filter((s) => s.name.startsWith("row-server-"))).toHaveLength(1);
    await t.dispose();
  });

  test("skills-imported imports the pair folder", async () => {
    const t = await setup();
    await t.seed({ variant: "skills-imported" });
    const skills = t.app.resolve(SkillLibraryToken);
    expect((await skills.listSkills()).map((s) => s.name).toSorted()).toEqual([
      "fixture-a",
      "fixture-b",
    ]);
    const again = await t.seed({ variant: "skills-imported" });
    expect(again.skillFolders.pair).toBe(t.paths.pair);
    await t.dispose();
  });

  test("skill-changed edits fixture-a on disk after the import", async () => {
    const t = await setup();
    await t.seed({ variant: "skill-changed" });
    const skills = t.app.resolve(SkillLibraryToken);
    const [source] = await skills.listSources();
    if (source === undefined) throw new Error("no source");
    const updated = await skills.updateSource(source.id);
    expect(updated.ok && updated.value.updated).toEqual(["fixture-a"]);
    await t.dispose();
  });

  test("spec-init-available makes the port available", async () => {
    const t = await setup();
    const seeded = await t.seed();
    const before = await t.specInit.port.state(idOf("project", seeded.projectId));
    expect(before.available).toBe(false);
    await t.seed({ variant: "spec-init-available" });
    const after = await t.specInit.port.state(idOf("project", seeded.projectId));
    expect(after).toEqual({ available: true, openChange: null });
    await t.dispose();
  });

  test("dsn-stored writes the DSN into the config file", async () => {
    const t = await setup();
    await t.seed({ variant: "dsn-stored" });
    expect(t.config.store.text()).toContain(FIXTURE_DSN);
    const view = await t.config.settings.readSettingsView();
    expect(view._dsn).toMatchObject({ secret: true, set: true });
    await t.dispose();
  });
});

describe("resetSettingsScenario", () => {
  test("clears holders, libraries, spec init and config, and restores the folders", async () => {
    const t = await setup();
    const seeded = await t.seed({ variant: "dsn-stored", rows: 1 });
    await t.seed({ variant: "spec-init-available" });
    const skills = t.app.resolve(SkillLibraryToken);
    const imported = await skills.importSource({ kind: "folder", path: t.paths.pair });
    expect(imported.ok).toBe(true);
    await writeFile(join(t.paths.pair, "fixture-a", "SKILL.md"), "broken");
    const projectId = idOf("project", seeded.projectId);
    const switched = await t.seedPorts.projects.changeSettings(projectId, 1, {
      workflowPack: "fixture-pack",
    });
    expect(switched.ok).toBe(true);

    await t.reset();

    expect(await skills.listSources()).toEqual([]);
    expect(await skills.listSkills()).toEqual([]);
    expect(await t.app.resolve(McpLibraryToken).listServers()).toEqual([]);
    expect((await t.seedPorts.packs.list(idOf("project", seeded.heldProjectId))).holders).toEqual(
      [],
    );
    expect(await t.specInit.port.state(projectId)).toMatchObject({ available: false });
    expect(t.config.store.text()).not.toContain(FIXTURE_DSN);
    expect(await readFile(join(t.paths.pair, "fixture-a", "SKILL.md"), "utf8")).toContain(
      "name: fixture-a",
    );
    const project = await t.seedPorts.projects.list();
    expect(project.every((p) => p.settings.value.workflowPack === "agent-skills")).toBe(true);
    expect((await t.seedPorts.packs.list()).packs.map((p) => p.pack.id)).toContain("fixture-pack");
    await t.dispose();
  });

  test("resets the journey state and leaves non-fixture skill sources, servers and config keys", async () => {
    const t = await setup();
    await t.seed({ variant: "dsn-stored" });
    const own = join(dirname(t.paths.skillsRoot), "home", "own-skills");
    await mkdir(join(own, "mine"), { recursive: true });
    await writeFile(join(own, "mine", "SKILL.md"), "---\nname: mine\ndescription: Mine\n---\n");
    const skills = t.app.resolve(SkillLibraryToken);
    const home = await skills.importSource({ kind: "folder", path: own });
    expect(home.ok).toBe(true);
    await t.config.settings.writeSettings({ level: "debug", busyTimeoutMs: 6000 });
    const mcp = t.app.resolve(McpLibraryToken);
    const added = await mcp.addServer({
      name: "mine",
      transport: { kind: "stdio", command: "/usr/local/bin/mine-mcp", args: [] },
      variables: [],
    });
    expect(added.ok).toBe(true);
    const notes = await mcp.addServer({
      name: "notes",
      transport: { kind: "stdio", command: "/usr/local/bin/notes-mcp", args: [] },
      variables: [],
    });
    expect(notes.ok).toBe(true);
    const appSettings = t.app.resolve(AppSettingsToken);
    const before = await appSettings.get();
    const changed = await appSettings.change(before.version, {
      limits: { totalSessions: 5, shapingSessions: 1 },
      reviewerIndependence: true,
      outboxRetentionDays: 1,
    });
    expect(changed.ok).toBe(true);

    await t.reset();

    const after = await appSettings.get();
    expect(after.value).toEqual(before.value);
    expect(after.version).toBe(before.version + 2);
    expect((await skills.listSkills()).map((s) => s.name)).toEqual(["mine"]);
    expect((await mcp.listServers()).map((s) => s.name)).toEqual(["mine"]);
    expect(t.config.store.text()).not.toContain("debug");
    expect(t.config.store.text()).toContain("busy_timeout_ms");
    expect(t.config.store.text()).not.toContain(FIXTURE_DSN);
    await t.dispose();
  });

  test("removes the servers the checks and journeys add", async () => {
    const t = await setup();
    const mcp = t.app.resolve(McpLibraryToken);
    for (const name of ["remote", "kept", "notes"]) {
      const added = await mcp.addServer({
        name,
        transport: { kind: "stdio", command: `/usr/local/bin/${name}-mcp`, args: [] },
        variables: [],
      });
      expect(added.ok).toBe(true);
    }

    await t.reset();

    expect(await mcp.listServers()).toEqual([]);
    await t.dispose();
  });

  test("puts the writable folders of the seeded projects back to none", async () => {
    const t = await setup();
    const seeded = await t.seed();
    const projectId = idOf("project", seeded.projectId);
    const saved = await t.seedPorts.projects.changeSettings(projectId, 1, {
      writableFolders: ["gen"],
    });
    expect(saved.ok).toBe(true);

    await t.reset();

    const projects = await t.seedPorts.projects.list();
    expect(projects.map((p) => p.settings.value.writableFolders)).toEqual(projects.map(() => []));
    await t.dispose();
  });

  test("seeding after a reset works again", async () => {
    const t = await setup();
    await t.seed({ variant: "skills-imported" });
    await t.reset();
    const seeded = await t.seed({ variant: "skills-imported" });
    expect(seeded.servers).toEqual(["docs", "wiki"]);
    expect(await t.app.resolve(SkillLibraryToken).listSkills()).toHaveLength(2);
    await t.dispose();
  });
});

test("the fixture pack source is a valid pack", async () => {
  const t = await setup();
  const result = await t.seedPorts.packs.install(fixturePackSource);
  expect(result.ok && result.value.pack.id).toBe("fixture-pack");
  await t.dispose();
});
