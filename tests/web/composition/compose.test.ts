import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadAppConfig, ConfigError, type AppConfig, type ProcessInput } from "@livespec/config";
import { testAppConfig, type DeepPartial } from "@livespec/config/testing";
import { idOf, isRecord, ok } from "@livespec/contracts";
import { InMemoryForge } from "@livespec/contracts/fakes";
import { noopTracer, systemClock } from "@livespec/contracts/system";
import type { Scope } from "@livespec/di";
import { fakeSentryBunModule } from "@livespec/telemetry/testing";
import { defined } from "../support/helpers.ts";
import { ScriptedAcpSessions, seedChange, until } from "../support/sessions.ts";
import { noopPropagator, noopWebTelemetry, type SentryBunModule } from "@livespec/telemetry";
import {
  createKnownTokens,
  createTeaLogins,
  type ForgeAdapters,
  type KnownTokens,
} from "@livespec/forge";
import { FakeGhCli, FakeGiteaProbe, FakeGithubScopes } from "@livespec/forge/testing";
import { dialogsMigrations } from "../../../apps/web/src/lib/features/dialogs/server/drafts.store.ts";
import { decidersMigrations } from "@livespec/decider-system-one/server";
import { docsMigrations } from "@livespec/durable-docs";
import { forgeMigrations } from "@livespec/forge";
import { forgeItemsMigrations } from "@livespec/forge-items";
import { inputsMigrations } from "@livespec/inputs";
import { changesMigrations } from "@livespec/changes";
import { FakeMainSessions } from "@livespec/changes/fakes";
import { packsMigrations } from "@livespec/packs";
import { requestsMigrations } from "@livespec/requests";
import { shapingsMigrations } from "@livespec/shapings";
import { reviewsMigrations } from "@livespec/reviews";
import { scoutsMigrations } from "@livespec/scouts";
import { sqliteShipmentRepositories } from "@livespec/shipping";
import { shipmentIn } from "@livespec/shipping/testing";
import { unitsMigrations } from "@livespec/units";
import { orchestratorMigrations } from "@livespec/orchestrator/server";
import { InMemoryHolderSource } from "@livespec/packs/fakes";
import { file, skillMd } from "@livespec/skills/testing";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import { mcpLibraryMigrations } from "@livespec/mcp-library/server";
import { mcpMigrations } from "@livespec/mcp/server";
import { poolsMigrations } from "@livespec/model-pools/server";
import { projectsMigrations } from "@livespec/projects";
import { referencesMigrations } from "@livespec/references/server";
import { sessionsMigrations } from "@livespec/session-pool";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import { verifyMigrations, type VerifyTables } from "@livespec/repo-git";
import {
  migrateToLatest,
  openStore,
  storeMigrations,
  transact,
  type OutboxTables,
} from "@livespec/store";
import { fixLoopMigrations, sqliteFixLoopRepository, type FixLoopDb } from "@livespec/fix-loop";
import type { EffectHandlerContribution } from "../../../apps/web/src/lib/server/composition/wire-effects.ts";
import { skillsMigrations } from "@livespec/skills/server";
import { usageMigrations } from "@livespec/usage";
import {
  composeApp,
  knownSecretsOf,
} from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  AccountDirectoryToken,
  AgentSessionsToken,
  AppSettingsToken,
  AttentionSourceToken,
  WaitingRequestsToken,
  DialogDraftsToken,
  DeciderListToken,
  DeciderStoreToken,
  DialogItemSourcesToken,
  ClockToken,
  ConfigSettingsToken,
  SpecInitToken,
  DurableDocsToken,
  EventBusToken,
  ForgeConnectionsToken,
  IdGeneratorToken,
  InputQueueToken,
  RoutingLogToken,
  ScopeCheckToken,
  TokenSourceToken,
  LoggerToken,
  McpHandlerToken,
  McpLibraryToken,
  McpOriginToken,
  ModelPoolsToken,
  OrchestratorModelSourceToken,
  FailedEffectsToken,
  OutboxRetentionToken,
  RetentionSweepToken,
  UsagePricesToken,
  UsageReportsToken,
  UsageSettingsToken,
  UsageToken,
  PacksToken,
  ChangesToken,
  BoardToken,
  EffectDispatcherToken,
  ShapingsToken,
  ProjectsToken,
  ReferenceSearchToken,
  ForgeItemsToken,
  RequestsToken,
  SessionPoolToken,
  SessionTokensToken,
  SkillLibraryToken,
  StoreToken,
  ToolCallsToken,
  ToolRegistryToken,
  TracePropagatorToken,
  TracerToken,
  WebTelemetryToken,
  ChatVersionsToken,
  UserAnswersToken,
  UnitsToken,
  ReviewsToken,
  FixLoopToken,
  VerifyRunnerToken,
  type Store,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";

let dir: string;
let app: Scope | undefined;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "livespec-compose-"));
});
afterEach(async () => {
  await app?.dispose();
  app = undefined;
  // Materialised skills are read-only; make them removable.
  await Bun.$`chmod -R u+w ${dir}`.quiet().nothrow();
  await rm(dir, { recursive: true, force: true });
});

type CompiledQuery = Parameters<Store["executeQuery"]>[0];

// Runs raw SQL through the store without importing kysely: its compiled-query shape is stable.
const rawQuery = (sql: string): CompiledQuery => ({
  sql,
  parameters: [],
  query: { kind: "RawNode", sqlFragments: [sql], parameters: [] },
  queryId: { queryId: "raw" },
});
const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );
// Real tea reader, fake gh: the machine's gh never runs.
const forgeDeps = (c: AppConfig, knownTokens: KnownTokens): ForgeAdapters => ({
  gh: new FakeGhCli(),
  tea: createTeaLogins(c.forge.teaConfigPaths),
  githubScopes: new FakeGithubScopes(),
  giteaProbe: new FakeGiteaProbe(),
  knownTokens,
});
// Before the delta revisions migration (202701100000): the migrator refuses an older migration
// once a newer one ran.
const releasedDocs = {
  module: docsMigrations.module,
  migrations: Object.fromEntries(
    Object.entries(docsMigrations.migrations).filter(([name]) => name < "202701100000"),
  ),
};

// Before the change document migration (202701100001), for the same reason as `releasedDocs`.
const releasedChanges = {
  module: changesMigrations.module,
  migrations: Object.fromEntries(
    Object.entries(changesMigrations.migrations).filter(([name]) => name < "202701100001"),
  ),
};

// Before the unit versions migration (202701110000), for the same reason as `releasedDocs`.
const releasedUnits = {
  module: unitsMigrations.module,
  migrations: Object.fromEntries(
    Object.entries(unitsMigrations.migrations).filter(([name]) => name < "202701110000"),
  ),
};

// The forge module as an older data directory had it, before the scope report migration.
// The ack-line migration (202612260000) is newer than the other modules' tables, so older directories lack it.
const releasedInputs = {
  ...inputsMigrations,
  migrations: Object.fromEntries(
    Object.entries(inputsMigrations.migrations).filter(([name]) => name < "202612260000"),
  ),
};

// Before the named issues migration (202701020000), which is newer than the orchestrator tables.
const inputsBeforeNamedIssues = {
  ...inputsMigrations,
  migrations: Object.fromEntries(
    Object.entries(inputsMigrations.migrations).filter(([name]) => name < "202701020000"),
  ),
};

const forgeBeforeScopeReport = {
  module: forgeMigrations.module,
  migrations: Object.fromEntries(
    Object.entries(forgeMigrations.migrations).filter(([name]) => name < "202612160000"),
  ),
};
// Pools as released before the orchestrator providers table.
const poolsBeforeProviders = {
  module: poolsMigrations.module,
  migrations: Object.fromEntries(
    Object.entries(poolsMigrations.migrations).filter(
      ([name]) => name !== "202612300000_pools_orchestrator_providers",
    ),
  ),
};
const P = idOf("project", "p");
const processInput = (argv: string[] = []): ProcessInput => ({
  argv,
  env: { LIVESPEC_DATA_DIR: dir },
  platform: "linux",
  home: "/home/u",
});
const compose = (c: AppConfig, deps: Partial<Parameters<typeof composeApp>[1]> = {}) =>
  composeApp(c, {
    home: "/home/u",
    env: {},
    input: processInput(),
    keychain: new InMemoryKeychain(),
    forge: forgeDeps,
    ...deps,
  });
