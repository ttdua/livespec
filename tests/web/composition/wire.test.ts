import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyFakes } from "./verify-fakes.ts";
import {
  answerReview,
  approvable,
  BRIEF,
  issueSource,
  REPO as SHAPING_REPO,
  reviewOf,
  setup as setupApp,
} from "./support/app-setup.ts";
import {
  ManualClock,
  noopLogger,
  InMemoryEventBus,
  InMemoryForge,
  noopTracer,
  InMemoryGit,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import {
  domainError,
  err,
  idOf,
  ok,
  type DomainEvent,
  type Span,
  type SpanAttributes,
  type Tracer,
  type VerifyPort,
} from "@livespec/contracts";
import { recordingLogger, recordingTracer } from "@livespec/mcp/testing";
import { docsMigrations } from "@livespec/durable-docs";
import { mcpLibraryMigrations } from "@livespec/mcp-library/server";
import { mcpMigrations } from "@livespec/mcp/server";
import { forgeMigrations } from "@livespec/forge";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { inputsMigrations } from "@livespec/inputs";
import { decidersMigrations } from "@livespec/decider-system-one/server";
import { poolsMigrations } from "@livespec/model-pools/server";
import { ScriptedAgentProbe, StaticModelRegistry } from "@livespec/model-pools/fakes";
import { projectsMigrations } from "@livespec/projects";
import { RepoWorkspace, SpecsExport, verifyMigrations } from "@livespec/repo-git";
import { referencesMigrations } from "@livespec/references/server";
import { fakeItemSource } from "@livespec/references/testing";
import { changesMigrations } from "@livespec/changes";
import { shippingMigrations } from "@livespec/shipping";
import { shapingsMigrations } from "@livespec/shapings";
import { failOn } from "@livespec/shapings/testing";
import { openStore } from "@livespec/store";
import { requestsMigrations } from "@livespec/requests";
import { unitsMigrations } from "@livespec/units";
import { reviewsMigrations } from "@livespec/reviews";
import { scoutsMigrations } from "@livespec/scouts";
import { fixLoopMigrations } from "@livespec/fix-loop";
import { FakeMainSessions } from "@livespec/changes/fakes";
import { installBundledPacks, packsMigrations } from "@livespec/packs";
import { InMemoryHolderSource } from "@livespec/packs/fakes";
import { file, skillMd } from "@livespec/skills/testing";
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
  EffectDispatcherToken,
  OutboxRetentionToken,
  McpOriginToken,
  ShapingsToken,
  ClockToken,
  DialogDraftsToken,
  DeciderListToken,
  DeciderStoreToken,
  TuningServiceToken,
  DialogItemSourcesToken,
  DurableDocsToken,
  ForgeConnectionsToken,
  GitToken,
  IdGeneratorToken,
  InputQueueToken,
  McpHandlerToken,
  McpLibraryToken,
  ModelPoolsToken,
  PacksToken,
  ChangesToken,
  ProjectsToken,
  ReferenceSearchToken,
  ForgeItemsToken,
  RepoWorkspaceToken,
  RetentionSweepToken,
  RoutingLogToken,
  ScopeCheckToken,
  SessionTokensToken,
  TokenSourceToken,
  ToolCallsToken,
  ToolRegistryToken,
  RequestsToken,
  SessionPoolToken,
  ScoutsToken,
  ShapingSessionsToken,
  StoreToken,
  TracePropagatorToken,
  TracerToken,
  UsagePricesToken,
  UsageReportsToken,
  UsageSettingsToken,
  UsageToken,
  VerifyRunnerToken,
  SkillLibraryToken,
  SpecInitToken,
  PoolsStampsToken,
  BoardToken,
  ChatServiceToken,
  ChatVersionsToken,
  SpecsExportToken,
  WebTelemetryToken,
  type AppDatabase,
  type Store,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { unavailableSpecInit } from "../../../apps/web/src/lib/features/settings/server/spec-init.ts";
import type { SpecInit } from "../../../apps/web/src/lib/features/settings/server/spec-init.ts";
import { startTuning } from "../../../apps/web/src/lib/server/composition/wire-deciders.ts";
import {
  startEffects,
  wireApp,
  type AppAdapters,
} from "../../../apps/web/src/lib/server/composition/wire.ts";
import { MAIN_AGENT_TOOLS, SHAPING_AGENT_TOOLS, unavailableStatusReader } from "@livespec/mcp";
import { startScouts } from "../../../apps/web/src/lib/server/composition/wire-scouts.ts";
import { sqliteInputsRepositories } from "@livespec/inputs";
import { sessionsMigrations } from "@livespec/session-pool";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import {
  createWorld,
  MODEL_ID,
  changeWorktreeOf,
  ScriptedAcpSessions,
  seedProject,
  shapingSessionsOf,
  until,
  wireSessions,
} from "../support/sessions.ts";

const unused = (): never => {
  throw new Error("unused");
};

const MODULES = [
  forgeMigrations,
  projectsMigrations,
  docsMigrations,
  referencesMigrations,
  mcpMigrations,
  inputsMigrations,
  poolsMigrations,
  decidersMigrations,
  usageMigrations,
  skillsMigrations,
  packsMigrations,
  mcpLibraryMigrations,
  dialogsMigrations,
  changesMigrations,
  sessionsMigrations,
  shapingsMigrations,
  requestsMigrations,
  unitsMigrations,
  reviewsMigrations,
  scoutsMigrations,
  fixLoopMigrations,
  shippingMigrations,
];

describe("wireApp", () => {
  test("resolves one pools stamps instance from the app scope", async () => {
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
      ...verifyFakes(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
    });
    const stamps = app.resolve(PoolsStampsToken);
    expect(stamps.stamp("worker")).toEndWith(".0");
    expect(app.resolve(PoolsStampsToken)).toBe(stamps);
    await app.dispose();
  });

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
      ...verifyFakes(),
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
    app.resolve(ForgeItemsToken);
    app.resolve(DurableDocsToken);
    app.resolve(UsageToken);
    app.resolve(UsageReportsToken);
    app.resolve(UsagePricesToken);
    app.resolve(UsageSettingsToken);
    app.resolve(RetentionSweepToken);
    expect(await app.resolve(SkillLibraryToken).listSkills()).toEqual([]);
    expect(await app.resolve(McpLibraryToken).listServers()).toEqual([]);
    app.resolve(DialogDraftsToken);
    expect([...app.resolve(DialogItemSourcesToken).keys()].toSorted()).toEqual([
      "change",
      "chat",
      "request",
      "session",
      "shaping",
      "spec-capability",
      "spec-constraints",
      "spec-decision",
      "spec-product",
      "spec-requirement",
      "spec-term",
      "timeline-step",
    ]);
    expect(await app.resolve(AttentionSourceToken).waitingCount(idOf("project", "p"))).toBe(0);
    expect(await app.resolve(ModelPoolsToken).listOrchestrator()).toEqual([]);
    const changeId: string = app.resolve(IdGeneratorToken).next("change");
    expect(changeId).toBe("change-1");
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

  test("decider list starts empty and seeds the effort parameters", async () => {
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
      ...verifyFakes(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    });
    expect(await app.resolve(DeciderListToken).listDeciders()).toEqual({
      entries: [],
      strategy: "ordered",
    });
    const store = app.resolve(DeciderStoreToken);
    await store.seed();
    for (const mode of ["budget", "standard", "premium"] as const) {
      expect((await store.getParameters(mode))?.mode).toBe(mode);
    }
    await app.dispose();
  });

  test("decider entries read their key from the injected environment", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const seen: Array<string | null> = [];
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
      env: { SYSTEM_ONE_TEST_KEY: "key-from-deps-env" },
      systemOneTransport: {
        fetch: async (_url, init) => {
          seen.push(new Headers(init.headers).get("authorization"));
          return new Response("{}", { status: 500 });
        },
      },
    });
    const list = app.resolve(DeciderListToken);
    const added = await list.addEntry({
      id: "e1",
      url: "https://decider.example.test/v1",
      model: "m",
      keyEnv: "SYSTEM_ONE_TEST_KEY",
      timeoutMs: 1000,
    });
    expect(added.ok).toBe(true);
    await list.decideEffort(
      {
        requestId: "r",
        sessionId: idOf("session", "s1"),
        currentEffort: "low",
        offeredEfforts: ["low", "high"],
        context: "",
      },
      {
        projectId: idOf("project", "p"),
        mode: "standard",
        riskSignals: [],
        supportedEfforts: ["low", "high"],
        sessionKind: "main",
        breaksCache: false,
        triggers: [{ kind: "phase", id: "m-1", text: "" }],
        current: "low",
        highest: "high",
      },
    );
    expect(seen).toEqual(["Bearer key-from-deps-env"]);
    await app.dispose();
  });

  test("MCP library without adapters resolves no variable", async () => {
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
      ...verifyFakes(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    });
    await app.resolve(AppSettingsToken).ensure("/home/u");
    const added = await app.resolve(ProjectsToken).add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
    });
    if (!added.ok) throw new Error("project not added");
    const projectId = added.value.id;
    const library = app.resolve(McpLibraryToken);
    await library.addServer({
      name: "docs",
      transport: { kind: "stdio", command: "/usr/local/bin/docs-mcp", args: [] },
      variables: ["DOCS_TOKEN"],
    });
    await library.optIn(projectId, "docs");
    const planned = await library.planSession({
      projectId: projectId,
      agentId: idOf("agent", "pi"),
      role: "main",
      baseTools: [],
    });
    expect(planned.ok && planned.value.mcpServers).toEqual([]);
    expect(planned.ok && planned.value.skipped).toEqual([
      { name: "docs", reason: "missing-variable", variables: ["DOCS_TOKEN"] },
    ]);
    await app.dispose();
  });

  test("a holder source of the wiring refuses the removal", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const holders = new InMemoryHolderSource();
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
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
      holderSources: [holders],
    });
    await app.resolve(AppSettingsToken).ensure("/home/u");
    const projects = app.resolve(ProjectsToken);
    const added = await projects.add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
    });
    if (!added.ok) throw new Error(added.error.code);
    holders.add(added.value.id, { kind: "shaping", id: "s1", title: "Spike" });

    const removed = await projects.remove(added.value.id);

    expect(!removed.ok && removed.error.code).toBe("project-held");
    expect(!removed.ok && removed.error.details?.holders).toEqual([
      { kind: "shaping", id: "s1", title: "Spike" },
    ]);
    await app.dispose();
  });

  test("workflow packs: bundled pack, guard and pack skills", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const holders = new InMemoryHolderSource();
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
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
      holderSources: [holders],
    });
    await app.resolve(AppSettingsToken).ensure("/home/u");
    const packs = app.resolve(PacksToken);
    await installBundledPacks(packs);
    const projects = app.resolve(ProjectsToken);
    const added = await projects.add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
    });
    if (!added.ok) throw new Error(added.error.code);
    const projectId = added.value.id;

    const pin = await packs.resolvePin(projectId);
    if (!pin.ok) throw new Error(pin.error.code);
    expect([pin.value.packId, pin.value.number]).toEqual(["agent-skills", 1]);

    const prepared = await app.resolve(SkillLibraryToken).prepareSession({
      sessionId: idOf("session", "s1"),
      projectId,
      agentId: idOf("agent", "pi"),
      role: "main",
      delivery: "inline",
      pack: { versionId: pin.value.versionId, phaseId: "define" },
    });
    if (!prepared.ok) throw new Error(prepared.error.code);
    expect(prepared.value.record.items[0]?.name).toBe("spec-driven-development");

    const manifest = `name: other
phases:
  - id: build
    kind: build
    gate: self
    checks: []
    skills:
      main:
        required: [a]
        optional: []
    subagents: []
    fragments: {}
loops: {}
limits: {}
`;
    const second = await packs.install({
      source: { kind: "git", url: "https://example.test/o.git", ref: "main" },
      snapshot: {
        revision: "r1",
        files: [file("manifest.yaml", manifest), file("skills/a/SKILL.md", skillMd("a"))],
      },
    });
    expect(second.ok).toBe(true);

    holders.add(projectId, { kind: "change", id: "c1", title: "Per-IP cap" });
    const refused = await projects.changeSettings(projectId, 1, { workflowPack: "other" });
    expect(!refused.ok && refused.error.code).toBe("pack-switch-refused");
    await app.dispose();
  });

  test("settings seams from adapters", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const calls: string[] = [];
    const specInit: SpecInit = {
      state: async () => ({ available: true, openChange: null }),
      start: unused,
    };
    const holders = new InMemoryHolderSource();
    holders.add(idOf("project", "p1"), { kind: "change", id: "c1", title: "Held" });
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
      specInit,
      holderSources: [holders],
      decorateSettingsServices: {
        skills: (s) => ({
          ...s,
          listSkills: () => {
            calls.push("skills");
            return s.listSkills();
          },
        }),
        mcp: (s) => ({
          ...s,
          listServers: (p) => {
            calls.push("mcp");
            return s.listServers(p);
          },
        }),
        packs: (s) => ({
          ...s,
          list: (p) => {
            calls.push("packs");
            return s.list(p);
          },
        }),
        projects: (s) => ({
          ...s,
          list: () => {
            calls.push("projects");
            return s.list();
          },
        }),
      },
    });
    expect(app.resolve(SpecInitToken)).toBe(specInit);
    await app.resolve(SkillLibraryToken).listSkills();
    await app.resolve(McpLibraryToken).listServers();
    expect((await app.resolve(PacksToken).list(idOf("project", "p1"))).holders).toHaveLength(1);
    await app.resolve(ProjectsToken).list();
    expect(calls).toEqual(["skills", "mcp", "packs", "projects"]);
    await app.dispose();
  });

  test("startup reads failed effects from the store, not through the failedEffects decorator", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const calls: string[] = [];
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
      decorateSettingsServices: {
        failedEffects: (s) => ({
          ...s,
          list: () => {
            calls.push("failedEffects");
            return s.list();
          },
        }),
      },
    });
    await startEffects(app);
    expect(calls).toEqual([]);
    await app.dispose();
  });

  test("without settings adapters the unavailable spec init and the plain services are bound", async () => {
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
      ...verifyFakes(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    });
    expect(app.resolve(SpecInitToken)).toBe(unavailableSpecInit);
    expect(await app.resolve(SkillLibraryToken).listSkills()).toEqual([]);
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
      ...verifyFakes(),
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      dialogItemSources: sources,
      attention,
    });
    const merged = app.resolve(DialogItemSourcesToken);
    expect(merged.get("fixture")).toBe(sources.get("fixture"));
    expect(merged.size).toBe(sources.size + 12);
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
      ...verifyFakes(),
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
        payload: { changeId, sha: "abc123" },
      } satisfies DomainEvent);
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
      ...verifyFakes(),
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
      ...verifyFakes(),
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
      ...verifyFakes(),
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
      ...verifyFakes(),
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
      ...verifyFakes(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
    });
    const specsExport = app.resolve(SpecsExportToken);
    expect(specsExport).toBeInstanceOf(SpecsExport);
    expect(app.resolve(SpecsExportToken)).toBe(specsExport);
    await app.dispose();
  });

  test("resolves the board service from the app scope", async () => {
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
      ...verifyFakes(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
    });
    const board = app.resolve(BoardToken);
    expect(typeof board.read).toBe("function");
    expect(app.resolve(BoardToken)).toBe(board);
    await app.dispose();
  });

  test("Chat services resolve", async () => {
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
      ...verifyFakes(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
    });
    const chat = app.resolve(ChatServiceToken);
    const versions = app.resolve(ChatVersionsToken);
    expect(typeof chat.messages).toBe("function");
    expect(app.resolve(ChatVersionsToken)).toBe(versions);
    const project = idOf("project", "p1");
    const post = () =>
      bus.publish([
        {
          id: idOf("event", "e1"),
          type: "chat.message-posted",
          occurredAt: new Date(0),
          projectId: project,
          payload: { messageId: "msg-1", author: "user" },
        },
      ]);
    await post();
    expect(versions.current(project).latest).toBe(1);
    await app.dispose();
    await post();
    expect(versions.current(project).latest).toBe(1);
  });

  test("decorateChatService and decorateReferenceSearch wrap their services", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    let wrappedChat = false;
    let wrappedSearch = false;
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
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
      decorateChatService: (s) => {
        wrappedChat = true;
        return s;
      },
      decorateReferenceSearch: (s) => {
        wrappedSearch = true;
        return s;
      },
    });
    app.resolve(ChatServiceToken);
    expect([wrappedChat, wrappedSearch]).toEqual([true, true]);
    await app.dispose();
  });

  test("decorateBoardService wraps the board service", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const wrapped = {
      read: async () => ({ version: "x", changes: [], shapings: [] }),
      version: async () => "x",
    };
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
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
      decorateBoardService: () => wrapped,
    });
    expect(app.resolve(BoardToken)).toBe(wrapped);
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
      ...verifyFakes(),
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
      ...verifyFakes(),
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
      ...verifyFakes(),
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
      ...verifyFakes(),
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
  const wire = (db: Store, extra: Partial<AppAdapters> = {}) =>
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
      ...verifyFakes(),
      ...extra,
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
  test("Status without a passed reader", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const app = wire(ts.db);
    const r = await app.resolve(ToolCallsToken).call(mainBinding, "get_status", {});
    expect(r).toMatchObject({ outcome: "failed", code: "not-found" });
    await app.dispose();
  });
  test("Unwired status reader answers unavailable", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const app = wire(ts.db, { statusReader: unavailableStatusReader });
    const r = await app.resolve(ToolCallsToken).call(mainBinding, "get_status", {});
    expect(r).toMatchObject({ outcome: "failed", code: "unavailable" });
    expect(await auditCount(ts.db)).toBe(1);
    await app.dispose();
  });
  const REPO = { host: "github.com", owner: "acme", name: "api" };
  const addProject = async (app: ReturnType<typeof wire>, connection: string) => {
    await app.resolve(AppSettingsToken).ensure("/home/u");
    const added = await app.resolve(ProjectsToken).add({
      repo: { forge: "github", ...REPO },
      integrationBranch: "main",
      connection,
      orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
    });
    if (!added.ok) throw new Error(added.error.code);
    return added.value.id;
  };
  const wireDefaultForge = (db: Store) => {
    const gh = fakeForgeAdapters();
    const forge = new InMemoryForge({ marker: "<!-- m -->", clock: new ManualClock(new Date(0)) });
    forge.addRepository({ repo: REPO, defaultBranch: "main", private: false });
    const app = wireApp({
      bus: new InMemoryEventBus(),
      store: db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      logger: noopLogger,
      tracer: noopTracer,
      forge: gh,
      forgeFactories: {
        github: { forConnection: () => ok(forge) },
        gitea: { forConnection: () => ok(forge) },
      },
      git: new InMemoryGit(),
      ...verifyFakes(),
    });
    return { app, gh, forge };
  };

  test("Default project forge reads the connected project's issue", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const { app, gh, forge } = wireDefaultForge(ts.db);
    const created = await forge.createIssue(REPO, { title: "Cap per IP", body: "b" });
    if (!created.ok) throw new Error("fixture issue");
    gh.gh.setAccounts([{ host: "github.com", user: "octo" }]);
    const connected = await app.resolve(ForgeConnectionsToken).connect("github:github.com:octo");
    if (!connected.ok) throw new Error(connected.error.code);
    const projectId = await addProject(app, "github:github.com:octo");
    const r = await app
      .resolve(ToolCallsToken)
      .call({ ...mainBinding, projectId }, "read_forge", { item: "issue", number: 1 });
    expect(r).toMatchObject({ outcome: "ok" });
    expect(JSON.stringify(r)).toContain('"number":1');
    await app.dispose();
  });
  test("Unwired project forge answers unavailable", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const app = wire(ts.db);
    const projectId = await addProject(app, "github:github.com:gone");
    const r = await app
      .resolve(ToolCallsToken)
      .call({ ...mainBinding, projectId }, "read_forge", { item: "issue", number: 1 });
    expect(r).toMatchObject({ outcome: "failed", code: "unavailable" });
    expect(JSON.stringify(r)).toContain("github:github.com:gone");
    expect(await auditCount(ts.db)).toBe(1);
    await app.dispose();
  });
});

