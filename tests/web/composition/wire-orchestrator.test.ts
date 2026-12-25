import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testAppConfig } from "@livespec/config/testing";
import { idOf, type ModelRef, type ProjectId } from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import type { Scope } from "@livespec/di";
import { createKnownTokens } from "@livespec/forge";
import { FakeGhCli, FakeGiteaProbe, FakeGithubScopes } from "@livespec/forge/testing";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import { unavailableText } from "@livespec/orchestrator";
import { modelUnavailable } from "@livespec/orchestrator/runtime";
import { orchestratorMigrations } from "@livespec/orchestrator/server";
import type { OrchestratorModelGuard } from "@livespec/projects";
import { acceptingModelGuard } from "@livespec/projects/fakes";
import { createTeaLogins } from "@livespec/forge";
import { createTestStore } from "@livespec/store/testing";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  EventBusToken,
  ModelPoolsToken,
  OrchestratorModelSourceToken,
  OrchestratorRuntimeToken,
  OrchestratorToken,
  ProjectsToken,
  StoreToken,
  ToolCallsToken,
  ToolRegistryToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { MODULES } from "../support/app-modules.ts";
import { verifyFakes } from "./verify-fakes.ts";

const ORCHESTRATOR_TOOLS = [
  "ask_clarification",
  "post_chat_message",
  "request_scope_decision",
  "route_message",
  "run_user_command",
];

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
const ANTHROPIC = { kind: "builtin", id: "anthropic", name: "Anthropic" };

const orchestratorBinding = (projectId: ProjectId) => ({
  sessionId: idOf("session", `orchestrator:${projectId}`),
  projectId,
  subject: { kind: "project" as const, id: projectId },
  role: "orchestrator" as const,
  taskId: "t1",
});