const config = (overrides: DeepPartial<AppConfig> = {}) =>
  testAppConfig({
    ...overrides,
    dataDir: dir,
    storage: { databasePath: join(dir, "livespec.db"), ...overrides.storage },
  });

describe("knownSecretsOf", () => {
  test("lists forge tokens, read live, and the telemetry DSN", () => {
    const tokens = createKnownTokens();
    const cfg = config({ telemetry: { dsn: "https://key@sentry.example/1" } });
    const secrets = () => knownSecretsOf(tokens, cfg);
    expect(secrets()).toEqual(["https://key@sentry.example/1"]);
    tokens.add("ghp_secret");
    expect(secrets()).toEqual(["ghp_secret", "https://key@sentry.example/1"]);
    expect(knownSecretsOf(tokens, config())).toEqual(["ghp_secret"]);
  });
});

const LOCAL_PROVIDER = {
  kind: "custom",
  id: "local",
  name: "Local",
  wire: "openai-completions",
  baseUrl: "http://127.0.0.1:1/v1",
  headers: {},
  auth: "none",
  keyHeader: "authorization",
  models: [{ id: "m-1", name: "M1", contextWindow: 1000, maxTokens: 100, reasoning: false }],
};

/** Registers a keyless provider and its pool model, so the real guard accepts `local/m-1`. */
async function poolModel(scope: Scope) {
  const pools = scope.resolve(ModelPoolsToken);
  await pools.registerProvider(LOCAL_PROVIDER);
  await pools.addOrchestratorModel("local/m-1");
  return { agentId: idOf("agent", "pi-ai"), modelId: "local/m-1" };
}

describe("composeApp settings bindings", () => {
  test("ConfigSettingsToken reads and writes config.toml of the data dir; SpecInitToken is unavailable", async () => {
    app = await compose(config());
    const settings = app.resolve(ConfigSettingsToken);
    expect((await settings.readSettingsView()).level).toMatchObject({ value: "info" });
    const written = await settings.writeSettings({ level: "warn" });
    expect(written.ok).toBe(true);
    expect(await Bun.file(join(dir, "config.toml")).text()).toContain('level = "warn"');
    expect(await app.resolve(SpecInitToken).state(idOf("project", "p"))).toEqual({
      available: false,
      reason: "Spec init is not available yet.",
    });
  });

  test("the dev server's argv fails at loadAppConfig; without argv it composes and settings resolve", async () => {
    const input = processInput(["dev"]);
    await expect(loadAppConfig(input)).rejects.toBeInstanceOf(ConfigError);
    // As `hooks.server.ts`: the same input without argv feeds both load and compose.
    const devInput = { ...input, argv: [] };
    const devConfig = await loadAppConfig(devInput);
    app = await compose(devConfig, { input: devInput });
    expect((await app.resolve(ConfigSettingsToken).readSettingsView()).level).toMatchObject({
      value: "info",
    });
  });
});