describe("wireApp verify runner", () => {
  const CHANGE_DIR = "/p/acme/app/.worktrees/add-login";
  const wireVerify = async () => {
    const ts = await createTestStore<AppDatabase>({ modules: [...MODULES, verifyMigrations] });
    const fakes = verifyFakes();
    fakes.verify.addDirectory(CHANGE_DIR);
    fakes.verify.define("bun test", { exitCode: 0, output: "ok", durationMs: 5 });
    const app = wireApp({
      bus: new InMemoryEventBus(),
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      ...fakes,
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    });
    return { app, ts };
  };

  test("Runner resolves from the app container", async () => {
    const { app } = await wireVerify();
    expect(app.resolve(VerifyRunnerToken)).toBe(app.resolve(VerifyRunnerToken));
    await app.dispose();
  });

  test("Scope disposal stops the runner", async () => {
    const ts = await createTestStore<AppDatabase>({ modules: [...MODULES, verifyMigrations] });
    const bus = new InMemoryEventBus();
    const abortAware: VerifyPort = {
      run: (req) =>
        new Promise((resolve) => {
          req.signal?.addEventListener("abort", () =>
            resolve({ kind: "cannot-run", reason: "cancelled", durationMs: 0, outputTail: "" }),
          );
        }),
    };
    const app = wireApp({
      bus,
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      ...verifyFakes(),
      verify: abortAware,
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    });
    const started = await app.resolve(VerifyRunnerToken).start({
      projectId: idOf("project", "p1"),
      changeId: idOf("change", "c1"),
      target: {
        kind: "change",
        ref: { root: "/p", owner: "acme", repo: "app", change: "add-login" },
      },
      command: "bun test",
      timeoutMs: 60_000,
    });
    expect(started.ok).toBe(true);
    await app.dispose();
    const outcomes = bus.published.flatMap((e) =>
      e.type === "verify.finished" ? [e.payload.outcome] : [],
    );
    expect(outcomes).toEqual(["cannot-run"]);
  });

  test("finished run queues a real signal Input", async () => {
    const { app, ts } = await wireVerify();
    const sessionId = idOf("session", "s1");
    const started = await app.resolve(VerifyRunnerToken).start({
      projectId: idOf("project", "p1"),
      changeId: idOf("change", "c1"),
      sessionId,
      target: {
        kind: "change",
        ref: { root: "/p", owner: "acme", repo: "app", change: "add-login" },
      },
      command: "bun test",
      timeoutMs: 5000,
    });
    if (!started.ok) throw new Error(started.error.message);
    await app.resolve(VerifyRunnerToken).wait(started.value.id);
    const rows = await ts.db.selectFrom("inputs").selectAll().execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.class).toBe("signal");
    expect(rows[0]?.session_id).toBe(sessionId);
    expect(rows[0]?.idempotency_key).toBe(`verify:${started.value.id}`);
    await app.dispose();
  });
});

