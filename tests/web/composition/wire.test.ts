import { describe, expect, test } from "bun:test";
import {
  ManualClock,
  noopLogger,
  InMemoryEventBus,
  noopTracer,
  InMemoryGit,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { idOf, type DomainEvent } from "@livespec/contracts";
import { docsMigrations } from "@livespec/durable-docs";
import { mcpMigrations } from "@livespec/mcp/server";
import { forgeMigrations } from "@livespec/forge";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { inputsMigrations } from "@livespec/inputs";
import { poolsMigrations } from "@livespec/model-pools/server";
import { ScriptedAgentProbe, StaticModelRegistry } from "@livespec/model-pools/fakes";
import { projectsMigrations } from "@livespec/projects";
import { RepoWorkspace, SpecsExport } from "@livespec/repo-git";
import { referencesMigrations } from "@livespec/references/server";
import { fakeItemSource } from "@livespec/references/testing";
import { skillsMigrations } from "@livespec/skills/server";
import { transact } from "@livespec/store";
import { usageMigrations } from "@livespec/usage";
import { ManualScheduler, StaticPriceCatalog, usageRecord } from "@livespec/usage/testing";
import { createTestStore } from "@livespec/store/testing";
import {
  createSentryTracer,
  noopPropagator,
  noopWebTelemetry,
  type DaemonTelemetry,
} from "@livespec/telemetry";
import { createRecordingSentry } from "@livespec/telemetry/testing";
import { dialogsMigrations } from "../../../apps/web/src/lib/features/dialogs/server/drafts.store.ts";
import {
  AccountDirectoryToken,
  AppSettingsToken,
  AttentionSourceToken,
  ClockToken,
  DialogDraftsToken,
  DialogItemSourcesToken,
  DurableDocsToken,
  ForgeConnectionsToken,
  GitToken,
  IdGeneratorToken,
  InputQueueToken,
  McpHandlerToken,
  ModelPoolsToken,
  ProjectsToken,
  ReferenceSearchToken,
  RepoWorkspaceToken,
  RetentionSweepToken,
  RoutingLogToken,
  ScopeCheckToken,
  SessionTokensToken,
  TokenSourceToken,
  ToolCallsToken,
  ToolRegistryToken,
  TracePropagatorToken,
  TracerToken,
  UsagePricesToken,
  UsageReportsToken,
  UsageSettingsToken,
  UsageToken,
  SkillLibraryToken,
  SpecsExportToken,
  WebTelemetryToken,
  type AppDatabase,
  type Store,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";

const MODULES = [
  forgeMigrations,
  projectsMigrations,
  docsMigrations,
  referencesMigrations,
  mcpMigrations,
  inputsMigrations,
  poolsMigrations,
  usageMigrations,
  skillsMigrations,
  dialogsMigrations,
];

describe("wireApp", () => {
  test("container from fakes", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const clock = new ManualClock(new Date(0));
    const bus = new InMemoryEventBus();
    const app = wireApp({
      bus,
      store: ts.db,
      clock,
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
    });
    expect(app.resolve(ClockToken)).toBe(clock);
    app.resolve(AccountDirectoryToken);
    app.resolve(ForgeConnectionsToken);
    app.resolve(TokenSourceToken);
    app.resolve(ScopeCheckToken);
    app.resolve(InputQueueToken);
    app.resolve(RoutingLogToken);
    app.resolve(ReferenceSearchToken);
    app.resolve(DurableDocsToken);
    app.resolve(UsageToken);
    app.resolve(UsageReportsToken);
    app.resolve(UsagePricesToken);
    app.resolve(UsageSettingsToken);
    app.resolve(RetentionSweepToken);
    expect(await app.resolve(SkillLibraryToken).listSkills()).toEqual([]);
    app.resolve(DialogDraftsToken);
    expect(app.resolve(DialogItemSourcesToken).size).toBe(0);
    expect(await app.resolve(AttentionSourceToken).waitingCount(idOf("project", "p"))).toBe(0);
    expect(await app.resolve(ModelPoolsToken).listOrchestrator()).toEqual([]);
    expect(app.resolve(IdGeneratorToken).next("change") as string).toBe("change-1");
    await app.resolve(AppSettingsToken).ensure("/home/u");
    const added = await app.resolve(ProjectsToken).add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
    });
    expect(added.ok).toBe(true);
    expect(bus.published[0]?.type).toBe("project.added");
    await app.dispose();
  });

  test("UI ports from adapters", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const sources = new Map([
      ["fixture", { kind: "fixture", load: async () => null, watch: () => () => undefined }],
    ]);
    const attention = { waitingCount: async () => 3 };
    const app = wireApp({
      bus: new InMemoryEventBus(),
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      dialogItemSources: sources,
      attention,
    });
    expect(app.resolve(DialogItemSourcesToken)).toBe(sources);
    expect(app.resolve(AttentionSourceToken)).toBe(attention);
    await app.dispose();
  });

  test("Usage from fakes", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const clock = new ManualClock(new Date("2026-12-08T00:00:00Z"));
    const app = wireApp({
      bus: new InMemoryEventBus(),
      store: ts.db,
      clock,
      ids: new SequentialIdGenerator(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      logger: noopLogger,
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
      priceCatalog: new StaticPriceCatalog([
        {
          provider: "anthropic",
          modelId: "claude-x",
          rates: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
        },
      ]),
    });
    const projectId = idOf("project", "proj-a");
    const changeId = idOf("change", "c1");
    await app.resolve(UsageToken).record(usageRecord({ projectId, changeId }));
    await transact(ts.db, clock, async (uow) => {
      uow.recordEvent({
        id: idOf("event", "e-merged"),
        type: "change.merged",
        occurredAt: new Date("2026-12-07T00:00:00Z"),
        projectId,
        payload: { changeId },
      } as DomainEvent);
    });
    const q = {
      from: new Date("2026-11-30T00:00:00Z"),
      to: new Date("2026-12-08T00:00:00Z"),
      projectId,
    };
    const workflow = await app.resolve(UsageReportsToken).workflow(q);
    if (!workflow.ok) throw new Error(workflow.error.code);
    expect(workflow.value.costPerMergedChange).not.toBe("none");
    const costs = await app.resolve(UsageReportsToken).costs({ ...q, groupBy: "change" });
    if (!costs.ok) throw new Error(costs.error.code);
    expect(costs.value.rows.map((r) => r.key)).toEqual(["c1"]);
    expect(costs.value.total.cost).toEqual({ status: "priced", nanoUsd: 20_000 });
    await app.dispose();
  });

  test("Retention sweep stops on dispose", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const scheduler = new ManualScheduler();
    const order: string[] = [];
    const destroy = ts.db.destroy.bind(ts.db);
    ts.db.destroy = async () => {
      order.push("store");
      await destroy();
    };
    const app = wireApp({
      bus: new InMemoryEventBus(),
      store: ts.db,
      clock: new ManualClock(new Date("2026-12-08T00:00:00Z")),
      ids: new SequentialIdGenerator(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      logger: noopLogger,
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
      priceCatalog: new StaticPriceCatalog([]),
      scheduler,
    });
    const sweep = app.resolve(RetentionSweepToken);
    const stop = sweep.stop.bind(sweep);
    sweep.stop = async () => {
      order.push("stop");
      await stop();
    };
    sweep.start();
    await sweep.settled();
    expect(scheduler.pending()).toBe(1);
    await app.dispose();
    expect(scheduler.pending()).toBe(0);
    expect(order).toEqual(["stop", "store"]);
  });

  test("Input queue from fakes", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const bus = new InMemoryEventBus();
    const app = wireApp({
      bus,
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    });
    const queued = await app.resolve(InputQueueToken).enqueue({
      projectId: "p-1",
      sessionId: "s-1",
      class: "answer",
      text: "yes",
      idempotencyKey: "chat:m-1",
    });
    if (!queued.ok) throw new Error(queued.error.code);
    const event = bus.published.find((e) => e.type === "input.queued");
    expect(event?.payload).toMatchObject({ inputId: queued.value.input.id });
    await app.dispose();
  });

  test("wired item sources feed the index", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const clock = new ManualClock(new Date(0));
    const app = wireApp({
      bus: new InMemoryEventBus(),
      store: ts.db,
      clock,
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
      referenceSources: [
        fakeItemSource("fake", {
          "change.created": () => [
            {
              op: "upsert",
              item: {
                kind: "change",
                id: "c1",
                version: 1,
                title: "Per-IP cap",
                path: "",
                text: "",
                state: "open",
                open: true,
                updatedAt: new Date(0),
              },
            },
          ],
        }),
      ],
    });
    const projectId = idOf("project", "p1");
    const event: DomainEvent = {
      id: idOf("event", "e1"),
      type: "change.created",
      occurredAt: new Date(0),
      projectId,
      payload: { changeId: idOf("change", "c1"), name: "n" },
    };
    await transact(ts.db, clock, async (uow) => {
      uow.recordEvent(event);
    });
    const found = await app.resolve(ReferenceSearchToken).search(projectId, "per-ip");
    expect(found.map((r) => r.id)).toEqual(["c1"]);
    await app.dispose();
  });

  test("repo workspace resolves once from the bound git", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const git = new InMemoryGit();
    const app = wireApp({
      bus: new InMemoryEventBus(),
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
      git,
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
    });
    const workspace = app.resolve(RepoWorkspaceToken);
    expect(workspace).toBeInstanceOf(RepoWorkspace);
    expect(app.resolve(RepoWorkspaceToken)).toBe(workspace);
    expect(app.resolve(GitToken)).toBe(git);
    await app.dispose();
  });

  test("export resolves from the app container", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const app = wireApp({
      bus: new InMemoryEventBus(),
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
    });
    const specsExport = app.resolve(SpecsExportToken);
    expect(specsExport).toBeInstanceOf(SpecsExport);
    expect(app.resolve(SpecsExportToken)).toBe(specsExport);
    await app.dispose();
  });

  test("store is closed last", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const order: string[] = [];
    const destroy = ts.db.destroy.bind(ts.db);
    ts.db.destroy = async () => {
      order.push("store");
      await destroy();
    };
    const app = wireApp({
      bus: new InMemoryEventBus(),
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: { ...noopLogger, close: () => void order.push("logger") },
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
    });
    await app.dispose();
    expect(order).toEqual(["logger", "store"]);
    await expect(ts.db.selectFrom("store_effects").selectAll().execute()).rejects.toThrow();
  });

  test("token cache and known tokens are cleared on dispose", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const forge = fakeForgeAdapters();
    forge.gh.setToken("github.com", "bob", "ghp_X");
    const app = wireApp({
      bus: new InMemoryEventBus(),
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
      forge,
      git: new InMemoryGit(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
    });
    const conn = {
      ref: "github:github.com:bob",
      forge: "github",
      host: "github.com",
      user: "bob",
      connectedAt: new Date(0),
    } as const;
    await app.resolve(TokenSourceToken).token(conn);
    expect(forge.knownTokens.list()).toEqual(["ghp_X"]);
    await app.dispose();
    expect(forge.knownTokens.list()).toEqual([]);
  });
});