describe("composeApp", () => {
  test("forge items are read after events from app start", async () => {
    const forge = new InMemoryForge({ marker: "<!-- m -->", clock: systemClock });
    const repo = { host: "github.com", owner: "acme", name: "read" };
    forge.addRepository({ repo, defaultBranch: "main", private: false });
    forge.seedItem(repo, { number: 30, kind: "pull-request", title: "Limit", state: "open" });
    const read = Promise.withResolvers<readonly number[]>();
    const getItems = forge.getItems.bind(forge);
    forge.getItems = async (at, numbers) => {
      read.resolve(numbers);
      return getItems(at, numbers);
    };
    const gh = new FakeGhCli();
    gh.setAccounts([{ host: "github.com", user: "octo" }]);
    app = await compose(config(), {
      forge: (c, knownTokens) => ({ ...forgeDeps(c, knownTokens), gh }),
      forgeFactories: {
        github: { forConnection: () => ok(forge) },
        gitea: { forConnection: () => ok(forge) },
      },
    });
    const connection = "github:github.com:octo";
    const connected = await app.resolve(ForgeConnectionsToken).connect(connection);
    if (!connected.ok) throw new Error(connected.error.message);
    const added = await app.resolve(ProjectsToken).add({
      repo: { forge: "github", ...repo },
      integrationBranch: "main",
      connection,
      orchestratorModel: await poolModel(app),
    });
    if (!added.ok) throw new Error(added.error.message);
    await app.resolve(EventBusToken).publish([
      {
        id: idOf("event", "checks-1"),
        type: "pull-request.checks-changed",
        occurredAt: new Date(0),
        projectId: added.value.id,
        payload: { changeId: idOf("change", "c1"), number: 30, state: "success" },
      },
    ]);
    expect(await read.promise).toEqual([30]);
  });

  test("container from AppConfig", async () => {
    app = await compose(config());
    const tables = await app.resolve(StoreToken).selectFrom("store_effects").selectAll().execute();
    expect(tables).toEqual([]);
    expect(
      await app.resolve(StoreToken).selectFrom("forge_connections").selectAll().execute(),
    ).toEqual([]);
    app.resolve(AccountDirectoryToken);
    app.resolve(ForgeConnectionsToken);
    app.resolve(TokenSourceToken);
    app.resolve(ScopeCheckToken);
    app.resolve(DurableDocsToken);
    app.resolve(ClockToken);
    app.resolve(IdGeneratorToken);
    app.resolve(TracerToken);
    app.resolve(EventBusToken);
    app.resolve(WaitingRequestsToken);
    expect(await app.resolve(ProjectsToken).list()).toEqual([]);
    expect(await app.resolve(StoreToken).selectFrom("projects").selectAll().execute()).toEqual([]);
    expect(await app.resolve(StoreToken).selectFrom("forge_items").selectAll().execute()).toEqual(
      [],
    );
    app.resolve(AppSettingsToken);
    app.resolve(ReferenceSearchToken);
    app.resolve(ForgeItemsToken);
    app.resolve(ToolRegistryToken);
    app.resolve(SessionTokensToken);
    app.resolve(ToolCallsToken);
    expect(typeof app.resolve(McpHandlerToken)).toBe("function");
    expect(
      await app.resolve(StoreToken).selectFrom("mcp_tool_calls").selectAll().execute(),
    ).toEqual([]);
    app.resolve(ModelPoolsToken);
    app.resolve(UsageToken);
    app.resolve(UsageReportsToken);
    app.resolve(UsagePricesToken);
    app.resolve(UsageSettingsToken);
    app.resolve(RetentionSweepToken);
    expect(await exists(join(dir, "livespec.db"))).toBe(true);
    app.resolve(SkillLibraryToken);
    app.resolve(PacksToken);
    expect(await app.resolve(ChangesToken).boardVersion(idOf("project", "p"))).toBe(0);
    expect(await app.resolve(ShapingsToken).shapingsVersion(idOf("project", "p"))).toBe(0);
    app.resolve(EffectDispatcherToken);
    expect(await app.resolve(FailedEffectsToken).list()).toEqual([]);
    app.resolve(OutboxRetentionToken);
    expect(await app.resolve(McpLibraryToken).listServers()).toEqual([]);
    expect(await app.resolve(RequestsToken).listWaiting(idOf("project", "p"))).toEqual([]);
    app.resolve(UserAnswersToken);
    expect((await app.resolve(UnitsToken).listUnits(idOf("change", "c"))).units).toEqual([]);
    expect(await app.resolve(ReviewsToken).listFindings(idOf("change", "c"))).toEqual([]);
    expect(await app.resolve(DeciderListToken).listDeciders()).toEqual({
      entries: [],
      strategy: "ordered",
    });
    for (const mode of ["budget", "standard", "premium"] as const) {
      expect((await app.resolve(DeciderStoreToken).getParameters(mode))?.mode).toBe(mode);
    }
    app.resolve(DialogDraftsToken);
    app.resolve(DialogItemSourcesToken);
    app.resolve(AttentionSourceToken);
    const migrations = await app
      .resolve(StoreToken)
      .executeQuery(rawQuery("select name from kysely_migration"));
    const applied = migrations.rows.map((row: unknown) => (isRecord(row) ? row.name : undefined));
    expect(applied).toContain("202612080100_docs_create_tables");
    expect(applied).toContain("202612090000_references_create_tables");
    expect(applied).toContain("202612110000_mcp_create_tables");
    expect(applied).toContain("202612080100_inputs_create_tables");
    expect(applied).toContain("202612100000_pools_create_tables");
    expect(applied).toContain("202612100100_usage_create_tables");
    expect(applied).toContain("202612110000_skills_create_tables");
    expect(applied).toContain("202612120000_dialogs_create_drafts");
    expect(applied).toContain("202612150000_mcplibrary_create_tables");
    expect(applied).toContain("202612170000_packs_create_tables");
    expect(applied).toContain("202612190000_changes_create_tables");
    expect(applied).toContain("202612200000_sessions_create_tables");
    expect(applied).toContain("202612270000_units_create_tables");
    expect(applied).toContain("202612290000_reviews_create_tables");
    expect(applied).toContain("202612300000_scouts_create_tables");
    expect(applied).toContain("202701070000_shipping_create_shipments");
    expect(
      await app.resolve(SessionPoolToken).listSessions({ changeId: idOf("change", "c") }),
    ).toEqual([]);
    app.resolve(McpOriginToken);
    app.resolve(AgentSessionsToken);
    app.resolve(InputQueueToken);
    app.resolve(RoutingLogToken);
    app.resolve(LoggerToken).info("hello");
    expect(await exists(join(dir, "livespec.db"))).toBe(true);
    expect(await exists(join(dir, "logs", "livespec.log"))).toBe(true);
  });

  test("composeApp starts the retention sweep", async () => {
    app = await compose(config());
    await app.resolve(RetentionSweepToken).settled();
    const log = await Bun.file(join(dir, "logs", "livespec.log")).text();
    expect(log).toContain("usage retention sweep finished");
  });

  test("Chat counters count events published before any chat resolve", async () => {
    app = await compose(config());
    const project = idOf("project", "p");
    await app.resolve(EventBusToken).publish([
      {
        id: idOf("event", "e-chat"),
        type: "chat.message-posted",
        occurredAt: new Date(0),
        projectId: project,
        payload: { messageId: "msg-1", author: "user" },
      },
    ]);
    expect(app.resolve(ChatVersionsToken).current(project).latest).toBe(1);
  });

  test("Default attention source reports nothing", async () => {
    app = await compose(config());
    expect(await app.resolve(AttentionSourceToken).waitingCount(idOf("project", "project-1"))).toBe(
      0,
    );
  });

  test("Durable docs service uses the app store", async () => {
    app = await compose(config());
    const docs = app.resolve(DurableDocsToken);
    const project = idOf("project", "project-1");
    const a = idOf("change", "a");
    const b = idOf("change", "b");
    const added = await docs.writeDelta({
      projectId: project,
      changeId: a,
      op: "add",
      kind: "product",
      content: { text: "P" },
    });
    expect(added.ok).toBe(true);
    const refused = await docs.writeDelta({
      projectId: project,
      changeId: b,
      op: "add",
      kind: "product",
      content: { text: "P" },
    });
    expect(!refused.ok && refused.error.code).toBe("spec-locked");
    expect(!refused.ok && refused.error.message).toBe("spec item locked by a");
    expect((await docs.applyOnMerge(project, a)).ok).toBe(true);
    await app.dispose();
    app = undefined;
    const db = new Database(join(dir, "livespec.db"), { readonly: true });
    const rows = db.query("select version from docs_versions").all();
    db.close();
    expect(rows).toEqual([{ version: 1 }]);
  });

  test("Model pools service uses the app store and limits", async () => {
    app = await compose(config());
    const pools = app.resolve(ModelPoolsToken);
    await pools.registerProvider({ kind: "builtin", id: "anthropic", name: "Anthropic" });
    const added = await pools.addOrchestratorModel("anthropic/claude-opus-5");
    expect(added.ok).toBe(true);
    const agent = await pools.addAgent({
      id: "pi",
      command: "pi-acp",
      args: [],
      skillDelivery: "flag",
      sessionLimit: 6,
    });
    expect(agent.ok).toBe(true);
    const settings = app.resolve(AppSettingsToken);
    const changed = await settings.change(1, { limits: { totalSessions: 1, shapingSessions: 1 } });
    expect(changed.ok).toBe(true);
    const req = (n: string) => ({
      sessionId: idOf("session", n),
      model: { agentId: idOf("agent", "pi"), modelId: "anthropic/claude-opus-5" },
      role: "main" as const,
      purpose: "work" as const,
    });
    expect((await pools.slots.acquire(req("s1"))).ok).toBe(true);
    const second = await pools.slots.acquire(req("s2"));
    expect(!second.ok && second.error.details).toEqual({ limit: "total" });
    await app.dispose();
    app = undefined;
    const db = new Database(join(dir, "livespec.db"), { readonly: true });
    const rows = db.query("select model_id from pool_orchestrator_models").all();
    db.close();
    expect(rows).toEqual([{ model_id: "anthropic/claude-opus-5" }]);
  });

  test("Orchestrator keys live in the data directory", async () => {
    app = await compose(config());
    const pools = app.resolve(ModelPoolsToken);
    await pools.registerProvider({ kind: "builtin", id: "anthropic", name: "Anthropic" });
    const set = await pools.setProviderKey("anthropic", "sk-test-key");
    expect(set.ok).toBe(true);
    const keyFile = join(dir, "orchestrator-credentials.json");
    expect((await stat(keyFile)).mode & 0o777).toBe(0o600);
    expect(app.resolve(ModelPoolsToken)).toBe(pools);
  });

  test("Project and pool guard each other", async () => {
    app = await compose(config());
    const projects = app.resolve(ProjectsToken);
    const add = (modelId: string) =>
      projects.add({
        repo: { forge: "github", host: "github.com", owner: "acme", name: "guarded" },
        integrationBranch: "main",
        connection: "conn-1",
        orchestratorModel: { agentId: idOf("agent", "pi-ai"), modelId },
      });
    const refused = await add("acme/none");
    expect(!refused.ok && refused.error.code).toBe("model-not-in-pool");
    const pools = app.resolve(ModelPoolsToken);
    await pools.registerProvider({ kind: "builtin", id: "anthropic", name: "Anthropic" });
    await pools.addOrchestratorModel("anthropic/claude-opus-5");
    const added = await add("anthropic/claude-opus-5");
    expect(added.ok).toBe(true);
    const removed = await pools.removeOrchestratorModel("anthropic/claude-opus-5");
    expect(!removed.ok && removed.error.code).toBe("model-in-use");
    expect(!removed.ok && JSON.stringify(removed.error.details)).toContain("acme/guarded");
  });

  test("Data directory from before the orchestrator providers migration", async () => {
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeBeforeScopeReport,
      projectsMigrations,
      releasedInputs,
      referencesMigrations,
      releasedDocs,
      poolsBeforeProviders,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      mcpLibraryMigrations,
      dialogsMigrations,
      verifyMigrations,
    ]);
    await store.destroy();
    const raw = new Database(join(dir, "livespec.db"));
    raw.run(
      "insert into pool_orchestrator_models (model_id, notes) values ('anthropic/claude-opus-5', '')",
    );
    raw.close();
    app = await compose(config());
    const tables = await app
      .resolve(StoreToken)
      .selectFrom("pool_orchestrator_providers")
      .selectAll()
      .execute();
    expect(tables).toEqual([]);
    const checked = await app
      .resolve(OrchestratorModelSourceToken)
      .check({ agentId: idOf("agent", "pi-ai"), modelId: "anthropic/claude-opus-5" });
    expect(!checked.ok && checked.error.details).toEqual({ reason: "unknown-provider" });
  });

  test("Skill library service uses the app store and data dir", async () => {
    const src = join(dir, "src");
    await mkdir(join(src, "a"), { recursive: true });
    await writeFile(
      join(src, "a", "SKILL.md"),
      "---\nname: a\ndescription: Does a thing\n---\n# a\n",
    );
    // Folder sources must sit inside the home folder, so home is the temp dir.
    app = await compose(config(), { home: dir });
    const skills = app.resolve(SkillLibraryToken);
    const imported = await skills.importSource({ kind: "folder", path: src });
    expect(imported.ok).toBe(true);
    const prepared = await skills.prepareSession({
      sessionId: idOf("session", "s1"),
      projectId: idOf("project", "p1"),
      agentId: idOf("agent", "pi"),
      role: "scout",
      delivery: "flag",
    });
    expect(prepared.ok).toBe(true);
    expect((await skills.listSkills()).map((s) => s.name)).toContain("a");
    expect(prepared.ok && prepared.value.skillPaths[0]?.startsWith(join(dir, "skills") + "/")).toBe(
      true,
    );
    await app.dispose();
    app = undefined;
    const db = new Database(join(dir, "livespec.db"), { readonly: true });
    const rows = db.query("select name from skills").all();
    db.close();
    expect(rows).toEqual([{ name: "a" }]);
  });

  test("missing data directory is created with mode 0700", async () => {
    const dataDir = join(dir, "missing", "livespec");
    app = await compose(
      testAppConfig({ dataDir, storage: { databasePath: join(dataDir, "livespec.db") } }),
    );
    expect((await stat(dataDir)).mode & 0o777).toBe(0o700);
    expect(await exists(join(dataDir, "livespec.db"))).toBe(true);
  });

  test("app settings default from the home directory", async () => {
    app = await compose(config());
    expect(await app.resolve(AppSettingsToken).get()).toEqual({
      version: 1,
      value: {
        projectsRoot: "/home/u/ls_projects",
        limits: { totalSessions: 8, shapingSessions: 2 },
        reviewerIndependence: false,
        outboxRetentionDays: 30,
      },
    });
  });

  test("failed app settings closes the store once", async () => {
    await expect(compose(config(), { home: "home/u" })).rejects.toThrow(/home/);
    const path = join(dir, "livespec.db");
    const reader = new Database(path);
    expect(reader.query("select count(*) as n from app_settings").get()).toEqual({ n: 0 });
    reader.close();
    const probe = new Database(path);
    expect(() => probe.run("pragma journal_mode = delete")).not.toThrow();
    probe.close();
  });

  test("settings reach the adapters", async () => {
    app = await compose(config({ storage: { busyTimeoutMs: 7000 }, log: { level: "warn" } }));
    const res = await app.resolve(StoreToken).executeQuery(rawQuery("pragma busy_timeout"));
    expect(res.rows).toEqual([{ timeout: 7000 }]);
    const logger = app.resolve(LoggerToken);
    logger.info("quiet-info");
    logger.warn("loud-warn");
    await app.dispose();
    const text = await Bun.file(join(dir, "logs", "livespec.log")).text();
    expect(text).toContain("loud-warn");
    expect(text).not.toContain("quiet-info");
  });

  test("passes the ui plan approval decorator", async () => {
    const asked: string[] = [];
    app = await compose(config(), {
      ui: {
        decoratePlanApprovals: () => ({
          prepare: async ({ changeId }) => {
            asked.push(changeId);
            return { changes: [], apply: async () => {} };
          },
        }),
      },
    });
    const added = await app.resolve(ProjectsToken).add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "plan-seam" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: await poolModel(app),
    });
    if (!added.ok) throw new Error(added.error.message);
    const projectId = added.value.id;
    const docs = app.resolve(DurableDocsToken);
    const written = await docs.writeDelta({
      projectId,
      changeId: idOf("change", "seed"),
      op: "add",
      kind: "capability",
      content: { name: "limits", purpose: "Cap traffic", paths: [] },
    });
    if (!written.ok) throw new Error(written.error.message);
    const applied = await docs.applyOnMerge(projectId, idOf("change", "seed"));
    if (!applied.ok) throw new Error(applied.error.message);
    const changeId = idOf("change", "planned");
    const opened = await app.resolve(RequestsToken).open({
      projectId,
      kind: "plan-gate",
      subject: { kind: "change", changeId },
      origin: { phaseId: "plan", phaseKind: "plan", iteration: 1 },
      content: {
        ask: "Approve the plan?",
        whyNow: "The plan is written",
        evidence: [{ kind: "capability", id: written.value.itemId, version: 1 }],
        ifNotAnswered: { blocking: true, onLater: "It waits" },
      },
    });
    if (!opened.ok) throw new Error(opened.error.message);
    const view = await app.resolve(RequestsToken).get(opened.value.id);
    if (!view.ok) throw new Error(view.error.message);
    const answered = await app.resolve(UserAnswersToken).answer(opened.value.id, {
      optionId: "approve",
      contentVersion: view.value.contentVersion,
    });
    expect(answered.ok ? "ok" : answered.error.message).toBe("ok");
    expect(asked).toEqual([changeId]);
  });

  test("passes ui session, signal, gate and board seams", async () => {
    const calls: string[] = [];
    const wrapped = {
      read: async () => ({ version: "x", changes: [], shapings: [] }),
      version: async () => "x",
    };
    app = await compose(config(), {
      ui: {
        mainSessions: {
          open: async () => {
            calls.push("open");
            return { ok: true as const, value: idOf("session", "ui-session") };
          },
          current: async () => idOf("session", "ui-session"),
          replace: async () => ({
            ok: true as const,
            value: { session: idOf("session", "ui-session"), replaced: true },
          }),
          replaceEnded: async () => ({
            ok: true as const,
            value: { session: idOf("session", "ui-session"), replaced: false },
          }),
          interrupt: async () => ({ ok: true as const, value: undefined }),
          close: async () => {},
        },
        statusSignals: [
          {
            signals: async () => {
              calls.push("signals");
              return new Map();
            },
          },
        ],
        shapingSignals: {
          pending: async () => {
            calls.push("pending");
            return new Set();
          },
        },
        gateStatus: {
          approved: async () => {
            calls.push("approved");
            return true;
          },
          escalated: async () => false,
        },
        decorateBoardService: () => wrapped,
      },
    });
    expect(app.resolve(BoardToken)).toBe(wrapped);
    const added = await app.resolve(ProjectsToken).add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "ui-seams" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: await poolModel(app),
    });
    if (!added.ok) throw new Error(added.error.message);
    const changes = app.resolve(ChangesToken);
    const created = await changes.create(
      { projectId: added.value.id, base: "seams", context: { summary: "s" } },
      "user",
    );
    if (!created.ok) throw new Error(created.error.message);
    const started = await changes.start(created.value.id, "user");
    if (!started.ok) throw new Error(started.error.message);
    const moved = await changes.nextPhase(created.value.id, "user");
    if (!moved.ok) throw new Error(moved.error.message);
    await changes.listChanges(added.value.id);
    await app.resolve(ShapingsToken).listShapings(added.value.id);
    expect(new Set(calls)).toEqual(new Set(["open", "signals", "pending", "approved"]));
  });

  test("failed build closes what was opened", async () => {
    await writeFile(join(dir, "logs"), "not a directory");
    await expect(compose(config())).rejects.toThrow();
    expect(await exists(join(dir, "livespec.db"))).toBe(true);
    // Leaving WAL mode needs exclusive access, so it only succeeds when no connection is left open.
    const probe = new Database(join(dir, "livespec.db"));
    expect(() => probe.run("pragma journal_mode = delete")).not.toThrow();
    probe.close();
  });

  test("Failed clean-up is reported", async () => {
    const messages: string[] = [];
    const agentSessions = new ScriptedAcpSessions();
    agentSessions.disposeAll = async () => {
      throw new Error("agents still run");
    };
    const failing: EffectHandlerContribution = {
      module: "test",
      handlers: (r) => {
        r.resolve(AgentSessionsToken);
        throw new Error("boom");
      },
    };
    await expect(
      compose(config(), {
        err: (m) => messages.push(m),
        ui: { agentSessions, effectHandlers: [failing] },
      }),
    ).rejects.toThrow(/^boom$/);
    expect(messages).toEqual([
      "livespec: clean-up failed: app container: scope disposal failed: agents still run",
    ]);
  });

  test("the journal-mode probe detects a connection left open", async () => {
    const path = join(dir, "livespec.db");
    const open = new Database(path, { create: true });
    open.run("pragma journal_mode = wal");
    open.run("create table held (x)");
    const probe = new Database(path);
    expect(() => probe.run("pragma journal_mode = delete")).toThrow(/database is locked/);
    probe.close();
    open.close();
  });

  test("failed migration rejects with the original error and closes the store", async () => {
    const path = join(dir, "livespec.db");
    const seed = new Database(path);
    seed.run("pragma journal_mode = wal");
    seed.run(
      "create table kysely_migration (name varchar(255) primary key, timestamp varchar(255) not null)",
    );
    seed.run("insert into kysely_migration values ('unknown-migration', '2020-01-01')");
    seed.close();
    await expect(compose(config())).rejects.toThrow(/unknown-migration/);
    const probe = new Database(path);
    expect(() => probe.run("pragma journal_mode = delete")).not.toThrow();
    probe.close();
  });

  test("compose rejects when databasePath directory is missing", async () => {
    await expect(
      compose(config({ storage: { databasePath: join(dir, "missing", "livespec.db") } })),
    ).rejects.toThrow();
  });

  test("first log failure is printed once", async () => {
    const messages: string[] = [];
    app = await compose(config(), { err: (m) => messages.push(m) });
    await rm(join(dir, "logs"), { recursive: true });
    await writeFile(join(dir, "logs"), "blocked");
    const logger = app.resolve(LoggerToken);
    logger.error("one");
    logger.error("two");
    expect(messages).toHaveLength(1);
    await app.dispose();
  });

  test("Tea config path reaches the forge services", async () => {
    const tea = join(dir, "tea.yml");
    await writeFile(
      tea,
      "logins:\n  - name: work\n    url: https://git.example\n    user: dana\n    token: t0k\n",
    );
    app = await compose(config({ forge: { teaConfigPaths: [tea] } }));
    const list = await app.resolve(AccountDirectoryToken).list();
    expect(list.accounts.map((a) => a.ref)).toContain("gitea:git.example:work");
  });

  test("Connection survives a restart", async () => {
    const tea = join(dir, "tea.yml");
    await writeFile(
      tea,
      "logins:\n  - name: work\n    url: https://git.example\n    user: dana\n    token: t0k\n",
    );
    const cfg = config({ forge: { teaConfigPaths: [tea] } });
    app = await compose(cfg);
    const connected = await app.resolve(ForgeConnectionsToken).connect("gitea:git.example:work");
    expect(connected.ok).toBe(true);
    await app.dispose();
    app = await compose(cfg);
    const got = await app.resolve(ForgeConnectionsToken).get("gitea:git.example:work");
    expect(got.ok && got.value.user).toBe("dana");
  });

  const teaWork =
    "logins:\n  - name: work\n    url: https://git.example\n    user: dana\n    token: t0k\n";

  test("Report survives a restart", async () => {
    const tea = join(dir, "tea.yml");
    await writeFile(tea, teaWork);
    const cfg = config({ forge: { teaConfigPaths: [tea] } });
    app = await compose(cfg);
    const connected = await app.resolve(ForgeConnectionsToken).connect("gitea:git.example:work");
    if (!connected.ok) throw new Error("connect failed");
    const checked = await app.resolve(ScopeCheckToken).check(connected.value);
    if (!checked.ok) throw new Error("check failed");
    await app.dispose();
    app = await compose(cfg);
    const [row] = await app.resolve(ForgeConnectionsToken).list();
    expect(row?.ref).toBe("gitea:git.example:work");
    expect(row?.scope?.report).toEqual(checked.value);
    expect(row?.scope?.checkedAt).toBeInstanceOf(Date);
  });

  test("Forge services publish forge.connection-changed on the container bus", async () => {
    const tea = join(dir, "tea.yml");
    await writeFile(tea, teaWork);
    app = await compose(config({ forge: { teaConfigPaths: [tea] } }));
    const keys: string[] = [];
    app.resolve(EventBusToken).subscribe("forge.connection-changed", (e) => {
      keys.push(e.payload.connectionKey);
    });
    const connected = await app.resolve(ForgeConnectionsToken).connect("gitea:git.example:work");
    if (!connected.ok) throw new Error("connect failed");
    expect(keys).toEqual(["gitea:git.example:work"]);
    await app.resolve(ScopeCheckToken).check(connected.value);
    expect(keys).toEqual(["gitea:git.example:work", "gitea:git.example:work"]);
  });

  test("Data directory from before the dialogs migrations", async () => {
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeBeforeScopeReport,
      projectsMigrations,
      releasedInputs,
      referencesMigrations,
      releasedDocs,
      poolsBeforeProviders,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
    ]);
    await store.destroy();
    app = await compose(config());
    expect(await app.resolve(StoreToken).selectFrom("dialog_drafts").selectAll().execute()).toEqual(
      [],
    );
    const columns = await app
      .resolve(StoreToken)
      .executeQuery(rawQuery("pragma table_info(inputs)"));
    expect(columns.rows.map((c) => (c as { name: string }).name)).toContain("ack_line");
  });

  test("Data directory from before the mcplibrary migrations", async () => {
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeBeforeScopeReport,
      projectsMigrations,
      releasedInputs,
      referencesMigrations,
      releasedDocs,
      poolsBeforeProviders,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      dialogsMigrations,
      verifyMigrations,
    ]);
    await store.destroy();
    app = await compose(config());
    expect(await app.resolve(StoreToken).selectFrom("mcp_servers").selectAll().execute()).toEqual(
      [],
    );
  });

  test("Data directory from before the packs migrations", async () => {
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeBeforeScopeReport,
      projectsMigrations,
      releasedInputs,
      referencesMigrations,
      releasedDocs,
      poolsBeforeProviders,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      mcpLibraryMigrations,
      dialogsMigrations,
      verifyMigrations,
    ]);
    await store.destroy();
    app = await compose(config());
    const versions = await app
      .resolve(StoreToken)
      .selectFrom("workflow_pack_version")
      .select("pack_id")
      .execute();
    expect(versions).toEqual([{ pack_id: "agent-skills" }]);
    const projects = app.resolve(ProjectsToken);
    await app.resolve(AppSettingsToken).get();
    const added = await projects.add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: await poolModel(app),
    });
    if (!added.ok) throw new Error(added.error.code);
    const pin = await app.resolve(PacksToken).resolvePin(added.value.id);
    expect(pin.ok && pin.value.packId).toBe("agent-skills");
  });

  // The tier migration is newer than the changes tables, so an older directory lacks it.
  const releasedDeciders = {
    ...decidersMigrations,
    migrations: Object.fromEntries(
      Object.entries(decidersMigrations.migrations).filter(([name]) => name < "202612190000"),
    ),
  };

  // The tuning migrations are newer than the requests tables, so older directories lack them.
  const decidersBeforeTuning = {
    ...decidersMigrations,
    migrations: Object.fromEntries(
      Object.entries(decidersMigrations.migrations).filter(([name]) => name < "202612230000"),
    ),
  };

  // The work brief (202612240000) and effort trigger (202612250000) migrations are newer than the shapings and requests tables, so older directories lack them.
  const sessionsBeforeBrief = {
    ...sessionsMigrations,
    migrations: Object.fromEntries(
      Object.entries(sessionsMigrations.migrations).filter(([name]) => name < "202612240000"),
    ),
  };

  // The turns migration (202701030000) is newer than the units and reviews tables, so older directories lack it.
  const sessionsBeforeTurns = {
    ...sessionsMigrations,
    migrations: Object.fromEntries(
      Object.entries(sessionsMigrations.migrations).filter(([name]) => name < "202701030000"),
    ),
  };

  // The source content migration (202612280000) is newer than the units tables, so older directories lack it.
  const shapingsBeforeSourceContent = {
    ...shapingsMigrations,
    migrations: Object.fromEntries(
      Object.entries(shapingsMigrations.migrations).filter(([name]) => name < "202612280000"),
    ),
  };

  // The change issues migration (202612310000) is newer than the reviews tables.
  const shapingsBeforeChangeIssues = {
    ...shapingsMigrations,
    migrations: Object.fromEntries(
      Object.entries(shapingsMigrations.migrations).filter(([name]) => name < "202612310000"),
    ),
  };

  // The routed attempt migration (202701010000) is newer than the reviews tables.
  const orchestratorBeforeRoutedAttempt = {
    ...orchestratorMigrations,
    migrations: Object.fromEntries(
      Object.entries(orchestratorMigrations.migrations).filter(([name]) => name < "202701010000"),
    ),
  };

  // The clarifications (202701080000) and chat thread (202701080001) migrations are newer than
  // every other module's tables.
  const orchestratorBeforeClarifications = {
    ...orchestratorMigrations,
    migrations: Object.fromEntries(
      Object.entries(orchestratorMigrations.migrations).filter(([name]) => name < "202701080000"),
    ),
  };

  // Before the role key migration (202701090000), which is newer than the orchestrator tables.
  const releasedSessions = {
    ...sessionsMigrations,
    migrations: Object.fromEntries(
      Object.entries(sessionsMigrations.migrations).filter(([name]) => name < "202701090000"),
    ),
  };
  // The review round migration (202701090001) is newer than the role key migration.
  const releasedFixLoop = {
    ...fixLoopMigrations,
    migrations: Object.fromEntries(
      Object.entries(fixLoopMigrations.migrations).filter(([name]) => name < "202701090000"),
    ),
  };
  // The detail migration is missing, and so is what `releasedSessions` leaves out: the role key
  // migration and every later one. The detail one is named, as a date could drop a shipped one.
  const sessionsBeforeDetail = {
    ...sessionsMigrations,
    migrations: Object.fromEntries(
      Object.entries(releasedSessions.migrations).filter(
        ([name]) => name !== "202701040002_sessions_detail_and_hold",
      ),
    ),
  };

  test("a database with every shipped migration takes the new one", async () => {
    // Every module `composeApp` uses; a new migration must sort after all of theirs.
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeMigrations,
      projectsMigrations,
      inputsMigrations,
      referencesMigrations,
      releasedDocs,
      poolsMigrations,
      decidersMigrations,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      packsMigrations,
      mcpLibraryMigrations,
      dialogsMigrations,
      verifyMigrations,
      releasedChanges,
      sessionsBeforeDetail,
      shapingsMigrations,
      requestsMigrations,
      releasedUnits,
      reviewsMigrations,
      scoutsMigrations,
      releasedFixLoop,
      orchestratorBeforeClarifications,
    ]);
    const at = "2026-12-24T00:00:00.000Z";
    for (const insert of [
      `insert into sessions (id, project_id, subject_kind, subject_id, role, generation, task_id, cwd, work, state, created_at)
        values ('s-1', 'p-1', 'change', 'c-1', 'main', 1, 'change:c-1', '/w',
          '{"kind":"main","phase":"build","areas":[],"ui":false}', 'closed', '${at}')`,
      `insert into sessions (id, project_id, subject_kind, subject_id, role, task_id, cwd, work, state, created_at, unit_id, attempt, tried_models)
        values ('s-2', 'p-1', 'change', 'c-1', 'implementer', 'unit:u-1:s-2', '/w', '{"kind":"implementer","difficulty":"low","tags":[],"files":[],"fixRound":1}', 'resting', '${at}', 'u-1', 2, '[]')`,
      `insert into fixloop_attempt (unit_id, budget_from, round, session_id, change_id, task_id, opened_at)
        values ('u-1', 0, 1, 's-2', 'c-1', 'unit:u-1:s-2', 0)`,
      `insert into session_activity (session_id, seq, kind, text, at)
        values ('s-1', 1, 'tool-call', 'Edit a.ts completed', '${at}')`,
      `insert into session_turns (session_id, seq, state, tool_calls, failed_tool_calls, at)
        values ('s-1', 1, 'completed', 2, 1, '${at}')`,
    ]) {
      await store.executeQuery(rawQuery(insert));
    }
    await store.destroy();
    app = await compose(config());
    const sessions = sqliteSessionRepository(app.resolve(StoreToken));
    const id = idOf("session", "s-1");
    expect(await sessions.find(id)).toMatchObject({ state: "closed", holdAfter: null });
    const row = { seq: 1, kind: "tool-call", text: "Edit a.ts completed", at: new Date(at) };
    expect(await sessions.activity(id, 0, 10)).toStrictEqual([row] as never);
    expect(await sessions.activityDetail(id, 1)).toBeUndefined();
    expect(await sessions.lastTurn(id)).toMatchObject({ toolCalls: 2, failedToolCalls: 1 });
    expect(await sessions.find(idOf("session", "s-2"))).toMatchObject({
      state: "resting",
      unitId: "u-1",
      attempt: 2,
      holdAfter: null,
    });
    const attempts = await app.resolve(FixLoopToken).attempts(idOf("change", "c-1"));
    expect(attempts).toMatchObject([{ unitId: "u-1", round: 1, sessionId: "s-2" }]);
  });

  test("Data directory from before the changes migrations", async () => {
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeMigrations,
      projectsMigrations,
      releasedInputs,
      referencesMigrations,
      releasedDocs,
      poolsBeforeProviders,
      releasedDeciders,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      packsMigrations,
      mcpLibraryMigrations,
      dialogsMigrations,
      verifyMigrations,
    ]);
    await store.destroy();
    app = await compose(config());
    const rows = await app.resolve(StoreToken).selectFrom("change").selectAll().execute();
    expect(rows).toEqual([]);
    expect(await app.resolve(ChangesToken).listChanges(idOf("project", "p"))).toEqual([]);
  });

  test("Data directory from before the sessions migrations", async () => {
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeMigrations,
      projectsMigrations,
      releasedInputs,
      referencesMigrations,
      releasedDocs,
      poolsBeforeProviders,
      decidersBeforeTuning,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      packsMigrations,
      mcpLibraryMigrations,
      dialogsMigrations,
      verifyMigrations,
      releasedChanges,
    ]);
    await store.destroy();
    app = await compose(config());
    const rows = await app.resolve(StoreToken).selectFrom("sessions").selectAll().execute();
    expect(rows).toEqual([]);
  });

  test("Data directory from before the shapings migrations", async () => {
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeMigrations,
      projectsMigrations,
      releasedInputs,
      referencesMigrations,
      releasedDocs,
      poolsBeforeProviders,
      decidersBeforeTuning,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      packsMigrations,
      mcpLibraryMigrations,
      dialogsMigrations,
      verifyMigrations,
      releasedChanges,
      sessionsBeforeBrief,
      requestsMigrations,
    ]);
    await store.destroy();
    app = await compose(config());
    const rows = await app.resolve(StoreToken).selectFrom("shaping").selectAll().execute();
    expect(rows).toEqual([]);
  });

  test("Data directory from before the units migrations", async () => {
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeMigrations,
      projectsMigrations,
      inputsBeforeNamedIssues,
      referencesMigrations,
      releasedDocs,
      poolsBeforeProviders,
      decidersMigrations,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      packsMigrations,
      mcpLibraryMigrations,
      dialogsMigrations,
      verifyMigrations,
      releasedChanges,
      sessionsBeforeTurns,
      shapingsBeforeSourceContent,
      requestsMigrations,
    ]);
    await store.destroy();
    app = await compose(config());
    const rows = await app.resolve(StoreToken).selectFrom("unit").selectAll().execute();
    expect(rows).toEqual([]);
  });

  test("Data directory from before the reviews migrations", async () => {
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeMigrations,
      projectsMigrations,
      inputsBeforeNamedIssues,
      referencesMigrations,
      releasedDocs,
      poolsBeforeProviders,
      decidersMigrations,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      packsMigrations,
      mcpLibraryMigrations,
      dialogsMigrations,
      verifyMigrations,
      releasedChanges,
      sessionsBeforeTurns,
      shapingsBeforeChangeIssues,
      requestsMigrations,
      releasedUnits,
      orchestratorBeforeRoutedAttempt,
    ]);
    await store.destroy();
    app = await compose(config());
    const rows = await app.resolve(StoreToken).selectFrom("review_round").selectAll().execute();
    expect(rows).toEqual([]);
  });

  // The sessions columns of the fix loop (202701040000) sort before its tables.
  test("Data directory from before the fixloop migrations", async () => {
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeMigrations,
      projectsMigrations,
      inputsMigrations,
      referencesMigrations,
      releasedDocs,
      poolsMigrations,
      decidersMigrations,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      packsMigrations,
      mcpLibraryMigrations,
      dialogsMigrations,
      verifyMigrations,
      releasedChanges,
      sessionsBeforeDetail,
      shapingsMigrations,
      requestsMigrations,
      releasedUnits,
      reviewsMigrations,
      scoutsMigrations,
      orchestratorBeforeClarifications,
    ]);
    await store.destroy();
    app = await compose(config());
    const rows = await app.resolve(StoreToken).selectFrom("fixloop_build").selectAll().execute();
    expect(rows).toEqual([]);
  });

  test("The fix loop takes commands once the app has started", async () => {
    app = await compose(config());
    const dispatched = await app
      .resolve(FixLoopToken)
      .dispatchUnit(idOf("change", "c"), idOf("unit", "u"));
    expect(!dispatched.ok && dispatched.error.code).toBe("change-not-active");
  });

  test("The fix loop is attached to its events before the effects run", async () => {
    await (await compose(config())).dispose();
    const changeId = idOf("change", "gone");
    const unitId = idOf("unit", "u");
    const projectId = idOf("project", "p");
    const store = openStore<FixLoopDb & OutboxTables>(join(dir, "livespec.db"));
    await sqliteFixLoopRepository(store).putBuild({
      unitId,
      changeId,
      projectId,
      run: 1,
      budgetFrom: 0,
      digest: "d",
      dispatchedAt: new Date(0),
      state: {
        kind: "starting",
        round: 1,
        counters: { replaced: 0, sentBack: 0, reminded: false, asked: false },
      },
      settled: false,
    });
    await transact(store, systemClock, (uow) =>
      uow.enqueueEffect({ kind: "test.publish", idempotencyKey: "test.publish:1", payload: {} }),
    );
    await store.destroy();
    let seen: unknown;
    // Publishes while the dispatcher starts; the loop records the stop before `publish` resolves.
    const publishing: EffectHandlerContribution = {
      module: "test",
      handlers: (r) => ({
        "test.publish": async () => {
          await r.resolve(EventBusToken).publish([
            {
              id: idOf("event", "e"),
              type: "units.changed",
              occurredAt: new Date(),
              projectId,
              payload: { changeId, version: 2 },
            },
          ]);
          const build = await sqliteFixLoopRepository(r.resolve(StoreToken)).build(unitId);
          seen = build?.state;
        },
      }),
    };
    app = await compose(config(), { ui: { effectHandlers: [publishing] } });
    expect(seen).toMatchObject({ kind: "starting", stop: "change-closed" });
  });

  test("The app start continues the main sessions once the origin is set", async () => {
    await (await compose(config())).dispose();
    const store = openStore<AppDatabase>(join(dir, "livespec.db"));
    const changeId = await seedChange(store, idOf("project", "p"), "c-1");
    await store.destroy();
    const mains = new FakeMainSessions();
    app = await compose(config(), { ui: { mainSessions: mains } });
    expect(mains.opened).toEqual([]);
    app.resolve(McpOriginToken).set("http://127.0.0.1:4321");
    await until(() => mains.opened.length > 0, "main session opened");
    expect(mains.opened.map((o) => o.changeId)).toEqual([changeId]);
  });

  test("The fix loop is disposed before everything its steps use", async () => {
    const scope = await compose(config());
    app = scope;
    const order: string[] = [];
    const record = <K extends string>(
      name: string,
      target: { [k in K]: () => Promise<void> },
      key: K,
    ) => {
      const original = target[key].bind(target);
      target[key] = async () => {
        order.push(`${name} stops`);
        await original();
        order.push(`${name} stopped`);
      };
    };
    record("fix loop", scope.resolve(FixLoopToken), "dispose");
    record("pool", scope.resolve(SessionPoolToken), "dispose");
    record("effects", scope.resolve(EffectDispatcherToken), "stop");
    record("verify", scope.resolve(VerifyRunnerToken), "stop");
    record("store", scope.resolve(StoreToken), "destroy");
    await scope.dispose();
    expect(order).toEqual(
      ["fix loop", "pool", "effects", "verify", "store"].flatMap((n) => [
        `${n} stops`,
        `${n} stopped`,
      ]),
    );
  });

  test("Data directory from before the shipping migrations", async () => {
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeMigrations,
      projectsMigrations,
      inputsMigrations,
      referencesMigrations,
      releasedDocs,
      forgeItemsMigrations,
      poolsMigrations,
      decidersMigrations,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      packsMigrations,
      mcpLibraryMigrations,
      dialogsMigrations,
      verifyMigrations,
      releasedChanges,
      releasedSessions,
      shapingsMigrations,
      requestsMigrations,
      releasedUnits,
      reviewsMigrations,
      scoutsMigrations,
      releasedFixLoop,
      orchestratorBeforeClarifications,
    ]);
    await store.destroy();
    app = await compose(config());
    const rows = await app.resolve(StoreToken).selectFrom("shipment").selectAll().execute();
    expect(rows).toEqual([]);
    const questions = app.resolve(StoreToken).selectFrom("orchestrator_clarifications");
    expect(await questions.selectAll().execute()).toEqual([]);
    const index = await app
      .resolve(StoreToken)
      .executeQuery(
        rawQuery("select name from sqlite_master where name = 'orchestrator_chat_thread'"),
      );
    expect(index.rows).toHaveLength(1);
  });

  test("composeApp starts the shipping synchronisations", async () => {
    app = await compose(config());
    const shipment = { ...shipmentIn.merging(), projectId: P };
    await sqliteShipmentRepositories(app.resolve(StoreToken)).insert(shipment);
    await app.dispose();
    app = await compose(config());
    // Disposal waits for the synchronisation that runs at start.
    await app.dispose();
    const log = await Bun.file(join(dir, "logs", "livespec.log")).text();
    expect(log).toContain("pull request read failed");
  });

  test("Data directory from before the requests migrations", async () => {
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeMigrations,
      projectsMigrations,
      releasedInputs,
      referencesMigrations,
      releasedDocs,
      poolsBeforeProviders,
      decidersBeforeTuning,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      packsMigrations,
      mcpLibraryMigrations,
      dialogsMigrations,
      verifyMigrations,
      releasedChanges,
      sessionsBeforeBrief,
    ]);
    await store.destroy();
    app = await compose(config());
    const rows = await app.resolve(StoreToken).selectFrom("request").selectAll().execute();
    expect(rows).toEqual([]);
  });

  test("Data directory from before the mcp migrations", async () => {
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeBeforeScopeReport,
      projectsMigrations,
      releasedInputs,
      referencesMigrations,
      releasedDocs,
      poolsBeforeProviders,
    ]);
    await store.destroy();
    app = await compose(config());
    const rows = await app.resolve(StoreToken).selectFrom("mcp_tool_calls").selectAll().execute();
    expect(rows).toEqual([]);
  });

  test("Pack switch guard is wired", async () => {
    const holders = new InMemoryHolderSource();
    app = await compose(config(), { holderSources: [holders] });
    const packs = app.resolve(PacksToken);
    const installed = await packs.install({
      source: { kind: "git", url: "https://example.test/o.git", ref: "main" },
      snapshot: {
        revision: "r1",
        files: [
          file(
            "manifest.yaml",
            "name: other\nphases:\n  - id: build\n    kind: build\n    gate: self\n    checks: []\n    skills:\n      main:\n        required: [a]\n        optional: []\n    subagents: []\n    fragments: {}\nloops: {}\nlimits: {}\n",
          ),
          file("skills/a/SKILL.md", skillMd("a")),
        ],
      },
    });
    expect(installed.ok).toBe(true);
    const projects = app.resolve(ProjectsToken);
    await app.resolve(AppSettingsToken).get();
    const added = await projects.add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: await poolModel(app),
    });
    if (!added.ok) throw new Error(added.error.code);
    const id = added.value.id;
    const allowed = await projects.changeSettings(id, 1, { workflowPack: "other" });
    expect(allowed.ok && allowed.value.settings.value.workflowPack).toBe("other");
    holders.add(id, { kind: "change", id: "c1" });
    const refused = await projects.changeSettings(id, 2, { workflowPack: "agent-skills" });
    expect(!refused.ok && refused.error.code).toBe("pack-switch-refused");
  }, 5000);

  test("MCP library service reads variables from the process environment", async () => {
    app = await compose(config(), { env: { DOCS_TOKEN: "s3cret" } });
    const projects = app.resolve(ProjectsToken);
    await app.resolve(AppSettingsToken).get();
    const added = await projects.add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: await poolModel(app),
    });
    if (!added.ok) throw new Error("project not added");
    const projectId = added.value.id;
    const library = app.resolve(McpLibraryToken);
    expect(
      (
        await library.addServer({
          name: "docs",
          transport: { kind: "stdio", command: "/usr/local/bin/docs-mcp", args: [] },
          variables: ["DOCS_TOKEN"],
        })
      ).ok,
    ).toBe(true);
    expect((await library.optIn(projectId, "docs")).ok).toBe(true);
    const planned = await library.planSession({
      projectId: projectId,
      agentId: idOf("agent", "pi"),
      role: "main",
      baseTools: [],
    });
    expect(planned.ok).toBe(true);
    const server = planned.ok ? planned.value.mcpServers[0] : undefined;
    expect(server).toMatchObject({ name: "docs", env: { DOCS_TOKEN: "s3cret" } });
    await app.dispose();
    app = undefined;
    const bytes = await Bun.file(join(dir, "livespec.db")).bytes();
    expect(Buffer.from(bytes).includes("s3cret")).toBe(false);
    const wal = Bun.file(join(dir, "livespec.db-wal"));
    if (await wal.exists()) expect(Buffer.from(await wal.bytes()).includes("s3cret")).toBe(false);
  });

  test("Interrupted runs are recovered at start", async () => {
    const store = openStore<VerifyTables>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeBeforeScopeReport,
      projectsMigrations,
      releasedInputs,
      referencesMigrations,
      releasedDocs,
      poolsBeforeProviders,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      verifyMigrations,
    ]);
    await store
      .insertInto("verify_runs")
      .values({
        id: "verify-run-1",
        project_id: "project-1",
        change_id: "change-1",
        unit_id: null,
        session_id: null,
        target_kind: "change",
        target: JSON.stringify({
          kind: "change",
          ref: { root: "/p", owner: "acme", repo: "app", change: "change-1" },
        }),
        base_sha: null,
        command: "bun test",
        timeout_ms: 1000,
        state: "running",
        outcome: null,
        exit_code: null,
        signal: null,
        reason: null,
        duration_ms: null,
        output_tail: null,
        started_at: 1,
        finished_at: null,
      })
      .execute();
    await store.destroy();
    app = await compose(config());
    const row = await app
      .resolve(StoreToken)
      .selectFrom("verify_runs")
      .select(["state", "outcome", "reason"])
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ state: "finished", outcome: "cannot-run", reason: "cancelled" });
  });

  test("a data directory migrated by every earlier release gains the deciders tables", async () => {
    // Every module of a release without deciders; `decidersMigrations` must sort after all of them.
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeMigrations,
      projectsMigrations,
      releasedInputs,
      referencesMigrations,
      releasedDocs,
      poolsBeforeProviders,
      usageMigrations,
      mcpMigrations,
      skillsMigrations,
      packsMigrations,
      mcpLibraryMigrations,
      dialogsMigrations,
      verifyMigrations,
    ]);
    await store.destroy();
    app = await compose(config());
    const decider = app.resolve(DeciderStoreToken);
    for (const mode of ["budget", "standard", "premium"] as const) {
      expect((await decider.getParameters(mode))?.mode).toBe(mode);
    }
  });

  test("Seeded at start", async () => {
    app = await compose(config());
    const decider = app.resolve(DeciderStoreToken);
    expect((await decider.getTargets()).length).toBe(6);
    expect((await decider.getPolicy()).window).toBe(500);
  });

  test("a data directory migrated before the mcp module still starts", async () => {
    const store = openStore<Record<string, never>>(join(dir, "livespec.db"));
    await migrateToLatest(store, [
      storeMigrations,
      forgeBeforeScopeReport,
      projectsMigrations,
      releasedInputs,
      referencesMigrations,
      releasedDocs,
      poolsBeforeProviders,
    ]);
    await store.destroy();
    app = await compose(config());
    expect(
      await app.resolve(StoreToken).selectFrom("mcp_tool_calls").selectAll().execute(),
    ).toEqual([]);
  });
});