describe("wireApp pack switch on real SQLite", () => {
  const manifestOf = (name: string) => `name: ${name}
phases:
  - id: build
    kind: build
    gate: self
    checks: []
    skills:
      main:
        required: [a]
        optional: []
    subagents: []
    fragments: {}
loops: {}
limits: {}
`;
  const setupSwitch = async () => {
    const ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const bus = new InMemoryEventBus();
    const holders = new InMemoryHolderSource();
    const app = wireApp({
      bus,
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      ...verifyFakes(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
      holderSources: [holders],
    });
    await app.resolve(AppSettingsToken).ensure("/home/u");
    const packs = app.resolve(PacksToken);
    await installBundledPacks(packs);
    const installed = await packs.install({
      source: { kind: "git", url: "https://example.test/o.git", ref: "main" },
      snapshot: {
        revision: "r1",
        files: [
          file("manifest.yaml", manifestOf("other")),
          file("skills/a/SKILL.md", skillMd("a")),
        ],
      },
    });
    if (!installed.ok) throw new Error(installed.error.code);
    const projects = app.resolve(ProjectsToken);
    const added = await projects.add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
    });
    if (!added.ok) throw new Error(added.error.code);
    return { ts, app, bus, holders, projects, id: added.value.id };
  };
  const published = (bus: InMemoryEventBus) =>
    bus.published.filter((e) => e.type === "project.settings-changed").length;

  test("an allowed switch is stored and published", async () => {
    const { ts, app, bus, projects, id } = await setupSwitch();
    await using _ts = ts;
    const r = await projects.changeSettings(id, 1, { workflowPack: "other" });
    if (!r.ok) throw new Error(r.error.code);
    expect(r.value.settings.version).toBe(2);
    expect(r.value.settings.value.workflowPack).toBe("other");
    expect(published(bus)).toBe(1);
    await app.dispose();
  }, 3000);

  test("an uninstalled pack is refused and nothing is stored", async () => {
    const { ts, app, bus, projects, id } = await setupSwitch();
    await using _ts = ts;
    const r = await projects.changeSettings(id, 1, { workflowPack: "ghost" });
    expect(!r.ok && r.error.code).toBe("pack-not-installed");
    const h = await projects.history(id);
    expect(h.ok && h.value).toHaveLength(1);
    expect(published(bus)).toBe(0);
    await app.dispose();
  }, 3000);

  test("a holder refusal stores nothing", async () => {
    const { ts, app, bus, holders, projects, id } = await setupSwitch();
    await using _ts = ts;
    holders.add(id, { kind: "change", id: "c1" });
    const r = await projects.changeSettings(id, 1, { workflowPack: "other" });
    expect(!r.ok && r.error.code).toBe("pack-switch-refused");
    expect(published(bus)).toBe(0);
    await app.dispose();
  }, 3000);

  test("Refused switch keeps the pack: the refusal names the holder and the pack is unchanged", async () => {
    const { ts, app, holders, projects, id } = await setupSwitch();
    await using _ts = ts;
    // The switch was prepared (version 1) before the holder appeared.
    holders.add(id, { kind: "change", id: "c1", title: "Rate limit" });
    const r = await projects.changeSettings(id, 1, { workflowPack: "other" });
    expect(!r.ok && r.error.code).toBe("pack-switch-refused");
    expect(!r.ok && r.error.message).toContain("Rate limit");
    const listed = await app.resolve(PacksToken).list(id);
    expect(listed.holders).toEqual([{ kind: "change", id: "c1", title: "Rate limit" }]);
    const after = await projects.get(id);
    expect(after.ok && after.value.settings.value.workflowPack).toBe("agent-skills");
    expect(after.ok && after.value.settings.version).toBe(1);
    await app.dispose();
  }, 3000);

  test("a stale version conflicts before the guard", async () => {
    const { ts, app, holders, projects, id } = await setupSwitch();
    await using _ts = ts;
    const first = await projects.changeSettings(id, 1, { mode: "premium" });
    expect(first.ok).toBe(true);
    holders.add(id, { kind: "change", id: "c1" });
    const r = await projects.changeSettings(id, 1, { workflowPack: "other" });
    expect(!r.ok && r.error.code).toBe("settings-conflict");
    await app.dispose();
  }, 3000);
});