describe("wireApp telemetry", () => {
  const fakeTelemetry = (order: string[]): DaemonTelemetry => {
    const api = createRecordingSentry();
    return {
      api,
      tracer: createSentryTracer(api),
      web: { ...noopWebTelemetry, enabled: true },
      propagator: { inject: () => ({ "sentry-trace": "x" }) },
      close: async () => void order.push("telemetry"),
    };
  };

  test("telemetry is closed after the logger and before the store", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const order: string[] = [];
    const destroy = ts.db.destroy.bind(ts.db);
    ts.db.destroy = async () => {
      order.push("store");
      await destroy();
    };
    const telemetry = fakeTelemetry(order);
    const app = wireApp({
      bus: new InMemoryEventBus(),
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: { ...noopLogger, close: () => void order.push("logger") },
      tracer: noopTracer,
      telemetry,
    });
    expect(app.resolve(TracerToken)).toBe(telemetry.tracer);
    expect(app.resolve(WebTelemetryToken)).toBe(telemetry.web);
    expect(app.resolve(TracePropagatorToken)).toBe(telemetry.propagator);
    await app.dispose();
    expect(order).toEqual(["logger", "telemetry", "store"]);
  });

  test("without telemetry the web telemetry and propagator are no-ops", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const app = wireApp({
      bus: new InMemoryEventBus(),
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
    });
    expect(app.resolve(TracerToken)).toBe(noopTracer);
    expect(app.resolve(WebTelemetryToken)).toBe(noopWebTelemetry);
    expect(app.resolve(TracePropagatorToken)).toBe(noopPropagator);
    await app.dispose();
  });
});

