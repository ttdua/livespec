import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testAppConfig } from "@livespec/config/testing";
import { idOf, type ProjectId } from "@livespec/contracts";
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
import { orchestratorMigrations } from "@livespec/orchestrator/server";
import { createTeaLogins } from "@livespec/forge";
import { createTestStore } from "@livespec/store/testing";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  EventBusToken,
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
  "post_chat_message",
  "request_scope_decision",
  "route_message",
  "run_user_command",
];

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

  const compose = () =>
    composeApp(
      testAppConfig({ dataDir: dir, storage: { databasePath: join(dir, "livespec.db") } }),
      {
        home: "/home/u",
        env: {},
        input: { argv: [], env: { LIVESPEC_DATA_DIR: dir }, platform: "linux", home: "/home/u" },
        keychain: new InMemoryKeychain(),
        forge: (c) => ({
          gh: new FakeGhCli(),
          tea: createTeaLogins(c.forge.teaConfigPaths),
          githubScopes: new FakeGithubScopes(),
          giteaProbe: new FakeGiteaProbe(),
          knownTokens: createKnownTokens(),
        }),
      },
    );

  async function addProject(scope: Scope): Promise<ProjectId> {
    const added = await scope.resolve(ProjectsToken).add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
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

  test("App wiring before providers exist", async () => {
    app = await compose();
    expect(existsSync(join(dir, "orchestrator.db"))).toBe(true);
    const projectId = await addProject(app);
    const posted = await app
      .resolve(OrchestratorToken)
      .postUserMessage({ projectId, text: "add a rate limit", key: "k1" });
    expect(posted.ok).toBe(true);
    expect(await orchestratorTexts(app, projectId)).toEqual([unavailableText("no-credential")]);
  });

  test("get_status of an orchestrator binding answers the project status", async () => {
    app = await compose();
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