describe("wireApp changes", () => {
  const setup = async () => {
    const ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const sessions = new FakeMainSessions();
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
      agentProbe: new ScriptedAgentProbe({}),
      modelRegistry: new StaticModelRegistry([]),
      mainSessions: sessions,
    });
    await app.resolve(AppSettingsToken).ensure("/home/u");
    await installBundledPacks(app.resolve(PacksToken));
    const added = await app.resolve(ProjectsToken).add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
    });
    if (!added.ok) throw new Error(added.error.code);
    const projectId = added.value.id;
    const changes = app.resolve(ChangesToken);
    const created = await changes.create(
      { projectId, base: "per-ip-cap", context: { summary: "Cap per IP" } },
      "user",
    );
    if (!created.ok) throw new Error(created.error.code);
    const started = await changes.start(created.value.id, "user");
    if (!started.ok) throw new Error(started.error.code);
    return { ts, app, projectId, changeId: created.value.id };
  };

  test("Started change holds the project's pack", async () => {
    const { ts, app, projectId, changeId } = await setup();
    await using _ts = ts;
    const projects = app.resolve(ProjectsToken);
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
    const refused = await projects.changeSettings(projectId, 1, { workflowPack: "other" });
    expect(!refused.ok && refused.error.code).toBe("pack-switch-refused");
    expect(JSON.stringify(!refused.ok && refused.error)).toContain(changeId);
    const listed = await packs.list(projectId);
    expect(JSON.stringify(listed)).toContain(changeId);
    await app.dispose();
  }, 5000);

  test("Start enqueues the context Input through the Input queue", async () => {
    const { ts, app, changeId } = await setup();
    await using _ts = ts;
    const change = await app.resolve(ChangesToken).get(changeId);
    if (!change.ok || change.value.state.stage !== "started") throw new Error("not started");
    const sessionId = await app.resolve(ChangesToken).mainSession(changeId);
    if (sessionId === undefined) throw new Error("no session");
    // Start also sends the first phase entry (no trigger, so it stays on the queue, D6).
    const inputs = (await app.resolve(InputQueueToken).list({ sessionId })).filter(
      (i) => i.idempotencyKey === `change:${changeId}:context`,
    );
    expect(inputs).toHaveLength(1);
    expect(inputs[0]?.class).toBe("instruction");
    await app.dispose();
  }, 5000);
});