/** A complete fake `@sentry/bun` that counts load, init and close. */
function fakeSentry(onClose: () => Promise<void> | void = () => {}) {
  const calls = { load: 0, init: 0, close: 0 };
  const sentry = fakeSentryBunModule({
    init: () => {
      calls.init++;
      return undefined;
    },
    close: async () => {
      calls.close++;
      await onClose();
      return true;
    },
  });
  const loadSentry = async () => {
    calls.load++;
    return sentry;
  };
  return { calls, loadSentry };
}

const DSN = "http://public@127.0.0.1:9/1";

describe("composeApp telemetry gate", () => {
  test("No DSN binds the no-op tracer", async () => {
    const { calls, loadSentry } = fakeSentry();
    app = await compose(config(), { loadSentry });
    expect(app.resolve(TracerToken)).toBe(noopTracer);
    expect(app.resolve(WebTelemetryToken)).toBe(noopWebTelemetry);
    expect(app.resolve(TracePropagatorToken)).toBe(noopPropagator);
    expect(calls.load).toBe(0);
  });

  test("SDK start failure degrades to no telemetry", async () => {
    const messages: string[] = [];
    const loadSentry = async (): Promise<SentryBunModule> => {
      throw new Error("sdk import failed");
    };
    app = await compose(config({ telemetry: { dsn: DSN } }), {
      loadSentry,
      err: (m) => messages.push(m),
    });
    expect(app.resolve(TracerToken)).toBe(noopTracer);
    expect(app.resolve(WebTelemetryToken)).toBe(noopWebTelemetry);
    expect(app.resolve(TracePropagatorToken)).toBe(noopPropagator);
    expect(messages).toEqual(["livespec: telemetry disabled: sdk import failed"]);
  });

  test("DSN binds the Sentry adapters", async () => {
    let storeOpenAtClose: boolean | undefined;
    let store: Store | undefined;
    const { calls, loadSentry } = fakeSentry(async () => {
      storeOpenAtClose = await defined(store, "store")
        .selectFrom("store_effects")
        .selectAll()
        .execute()
        .then(
          () => true,
          () => false,
        );
    });
    const built = await compose(config({ telemetry: { dsn: DSN } }), { loadSentry });
    store = built.resolve(StoreToken);
    expect(calls.init).toBe(1);
    expect(built.resolve(TracerToken)).not.toBe(noopTracer);
    expect(built.resolve(WebTelemetryToken).enabled).toBe(true);
    await built.dispose();
    expect(calls.close).toBe(1);
    expect(storeOpenAtClose).toBe(true);
    await expect(
      defined(store, "store").selectFrom("store_effects").selectAll().execute(),
    ).rejects.toThrow();
  });

  test("composition failure closes telemetry", async () => {
    const path = join(dir, "livespec.db");
    const seed = new Database(path);
    seed.run("pragma journal_mode = wal");
    seed.run(
      "create table kysely_migration (name varchar(255) primary key, timestamp varchar(255) not null)",
    );
    seed.run("insert into kysely_migration values ('unknown-migration', '2020-01-01')");
    seed.close();
    const { calls, loadSentry } = fakeSentry();
    await expect(compose(config({ telemetry: { dsn: DSN } }), { loadSentry })).rejects.toThrow(
      /unknown-migration/,
    );
    expect(calls.close).toBe(1);
    const probe = new Database(path);
    expect(() => probe.run("pragma journal_mode = delete")).not.toThrow();
    probe.close();
  });
});