describe("wireApp MCP bindings", () => {
  const mainBinding = {
    sessionId: idOf("session", "s1"),
    projectId: idOf("project", "p1"),
    subject: { kind: "change", id: idOf("change", "c1") },
    role: "main",
    taskId: "t1",
  } as const;
  const wire = (db: Store) =>
    wireApp({
      bus: new InMemoryEventBus(),
      store: db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      logger: noopLogger,
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
    });
  const auditCount = async (db: Store) =>
    Number(
      (
        await db
          .selectFrom("mcp_tool_calls")
          .select((e) => e.fn.countAll().as("n"))
          .executeTakeFirstOrThrow()
      ).n,
    );

  test("the four tokens resolve", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const app = wire(ts.db);
    app.resolve(ToolRegistryToken);
    app.resolve(SessionTokensToken);
    app.resolve(ToolCallsToken);
    expect(typeof app.resolve(McpHandlerToken)).toBe("function");
    await app.dispose();
  });
  test("Shared read tools are registered", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const app = wire(ts.db);
    const names = app
      .resolve(ToolRegistryToken)
      .list("verifier")
      .map((t) => t.name);
    expect(names).toEqual(["get_status", "read_forge", "read_item", "search_project"]);
    await app.dispose();
  });
  test("Unwired status reader answers unavailable", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const app = wire(ts.db);
    const r = await app.resolve(ToolCallsToken).call(mainBinding, "get_status", {});
    expect(r).toMatchObject({ outcome: "failed", code: "unavailable" });
    expect(await auditCount(ts.db)).toBe(1);
    await app.dispose();
  });
  test("Unwired project forge answers unavailable", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const app = wire(ts.db);
    const r = await app
      .resolve(ToolCallsToken)
      .call(mainBinding, "read_forge", { item: "issue", number: 1 });
    expect(r).toMatchObject({ outcome: "failed", code: "unavailable" });
    expect(await auditCount(ts.db)).toBe(1);
    await app.dispose();
  });
});