describe("wireApp shapings", () => {
  const otherPack = async (app: Awaited<ReturnType<typeof setupApp>>["app"]) => {
    const installed = await app.resolve(PacksToken).install({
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
  };

  test("open Shaping holds the project's pack", async () => {
    const { ts, app, projectId } = await setupApp();
    await using _ts = ts;
    await otherPack(app);
    const shapings = app.resolve(ShapingsToken);
    const opened = await shapings.open(
      { projectId, title: "Cap", sources: [issueSource] },
      "agent",
    );
    if (!opened.ok) throw new Error(opened.error.code);
    const refused = await app.resolve(ProjectsToken).changeSettings(projectId, 1, {
      workflowPack: "other",
    });
    expect(!refused.ok && refused.error.code).toBe("pack-switch-refused");
    expect(JSON.stringify(!refused.ok && refused.error)).toContain(opened.value.id);
    await app.dispose();
  }, 5000);

  test("approved Shaping reaches the forge through the outbox", async () => {
    const { ts, app, forge, projectId } = await setupApp();
    await using _ts = ts;
    const id = await approvable(app, projectId);
    const approved = await answerReview(app, id, "approve");
    if (!approved.ok) throw new Error(approved.error.code);
    const listed = await app.resolve(ChangesToken).listChanges(projectId);
    expect(listed).toHaveLength(1);
    expect(listed[0]?.shapingId).toBe(id);
    await app.resolve(EffectDispatcherToken).runDue();
    const issue = await forge.getIssue(SHAPING_REPO, 1);
    if (!issue.ok) throw new Error(issue.error.code);
    expect(issue.value.labels).toEqual([`livespec:${listed[0]?.name}`]);
    expect(issue.value.comments).toHaveLength(1);
    await app.dispose();
  }, 5000);

  test("Default project forge carries the Shaping effects", async () => {
    const { ts, app, forge, projectId } = await setupApp({ defaultForge: true });
    await using _ts = ts;
    const id = await approvable(app, projectId);
    const approved = await answerReview(app, id, "approve");
    if (!approved.ok) throw new Error(approved.error.code);
    const listed = await app.resolve(ChangesToken).listChanges(projectId);
    await app.resolve(EffectDispatcherToken).runDue();
    const issue = await forge.getIssue(SHAPING_REPO, 1);
    if (!issue.ok) throw new Error(issue.error.code);
    expect(issue.value.labels).toEqual([`livespec:${listed[0]?.name}`]);
    expect(issue.value.comments).toHaveLength(1);
    await app.dispose();
  }, 5000);

  test("effects dispatcher stops on dispose", async () => {
    const ts = await createTestStore<AppDatabase>({ modules: MODULES });
    await using _ts = ts;
    const order: string[] = [];
    const destroy = ts.db.destroy.bind(ts.db);
    ts.db.destroy = async () => {
      order.push("store");
      await destroy();
    };
    const calls: string[] = [];
    const { app, clock } = await setupApp({
      ts,
      scheduler: new ManualScheduler(),
      effectHandlers: [
        {
          module: "test",
          handlers: () => ({
            "test.ping": async () => {
              calls.push("ping");
            },
          }),
        },
      ],
    });
    await startEffects(app);
    const dispatcher = app.resolve(EffectDispatcherToken);
    const retention = app.resolve(OutboxRetentionToken);
    const stop = dispatcher.stop.bind(dispatcher);
    dispatcher.stop = async () => {
      order.push("dispatcher");
      // The commit listener is detached before the stop: this commit wakes nothing.
      await transact(ts.db, clock, (uow) =>
        uow.enqueueEffect({ kind: "test.ping", idempotencyKey: "late", payload: null }),
      );
      await stop();
    };
    const stopRetention = retention.stop.bind(retention);
    retention.stop = async () => {
      order.push("retention");
      await stopRetention();
    };
    await app.dispose();
    expect(calls).toEqual([]);
    expect(order.at(-1)).toBe("store");
    expect([...order].toSorted()).toEqual(["dispatcher", "retention", "store"]);
  }, 5000);

  test("failed forge effects are retried at the next start", async () => {
    const ts = await createTestStore<AppDatabase>({ modules: MODULES });
    await using _ts = ts;
    const clock = new ManualClock(new Date(0));
    const first = await setupApp({ ts, clock, withForge: false });
    const id = await approvable(first.app, first.projectId);
    const approved = await answerReview(first.app, id, "approve");
    if (!approved.ok) throw new Error(approved.error.code);
    const dispatcher = first.app.resolve(EffectDispatcherToken);
    for (const wait of [0, 1000, 2000]) {
      clock.advance(wait);
      await dispatcher.runDue();
    }
    const failed = await ts.db
      .selectFrom("store_effects")
      .select("id")
      .where("state", "=", "failed")
      .execute();
    expect(failed.length).toBeGreaterThan(0);
    await first.app.dispose();

    const reopened = openStore<AppDatabase>(ts.path);
    const second = await setupApp({ ts, clock, store: reopened, existing: true });
    const again = await second.app.resolve(ShapingsToken).get(id);
    expect(again.ok).toBe(true);
    await startEffects(second.app);
    await second.app.resolve(EffectDispatcherToken).runDue();
    const issue = await second.forge.getIssue(SHAPING_REPO, 1);
    if (!issue.ok) throw new Error(issue.error.code);
    expect(issue.value.labels).toHaveLength(1);
    expect(issue.value.comments).toHaveLength(1);
    await second.app.dispose();
  }, 10000);

  test("settings change activates queued Shapings", async () => {
    const { ts, app, projectId } = await setupApp();
    await using _ts = ts;
    const settings = app.resolve(AppSettingsToken);
    const current = await settings.get();
    const lowered = await settings.change(current.version, { limits: { shapingSessions: 1 } });
    if (!lowered.ok) throw new Error(lowered.error.code);
    const shapings = app.resolve(ShapingsToken);
    const one = await shapings.open({ projectId, title: "A", sources: [issueSource] }, "agent");
    const two = await shapings.open({ projectId, title: "B", sources: [issueSource] }, "agent");
    if (!one.ok || !two.ok) throw new Error("open");
    expect(two.value.state.stage).toBe("queued");
    const raised = await settings.change(lowered.value.version, { limits: { shapingSessions: 2 } });
    if (!raised.ok) throw new Error(raised.error.code);
    const deadline = Date.now() + 2000;
    let stage = "";
    while (stage !== "active" && Date.now() < deadline) {
      const detail = await shapings.get(two.value.id);
      stage = detail.ok ? detail.value.state.stage : "";
      if (stage !== "active") await Bun.sleep(10);
    }
    expect(stage).toBe("active");
    await app.dispose();
  }, 5000);

  test("a failed approval leaves no change in the changes service", async () => {
    const ts = await createTestStore<AppDatabase>({ modules: MODULES });
    await using _ts = ts;
    let armed = false;
    let failTable = "shaping_board";
    const changeInserts: string[] = [];
    const store = ts.db.withPlugin({
      transformQuery: (args) => {
        if (!armed) return args.node;
        if (
          args.node.kind === "InsertQueryNode" &&
          JSON.stringify(args.node.into).includes('"change"')
        ) {
          changeInserts.push("change");
        }
        return failOn(failTable).transformQuery(args);
      },
      transformResult: async (args) => args.result,
    });
    const { app, bus, projectId } = await setupApp({ ts, store });
    const twoChanges = {
      ...BRIEF,
      changes: [BRIEF.changes[0], { ...BRIEF.changes[0], base: "per-user-cap", covers: [] }],
    };
    const id = await approvable(app, projectId, twoChanges);
    const changes = app.resolve(ChangesToken);
    const before = await changes.boardVersion(projectId);
    const published = bus.published.length;
    armed = true;
    await expect(answerReview(app, id, "approve")).rejects.toThrow(
      "injected failure on shaping_board",
    );
    // Both changes were inserted in the unit before its last write failed.
    expect(changeInserts).toEqual(["change", "change"]);
    expect(await changes.listChanges(projectId)).toEqual([]);
    expect(await changes.boardVersion(projectId)).toBe(before);
    expect(await ts.db.selectFrom("store_effects").selectAll().execute()).toEqual([]);
    expect(bus.published.slice(published).some((e) => e.type === "change.created")).toBe(false);
    expect((await reviewOf(app, id)).state.stage).toBe("open");
    armed = false;
    const declined = await app.resolve(ShapingsToken).decline(id, "no", "user");
    expect(declined.ok).toBe(true);
    expect(await changes.listChanges(projectId)).toEqual([]);
  }, 5000);
});

describe("decider tuning wiring", () => {
  const decided = (n: number): DomainEvent => ({
    id: idOf("event", `e-${n}`),
    type: "decider.decided",
    occurredAt: new Date(0),
    projectId: idOf("project", "p"),
    payload: { decision: "session", entry: "A", failedEntries: [] },
  });

  async function tuningApp(ts: { db: Store }, tracer: Tracer, logger = noopLogger) {
    const bus = new InMemoryEventBus();
    const app = wireApp({
      bus,
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger,
      tracer,
      forge: fakeForgeAdapters(),
      git: new InMemoryGit(),
      ...verifyFakes(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    });
    await app.resolve(DeciderStoreToken).seed();
    startTuning(app);
    return { app, bus };
  }

  const tuneSpans = (t: { spans: { name: string }[] }) =>
    t.spans.filter((s) => s.name === "deciders.tune");

  test("Decision triggers a tuning step", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const tracer = recordingTracer();
    const { app, bus } = await tuningApp(ts, tracer);
    await bus.publish([decided(1)]);
    await app.resolve(TuningServiceToken).idle();
    expect(tuneSpans(tracer)).toHaveLength(1);
    await app.dispose();
  });

  test("Disposal removes the subscription", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const tracer = recordingTracer();
    const { app, bus } = await tuningApp(ts, tracer);
    await app.dispose();
    await bus.publish([decided(1)]);
    expect(tuneSpans(tracer)).toHaveLength(0);
  });

  test("disposal drains tuning", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const inner = recordingTracer();
    const logger = recordingLogger();
    const gate = Promise.withResolvers<void>();
    let finished = false;
    const tracer: Tracer = {
      span: ((name: string, fn: (span: Span) => unknown, attributes?: SpanAttributes) =>
        name === "deciders.tune"
          ? gate.promise
              .then(() => inner.span(name, fn, attributes))
              .finally(() => {
                finished = true;
              })
          : inner.span(name, fn, attributes)) as Tracer["span"],
    };
    const { app, bus } = await tuningApp(ts, tracer, logger);
    await bus.publish([decided(1)]);
    const disposing = app.dispose();
    await Bun.sleep(10);
    expect(finished).toBe(false);
    gate.resolve();
    await disposing;
    expect(finished).toBe(true);
    expect(tuneSpans(inner)).toHaveLength(1);
    expect(logger.logs.filter((l) => l.level === "error")).toEqual([]);
  });
});