describe("orchestrator registry wiring", () => {
  test("the registry lists the four orchestrator tools and resolving it opens no harness", async () => {
    await using ts = await createTestStore<AppDatabase>({
      modules: [...MODULES, orchestratorMigrations],
    });
    const piDbPath = join(ts.path, "..", "orchestrator.db");
    const app = wireApp({
      bus: new InMemoryEventBus(),
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      ...verifyFakes(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      orchestratorDbPath: piDbPath,
    });
    const names = app
      .resolve(ToolRegistryToken)
      .list("orchestrator")
      .map((t) => t.name);
    expect(names.toSorted()).toEqual(
      [...ORCHESTRATOR_TOOLS, "get_status", "read_forge", "read_item", "search_project"].toSorted(),
    );
    expect(
      app
        .resolve(ToolRegistryToken)
        .list("main")
        .map((t) => t.name)
        .filter((n) => ORCHESTRATOR_TOOLS.includes(n)),
    ).toEqual([]);
    app.resolve(ToolCallsToken);
    app.resolve(OrchestratorToken);
    expect(existsSync(piDbPath)).toBe(false);
    await app.dispose();
  });
});

describe("startOrchestrator", () => {
  let dir: string;
  let app: Scope | undefined;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "livespec-orchestrator-"));
  });
  afterEach(async () => {
    await app?.dispose();
    app = undefined;
    await Bun.$`chmod -R u+w ${dir}`.quiet().nothrow();
    await rm(dir, { recursive: true, force: true });
  });

  const compose = (deps: { orchestratorModelGuard?: OrchestratorModelGuard } = {}) =>
    composeApp(
      testAppConfig({ dataDir: dir, storage: { databasePath: join(dir, "livespec.db") } }),
      {
        home: "/home/u",
        env: {},
        input: { argv: [], env: { LIVESPEC_DATA_DIR: dir }, platform: "linux", home: "/home/u" },
        keychain: new InMemoryKeychain(),
        ...deps,
        forge: (c) => ({
          gh: new FakeGhCli(),
          tea: createTeaLogins(c.forge.teaConfigPaths),
          githubScopes: new FakeGithubScopes(),
          giteaProbe: new FakeGiteaProbe(),
          knownTokens: createKnownTokens(),
        }),
      },
    );

  async function addProject(
    scope: Scope,
    model: ModelRef = { agentId: idOf("agent", "pi-ai"), modelId: "local/m-1" },
    name = "api",
  ): Promise<ProjectId> {
    const added = await scope.resolve(ProjectsToken).add({
      repo: { forge: "github", host: "github.com", owner: "acme", name },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: model,
    });
    if (!added.ok) throw new Error(added.error.code);
    return added.value.id;
  }

  async function orchestratorTexts(scope: Scope, projectId: ProjectId) {
    return (
      await scope
        .resolve(StoreToken)
        .selectFrom("orchestrator_chat_messages")
        .select("text")
        .where("project_id", "=", projectId)
        .where("author", "=", "orchestrator")
        .execute()
    ).map((r) => r.text);
  }

  const POOL_MODEL = { agentId: idOf("agent", "pi-ai"), modelId: "local/m-1" };
  const ANTHROPIC_MODEL = { agentId: idOf("agent", "pi-ai"), modelId: "anthropic/claude-opus-5" };

  async function registerLocalPool(scope: Scope): Promise<void> {
    const pools = scope.resolve(ModelPoolsToken);
    expect((await pools.registerProvider(LOCAL_PROVIDER)).ok).toBe(true);
    expect((await pools.addOrchestratorModel("local/m-1")).ok).toBe(true);
  }

  test("App wiring before providers exist", async () => {
    app = await compose({ orchestratorModelGuard: acceptingModelGuard() });
    expect(existsSync(join(dir, "orchestrator.db"))).toBe(true);
    const checked = await app.resolve(OrchestratorModelSourceToken).check(ANTHROPIC_MODEL);
    expect(!checked.ok && checked.error).toEqual(modelUnavailable("not-in-pool"));
    const projectId = await addProject(app, ANTHROPIC_MODEL);
    const posted = await app
      .resolve(OrchestratorToken)
      .postUserMessage({ projectId, text: "add a rate limit", key: "k1" });
    expect(posted.ok).toBe(true);
    expect(await orchestratorTexts(app, projectId)).toEqual([unavailableText("not-in-pool")]);
  });

  test("App wiring uses the orchestrator pool", async () => {
    app = await compose();
    await registerLocalPool(app);
    const pools = app.resolve(ModelPoolsToken);
    expect((await pools.registerProvider(ANTHROPIC)).ok).toBe(true);
    expect((await pools.addOrchestratorModel("anthropic/claude-opus-5")).ok).toBe(true);
    const p1 = await addProject(app, POOL_MODEL, "one");
    const p2 = await addProject(app, ANTHROPIC_MODEL, "two");
    const source = app.resolve(OrchestratorModelSourceToken);
    expect(await source.check(POOL_MODEL)).toEqual({
      ok: true,
      value: { provider: "local", modelId: "m-1" },
    });
    const second = await source.check(ANTHROPIC_MODEL);
    expect(!second.ok && second.error).toEqual(modelUnavailable("no-credential"));
    const service = app.resolve(OrchestratorToken);
    await service.postUserMessage({ projectId: p2, text: "hi", key: "k2" });
    expect(await orchestratorTexts(app, p2)).toEqual([unavailableText("no-credential")]);
    expect(await orchestratorTexts(app, p1)).toEqual([]);
  });

  test("the model source's errors equal the orchestrator's modelUnavailable", async () => {
    app = await compose();
    await registerLocalPool(app);
    const pools = app.resolve(ModelPoolsToken);
    await pools.registerProvider(ANTHROPIC);
    await pools.addOrchestratorModel("anthropic/claude-opus-5");
    const source = app.resolve(OrchestratorModelSourceToken);
    const reasons = {
      "not-in-pool": { agentId: idOf("agent", "pi-ai"), modelId: "local/other" },
      "no-credential": ANTHROPIC_MODEL,
    } as const;
    for (const [reason, ref] of Object.entries(reasons)) {
      const r = await source.check(ref);
      expect(!r.ok && r.error).toEqual(modelUnavailable(reason as "not-in-pool"));
    }
    // A pool model whose provider was removed behind the pool's back reads `unknown-provider`.
    await app
      .resolve(StoreToken)
      .deleteFrom("pool_orchestrator_providers")
      .where("id", "=", "local")
      .execute();
    const gone = await source.check(POOL_MODEL);
    expect(!gone.ok && gone.error).toEqual(modelUnavailable("unknown-provider"));
  });

  test("get_status of an orchestrator binding answers the project status", async () => {
    app = await compose();
    await registerLocalPool(app);
    const projectId = await addProject(app);
    const status = await app
      .resolve(ToolCallsToken)
      .call(orchestratorBinding(projectId), "get_status", {});
    expect(status).toMatchObject({
      outcome: "ok",
      data: { subject: { kind: "project", id: projectId, title: "acme/api" }, units: [] },
    });
  });

  test("Dispose closes the runtime", async () => {
    const scope = await compose();
    await registerLocalPool(scope);
    const projectId = await addProject(scope);
    const bus = scope.resolve(EventBusToken);
    const holder = scope.resolve(OrchestratorRuntimeToken);
    const posted = await scope
      .resolve(OrchestratorToken)
      .postUserMessage({ projectId, text: "hello", key: "k1" });
    expect(posted.ok).toBe(true);
    const wal = join(dir, "orchestrator.db-wal");
    expect(existsSync(wal)).toBe(true);
    await scope.dispose();
    // SQLite removes the WAL file when the last connection to the file closes.
    expect(existsSync(wal)).toBe(false);
    const report = await bus.publish([
      {
        id: idOf("event", "e-merged"),
        type: "change.merged",
        occurredAt: new Date(0),
        projectId,
        payload: { changeId: idOf("change", "c1"), sha: "abc" },
      },
    ]);
    expect(report).toEqual({ delivered: 0, failures: [] });
    await holder.close();
  });
});