describe("wireApp usage reports decorator", () => {
  const adapters = (ts: Awaited<ReturnType<typeof createTestStore<AppDatabase>>>) => ({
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
    agentProbe: new ScriptedAgentProbe({}),
    modelRegistry: new StaticModelRegistry([]),
  });

  test("a decorator wraps the resolved reports", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    let wrapped = 0;
    const app = wireApp({
      ...adapters(ts),
      decorateUsageReports: (reports) => {
        wrapped++;
        return reports;
      },
    });
    const first = app.resolve(UsageReportsToken);
    expect(app.resolve(UsageReportsToken)).toBe(first);
    expect(wrapped).toBe(1);
    await app.dispose();
  });

  test("without a decorator the plain reports resolve", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const app = wireApp(adapters(ts));
    expect(typeof app.resolve(UsageReportsToken).costs).toBe("function");
    await app.dispose();
  });
});

describe("wireApp skill folder roots", () => {
  test("a folder import outside the home folder is refused; the bundled pack still installs", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
    const dir = await mkdtemp(join(tmpdir(), "wire-roots-"));
    try {
      const home = join(dir, "home");
      const outside = join(dir, "outside");
      await mkdir(home);
      await mkdir(outside);
      await writeFile(join(outside, "SKILL.md"), "x");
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
        skills: { root: join(dir, "skills"), home },
        agentProbe: new ScriptedAgentProbe({}),
        modelRegistry: new StaticModelRegistry([]),
      });
      const imported = await app.resolve(SkillLibraryToken).importSource({
        kind: "folder",
        path: outside,
      });
      expect(!imported.ok && imported.error.code).toBe("invalid-source");
      expect(!imported.ok && imported.error.details).toEqual({ reason: "outside-roots" });
      await installBundledPacks(app.resolve(PacksToken));
      await app.dispose();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("Shaping agent tools in the app", () => {
  const TEXTS = {
    intent: "INTENT-SECRET-1",
    claim: "CLAIM-SECRET-2",
    question: "QUESTION-SECRET-3?",
    progress: "PROGRESS-SECRET-4",
    ack: "ACK-SECRET-5",
  };
  const FILE = [{ kind: "file", path: "a.ts", line: 3 }];

  const start = async (extra: Partial<AppAdapters> = {}, port = new ScriptedAcpSessions()) => {
    const world = await createWorld();
    const app = wireSessions(world, { agentSessions: port, extra });
    const { projectId } = await seedProject(world, app);
    const opened = await app.resolve(ShapingsToken).open(
      {
        projectId,
        title: "Cap",
        sources: [{ kind: "issue", number: 12, version: "v1", title: "x" }],
      },
      "user",
    );
    if (!opened.ok) throw new Error(opened.error.code);
    const shapingId = opened.value.id;
    const binding = {
      sessionId: idOf("session", "s-shaping"),
      projectId,
      subject: { kind: "shaping", id: shapingId },
      role: "shaping",
      taskId: `shaping:${shapingId}`,
    } as const;
    const call = (name: string, args: unknown, b: typeof binding = binding) =>
      app.resolve(ToolCallsToken).call(b, name, args);
    const done = async () => {
      await app.dispose();
      await world.dispose();
    };
    return { app, world, projectId, shapingId, binding, call, port, done };
  };

  test("Shaping session lists its tools in the app", async () => {
    const t = await start();
    const registry = t.app.resolve(ToolRegistryToken);
    const names = (role: "main" | "shaping") => registry.list(role).map((x) => x.name);
    expect(names("shaping")).toHaveLength(11);
    expect(names("shaping")).toEqual(expect.arrayContaining([...SHAPING_AGENT_TOOLS]));
    expect(names("main")).toHaveLength(12);
    expect(names("main")).toEqual(expect.arrayContaining([...MAIN_AGENT_TOOLS]));
    await t.done();
  });

  test("Shaping reply through the app", async () => {
    const t = await start();
    const asked = await t.call("ask_question", {
      question: TEXTS.question,
      whyNow: "it decides the brief",
      candidates: [
        { label: "a", consequence: "a" },
        { label: "b", consequence: "b" },
      ],
      evidence: [`ref:shaping/${t.shapingId}@1`],
      ifLater: "I wait",
    });
    if (asked.outcome !== "ok") throw new Error(JSON.stringify(asked));
    const [row] = await t.app.resolve(RequestsToken).listWaiting(t.projectId);
    if (row === undefined) throw new Error("no request");
    const reply = { request: row.id, text: "The limit is per address." };
    expect(await t.call("reply_to_request", reply)).toEqual({ outcome: "ok", data: {} });
    const view = await t.app.resolve(RequestsToken).get(row.id);
    expect(view.ok && view.value.thread.map((m) => [m.author, m.text])).toEqual([
      ["agent", reply.text],
    ]);
    expect(await t.call("reply_to_request", { ...reply, request: "no such" })).toEqual({
      outcome: "failed",
      code: "request-not-found",
      message: "the request was not found",
    });
    await t.done();
  });

  test("Findings and brief through the app", async () => {
    const t = await start();
    const found = await t.call("record_findings", {
      findings: [{ claim: TEXTS.claim, status: "confirmed", evidence: FILE }],
    });
    expect(found).toMatchObject({ outcome: "ok", data: { recorded: [0], rejected: [] } });
    const brief = await t.call("submit_shaping_brief", {
      decisions: ["d"],
      changes: [
        {
          base: "per-ip-cap",
          intent: TEXTS.intent,
          scope: "api",
          outOfScope: "ui",
          affected: [],
          constraints: [],
          openQuestions: [],
          dependsOn: [],
          tags: [],
          covers: [12],
        },
      ],
      amendments: [],
    });
    expect(brief).toMatchObject({ outcome: "ok", data: { round: 1 } });
    const shapings = t.app.resolve(ShapingsToken);
    const detail = await shapings.get(t.shapingId);
    if (!detail.ok) throw new Error("missing");
    expect(detail.value.findings).toHaveLength(1);
    expect(detail.value.status).toBe("waiting-for-you");
    const kinds = (await shapings.timeline(t.shapingId)).map((s) => s.kind);
    expect(kinds.filter((k) => k === "findings-recorded")).toHaveLength(1);
    await t.done();
  });

  test("Pending question shows waiting for you", async () => {
    const t = await start();
    const other = await t.app.resolve(ShapingsToken).open(
      {
        projectId: t.projectId,
        title: "Other",
        sources: [{ kind: "issue", number: 13, version: "v1", title: "y" }],
      },
      "user",
    );
    if (!other.ok) throw new Error(other.error.code);
    const created = await t.app
      .resolve(ChangesToken)
      .create({ projectId: t.projectId, base: "per-ip-cap", context: { summary: "Cap" } }, "user");
    if (!created.ok) throw new Error(created.error.code);
    const changeId = created.value.id;
    const unrelated = await t.app.resolve(RequestsToken).open({
      projectId: t.projectId,
      kind: "question",
      subject: { kind: "change", changeId },
      origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
      asker: idOf("session", "s-other"),
      content: {
        ask: "Socket?",
        whyNow: "needed",
        evidence: [{ kind: "change", id: changeId, version: 1 }],
        options: [
          { id: "a", label: "A", consequence: "a", recommended: true },
          { id: "b", label: "B", consequence: "b", recommended: false },
        ],
        ifNotAnswered: { blocking: false, onLater: "wait" },
      },
    });
    if (!unrelated.ok) throw new Error(JSON.stringify(unrelated.error));
    const asked = await t.call("ask_question", {
      question: TEXTS.question,
      whyNow: "needed",
      candidates: [
        { label: "A", consequence: "a", recommended: true },
        { label: "B", consequence: "b" },
      ],
      evidence: [`ref:change/${changeId}@1`],
      ifLater: "keep going",
    });
    expect(asked).toMatchObject({ outcome: "ok" });
    const rows = await t.app.resolve(ShapingsToken).listShapings(t.projectId);
    const waiting = rows.filter((r) => r.status === "waiting-for-you").map((r) => r.id);
    expect(waiting).toEqual([t.shapingId]);
    await t.done();
  });

  test("Tool calls are audited without their arguments", async () => {
    const t = await start();
    await t.call("submit_shaping_brief", {
      decisions: [],
      changes: [],
      amendments: [],
      noChangeReason: TEXTS.intent,
    });
    const rows = await t.app.resolve(StoreToken).selectFrom("mcp_tool_calls").selectAll().execute();
    expect(rows.filter((r) => r.tool === "submit_shaping_brief")).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(TEXTS.intent);
    await t.done();
  });

  test("Progress through the app", async () => {
    const t = await start();
    expect(await t.call("report_progress", { text: TEXTS.progress })).toMatchObject({
      outcome: "ok",
    });
    const kinds = (await t.app.resolve(ShapingsToken).timeline(t.shapingId)).map((s) => s.kind);
    expect(kinds.at(-1)).toBe("progress");
    await t.done();
  });

  test("Acknowledge through the app", async () => {
    const t = await start();
    const queue = t.app.resolve(InputQueueToken);
    const repo = sqliteInputsRepositories(t.app.resolve(StoreToken));
    for (const key of ["k1", "k2"]) {
      const queued = await queue.enqueue({
        projectId: t.projectId,
        sessionId: t.binding.sessionId,
        class: "instruction",
        text: `do ${key}`,
        idempotencyKey: key,
      });
      if (!queued.ok) throw new Error(queued.error.code);
      await repo.inputs.markDelivered(
        queued.value.input.id,
        t.binding.sessionId,
        "started",
        new Date(),
      );
    }
    const first = await t.call("acknowledge_message", { line: TEXTS.ack });
    const second = await t.call("acknowledge_message", { line: "second" });
    const third = await t.call("acknowledge_message", { line: "third" });
    expect(first).toMatchObject({ outcome: "ok" });
    expect(second).toMatchObject({ outcome: "ok" });
    expect(third).toMatchObject({ outcome: "failed", code: "nothing-to-acknowledge" });
    const firstId = first.outcome === "ok" ? (first.data as { inputId: string }).inputId : "";
    const stored = await queue.get(idOf("input", firstId));
    expect(stored.ok && stored.value.ackLine).toBe(TEXTS.ack);
    await t.done();
  });

  test("Scout through the app", async () => {
    const t = await start();
    const pool = t.app.resolve(SessionPoolToken);
    const caller = await pool.open({
      role: "shaping",
      subject: { kind: "shaping", id: t.shapingId },
      cwd: "/w",
      work: { kind: "shaping" },
      taskId: `shaping:${t.shapingId}`,
      projectId: t.projectId,
    });
    if (!caller.ok) throw new Error(caller.error.code);
    const bound = { ...t.binding, sessionId: caller.value };
    const started = await t.call("dispatch_subagent", { task: "look at x" }, bound);
    if (started.outcome !== "ok") throw new Error(JSON.stringify(started));
    const scoutId = idOf("session", (started.data as { sessionId: string }).sessionId);
    const record = await sqliteSessionRepository(t.app.resolve(StoreToken)).find(scoutId);
    expect(record).toMatchObject({
      role: "scout",
      cwd: "/w",
      subject: { kind: "shaping", id: t.shapingId },
    });
    const listed = await t.app.resolve(InputQueueToken).list({ sessionId: scoutId });
    expect(listed.map((i) => [i.class, i.text])).toEqual([["instruction", "look at x"]]);
    const missing = await t.call("dispatch_subagent", { task: "x" }, t.binding);
    expect(missing).toMatchObject({ outcome: "failed", code: "session-not-found" });
    await t.done();
  });

  test("Scout enqueue failure closes the scout", async () => {
    const t = await start();
    const pool = t.app.resolve(SessionPoolToken);
    const caller = await pool.open({
      role: "shaping",
      subject: { kind: "shaping", id: t.shapingId },
      cwd: "/w",
      work: { kind: "shaping" },
      taskId: `shaping:${t.shapingId}`,
      projectId: t.projectId,
    });
    if (!caller.ok) throw new Error(caller.error.code);
    const bound = { ...t.binding, sessionId: caller.value };
    // A blank task passes the tool schema but the input queue refuses it.
    const failed = await t.call("dispatch_subagent", { task: "   " }, bound);
    expect(failed).toMatchObject({ outcome: "failed", code: "invalid-input" });
    const scouts = (
      await sqliteSessionRepository(t.app.resolve(StoreToken)).listByStates(["closed"])
    ).filter((s) => s.role === "scout");
    expect(scouts).toHaveLength(1);
    await t.done();
  });

  test("No tool text in logs", async () => {
    const logger = recordingLogger();
    const t = await start({ logger });
    await t.call("record_findings", {
      findings: [{ claim: TEXTS.claim, status: "confirmed", evidence: FILE }],
    });
    await t.call("report_progress", { text: TEXTS.progress });
    await t.call("acknowledge_message", { line: TEXTS.ack });
    await t.call("submit_shaping_brief", {
      decisions: [],
      changes: [],
      amendments: [],
      noChangeReason: TEXTS.intent,
    });
    const logged = JSON.stringify(logger.logs);
    for (const text of Object.values(TEXTS)) expect(logged).not.toContain(text);
    await t.done();
  });
});

describe("Scout results in the app", () => {
  const FINDING = {
    text: "FINDING-SECRET-1",
    files: [{ path: "a.ts", line: 3 }],
    evidence: [{ kind: "file", path: "a.ts", line: 3 }],
  };

  const setup = async (extra: Partial<AppAdapters> = {}, port = new ScriptedAcpSessions()) => {
    const world = await createWorld();
    const app = wireSessions(world, { agentSessions: port, extra });
    const { projectId, agentId } = await seedProject(world, app, {
      command: "claude-agent-acp",
    });
    const opened = await app.resolve(ShapingsToken).open(
      {
        projectId,
        title: "Cap",
        sources: [{ kind: "issue", number: 12, version: "v1", title: "x" }],
      },
      "user",
    );
    if (!opened.ok) throw new Error(opened.error.code);
    const shapingId = opened.value.id;
    const parent = await app.resolve(SessionPoolToken).open({
      role: "shaping",
      subject: { kind: "shaping", id: shapingId },
      cwd: changeWorktreeOf(world),
      work: { kind: "shaping" },
      taskId: `shaping:${shapingId}`,
      projectId,
    });
    if (!parent.ok) throw new Error(parent.error.code);
    const parentBinding = {
      sessionId: parent.value,
      projectId,
      subject: { kind: "shaping", id: shapingId },
      role: "shaping",
      taskId: `shaping:${shapingId}`,
    } as const;
    const done = async () => {
      await app.dispose();
      await world.dispose();
    };
    return {
      app,
      world,
      port,
      projectId,
      agentId,
      shapingId,
      parent: parent.value,
      parentBinding,
      done,
    };
  };
  type T = Awaited<ReturnType<typeof setup>>;

  const dispatch = async (t: T, task = "look at x") => {
    const started = await app_call(t.app, t.parentBinding, "dispatch_subagent", { task });
    if (started.outcome !== "ok") throw new Error(JSON.stringify(started));
    const scoutId = idOf("session", (started.data as { sessionId: string }).sessionId);
    const record = await sqliteSessionRepository(t.app.resolve(StoreToken)).find(scoutId);
    if (record === undefined) throw new Error("no scout");
    const binding = {
      sessionId: scoutId,
      projectId: t.projectId,
      subject: { kind: "shaping", id: t.shapingId },
      role: "scout",
      taskId: record.taskId,
    } as const;
    return { scoutId, record, binding };
  };
  const app_call = (app: T["app"], b: object, name: string, args: unknown) =>
    app.resolve(ToolCallsToken).call(b as never, name, args);

  const signalsOf = async (app: T["app"], sessionId: ReturnType<typeof idOf<"session">>) =>
    (await app.resolve(InputQueueToken).list({ sessionId })).filter((i) => i.class === "signal");

  const submit = (t: T, binding: object) =>
    app_call(t.app, binding, "submit_scout_result", { summary: "SUMMARY-1", openPoints: ["p1"] });

  test("Scout lists its tools in the app", async () => {
    const t = await setup();
    const names = t.app
      .resolve(ToolRegistryToken)
      .list("scout")
      .map((x) => x.name);
    expect(names).toHaveLength(6);
    expect(names).toContain("record_scout_findings");
    expect(names).toContain("submit_scout_result");
    await t.done();
  });

  test("Shaping scout loop through the app", async () => {
    const t = await setup();
    const { scoutId, binding } = await dispatch(t);
    const recorded = await app_call(t.app, binding, "record_scout_findings", {
      findings: [FINDING],
    });
    expect(recorded).toMatchObject({ outcome: "ok", data: { recorded: [0], rejected: [] } });
    expect(await submit(t, binding)).toMatchObject({ outcome: "ok" });
    expect(await submit(t, binding)).toMatchObject({
      outcome: "refused",
      message: expect.stringContaining("the survey is submitted"),
    });
    expect(
      await app_call(t.app, binding, "record_scout_findings", { findings: [FINDING] }),
    ).toMatchObject({ outcome: "refused" });
    expect(
      await app_call(t.app, t.parentBinding, "record_scout_findings", { findings: [FINDING] }),
    ).toMatchObject({ outcome: "unavailable" });
    await t.app.resolve(EffectDispatcherToken).runDue();
    const signals = await signalsOf(t.app, t.parent);
    expect(signals).toHaveLength(1);
    expect(signals[0]?.text).toContain("SUMMARY-1");
    const closed = await sqliteSessionRepository(t.app.resolve(StoreToken)).find(scoutId);
    expect(closed?.state).toBe("closed");
    await t.app.resolve(EffectDispatcherToken).runDue();
    expect(await signalsOf(t.app, t.parent)).toHaveLength(1);
    await t.done();
  });

  test("Delivered once after a restart", async () => {
    const t = await setup();
    const { scoutId, binding } = await dispatch(t);
    expect(await submit(t, binding)).toMatchObject({ outcome: "ok" });
    await t.app.dispose();
    const second = wireSessions(t.world, { agentSessions: t.port });
    await startEffects(second);
    await second.resolve(EffectDispatcherToken).runDue();
    expect(await signalsOf(second, t.parent)).toHaveLength(1);
    const closed = await sqliteSessionRepository(second.resolve(StoreToken)).find(scoutId);
    expect(closed?.state).toBe("closed");
    await second.dispose();
    await t.world.dispose();
  });

  test("Scout fails and is reported", async () => {
    const t = await setup();
    // A scout is offered basic-tier models only; the parent session stays pending.
    const edited = await t.app
      .resolve(ModelPoolsToken)
      .editModel({ agentId: t.agentId, modelId: MODEL_ID }, { tier: "basic" });
    if (!edited.ok) throw new Error(edited.error.code);
    t.app.resolve(McpOriginToken).set("http://127.0.0.1:4321");
    const { scoutId, record } = await dispatch(t);
    await until(() => t.port.requestOf(scoutId) !== undefined, "scout launched");
    t.port.emit(scoutId, { kind: "exited", code: 1 });
    const scouts = t.app.resolve(ScoutsToken);
    await until(async () => (await scouts.byTask(record.taskId))?.state.kind === "abandoned");
    await t.app.resolve(EffectDispatcherToken).runDue();
    const signals = await signalsOf(t.app, t.parent);
    expect(signals).toHaveLength(1);
    expect(signals[0]?.text).toContain("abandoned");
    await t.done();
  });

  test("Missed end is repaired at start", async () => {
    const t = await setup();
    const { scoutId, record } = await dispatch(t);
    await sqliteSessionRepository(t.app.resolve(StoreToken)).setState(scoutId, "failed");
    expect((await t.app.resolve(ScoutsToken).byTask(record.taskId))?.state.kind).toBe("open");
    await startScouts(t.app);
    expect((await t.app.resolve(ScoutsToken).byTask(record.taskId))?.state.kind).toBe("abandoned");
    await t.app.resolve(EffectDispatcherToken).runDue();
    expect(await signalsOf(t.app, t.parent)).toHaveLength(1);
    await t.done();
  });

  test("Scout resumed after submit is closed", async () => {
    const t = await setup();
    const edited = await t.app
      .resolve(ModelPoolsToken)
      .editModel({ agentId: t.agentId, modelId: MODEL_ID }, { tier: "basic" });
    if (!edited.ok) throw new Error(edited.error.code);
    t.app.resolve(McpOriginToken).set("http://127.0.0.1:4321");
    const { scoutId, binding } = await dispatch(t);
    await until(() => t.port.requestOf(scoutId) !== undefined, "scout launched");
    expect(await submit(t, binding)).toMatchObject({ outcome: "ok" });
    // Disposed before the effects run: the scout stays stored as live.
    await t.app.dispose();
    const repo = (app: T["app"]) => sqliteSessionRepository(app.resolve(StoreToken));
    const fresh = new ScriptedAcpSessions();
    const second = wireSessions(t.world, { agentSessions: fresh });
    const stored = await repo(second).find(scoutId);
    expect(stored?.state === "idle" || stored?.state === "running").toBe(true);
    expect(stored?.agentSessionId).not.toBeNull();
    second.resolve(McpOriginToken).set("http://127.0.0.1:4321");
    await second.resolve(SessionPoolToken).recovered();
    // Its survey has ended, so the recovery closes the scout in place of a resume.
    expect((await repo(second).find(scoutId))?.state).toBe("closed");
    expect(fresh.requestOf(scoutId)).toBeUndefined();
    await startEffects(second);
    await second.resolve(EffectDispatcherToken).runDue();
    const results = (await signalsOf(second, t.parent)).filter((i) => i.text.includes("SUMMARY-1"));
    expect(results).toHaveLength(1);
    await second.dispose();
    await t.world.dispose();
  });

  test("Survey not opened", async () => {
    const t = await setup();
    const scouts = t.app.resolve(ScoutsToken);
    scouts.open = async () => err(domainError("store-failed", "no"));
    const failed = await app_call(t.app, t.parentBinding, "dispatch_subagent", { task: "x" });
    expect(failed).toMatchObject({ outcome: "failed", code: "store-failed" });
    const repo = sqliteSessionRepository(t.app.resolve(StoreToken));
    const rows = (await repo.listByStates(["closed"])).filter((s) => s.role === "scout");
    expect(rows).toHaveLength(1);
    const scoutRow = rows[0];
    if (scoutRow === undefined) throw new Error("no scout row");
    const queued = await t.app.resolve(InputQueueToken).list({ sessionId: scoutRow.id });
    expect(queued).toHaveLength(0);
    await t.done();
  });

  test("Failed parent keeps the result for its replacement", async () => {
    const t = await setup();
    const { binding } = await dispatch(t);
    // Ended 10 seconds before the fixed clock: its replacement delay has passed.
    await sqliteSessionRepository(t.app.resolve(StoreToken)).setState(t.parent, "failed", {
      endedAt: new Date("2026-12-20T09:59:50Z"),
    });
    expect(await submit(t, binding)).toMatchObject({ outcome: "ok" });
    await t.app.resolve(EffectDispatcherToken).runDue();
    // The failed parent is the latest of its role: the Input waits on it.
    expect(await signalsOf(t.app, t.parent)).toHaveLength(1);
    await t.app.resolve(ShapingSessionsToken).ensure(t.shapingId);
    const rows = (await shapingSessionsOf(t.app, t.shapingId)).filter((s) => s.role === "shaping");
    const repo = sqliteSessionRepository(t.app.resolve(StoreToken));
    const records = await Promise.all(rows.map((row) => repo.find(row.id)));
    const replacement = records.reduce<(typeof records)[number]>(
      (best, rec) =>
        rec !== undefined && (best === undefined || (rec.generation ?? 0) > (best.generation ?? 0))
          ? rec
          : best,
      undefined,
    );
    if (replacement === undefined || replacement.id === t.parent) throw new Error("no replacement");
    expect(rows.length).toBeGreaterThan(1);
    const held = await signalsOf(t.app, replacement.id);
    expect(held.filter((i) => i.text.includes("SUMMARY-1"))).toHaveLength(1);
    const unread = await t.app
      .resolve(InputQueueToken)
      .list({ sessionId: t.parent }, { states: ["queued", "delivered"] });
    expect(unread.filter((i) => i.class === "signal")).toHaveLength(0);
    await t.done();
  });
});
