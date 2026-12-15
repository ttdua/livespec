import { describe, expect, test } from "bun:test";
import { changesMigrations, type Change } from "@livespec/changes";
import { FakeMainSessions } from "@livespec/changes/fakes";
import { idOf, type ChangeId, type DomainEvent, type ProjectId } from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { decidersMigrations } from "@livespec/decider-system-one/server";
import type { Scope } from "@livespec/di";
import { docsMigrations } from "@livespec/durable-docs";
import { forgeMigrations } from "@livespec/forge";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { inputsMigrations } from "@livespec/inputs";
import { mcpLibraryMigrations } from "@livespec/mcp-library/server";
import { mcpMigrations } from "@livespec/mcp/server";
import { ScriptedAgentProbe, StaticModelRegistry } from "@livespec/model-pools/fakes";
import { poolsMigrations } from "@livespec/model-pools/server";
import { installBundledPacks, packsMigrations } from "@livespec/packs";
import { projectsMigrations } from "@livespec/projects";
import { referencesMigrations } from "@livespec/references/server";
import { fakeItemSource } from "@livespec/references/testing";
import { requestsMigrations } from "@livespec/requests";
import { shapingsMigrations } from "@livespec/shapings";
import { skillsMigrations } from "@livespec/skills/server";
import { createTestStore } from "@livespec/store/testing";
import { usageMigrations } from "@livespec/usage";
import { dialogsMigrations } from "../../../apps/web/src/lib/features/dialogs/server/drafts.store.ts";
import {
  AppSettingsToken,
  AttentionSourceToken,
  McpOriginToken,
  SystemProblemFeedToken,
  ChangesToken,
  PacksToken,
  ProjectsToken,
  RequestsToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { startNotifications } from "../../../apps/web/src/lib/server/composition/wire-notifications.ts";
import { startRequests } from "../../../apps/web/src/lib/server/composition/wire-requests.ts";
import {
  InMemorySystemProblems,
  noSystemProblems,
} from "../../../apps/web/src/lib/features/notifications/server/system-problems.ts";
import type {
  DesktopNotification,
  WaitingRequests,
} from "../../../apps/web/src/lib/features/notifications/server/ports.ts";
import { FakeWaiting, requestEvent, row } from "../notifications/support.ts";
import { wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { verifyFakes } from "./verify-fakes.ts";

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
  requestsMigrations,
  shapingsMigrations,
];

const S1 = idOf("session", "s-1");

/** Indexes `requirement/<changeId>` at version 1 when a change is created. */
const requirementSource = fakeItemSource<AppDatabase>("requirements", {
  "change.created": (e: DomainEvent) => [
    {
      op: "upsert",
      item: {
        kind: "requirement",
        id: e.type === "change.created" ? e.payload.changeId : "none",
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
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

async function setup(o: { waiting?: WaitingRequests; start?: boolean } = {}) {
  const ts = await createTestStore<AppDatabase>({ modules: MODULES });
  const bus = new InMemoryEventBus();
  const sent: DesktopNotification[] = [];
  const problems = new InMemorySystemProblems();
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
    ...(o.waiting === undefined ? {} : { waitingRequests: o.waiting }),
    skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    agentProbe: new ScriptedAgentProbe({}),
    modelRegistry: new StaticModelRegistry([]),
    mainSessions: new FakeMainSessions(),
    referenceSources: [requirementSource],
    desktopNotifier: { notify: (n) => sent.push(n) },
    systemProblems: problems,
  });
  app.resolve(McpOriginToken).set("http://o");
  startRequests(app);
  await app.resolve(AppSettingsToken).ensure("/home/u");
  await installBundledPacks(app.resolve(PacksToken));
  const added = await app.resolve(ProjectsToken).add({
    repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
    integrationBranch: "main",
    connection: "conn-1",
    orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
  });
  if (!added.ok) throw new Error(added.error.code);
  if (o.start !== false) await startNotifications(app);
  return { ts, app, projectId: added.value.id, sent, problems, bus };
}

async function startChange(app: Scope, projectId: ProjectId): Promise<Change> {
  const changes = app.resolve(ChangesToken);
  const created = await changes.create(
    { projectId, base: "per-ip-cap", context: { summary: "Cap per IP" } },
    "user",
  );
  if (!created.ok) throw new Error(created.error.code);
  const started = await changes.start(created.value.id, "user");
  if (!started.ok) throw new Error(started.error.code);
  return started.value;
}

function question(projectId: ProjectId, changeId: ChangeId) {
  return {
    projectId,
    kind: "question",
    subject: { kind: "change", changeId },
    origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
    asker: S1,
    content: {
      ask: "Socket or port?",
      whyNow: "The limiter needs an address",
      evidence: [{ kind: "change", id: changeId, version: 1 }],
      options: [
        { id: "socket", label: "Socket", consequence: "uses the socket", recommended: true },
        { id: "port", label: "Port", consequence: "uses the port", recommended: false },
      ],
      ifNotAnswered: { blocking: true, onLater: "the change waits" },
    },
  };
}

async function openQuestion(app: Scope, projectId: ProjectId, changeId: ChangeId) {
  const opened = await app.resolve(RequestsToken).open(question(projectId, changeId));
  if (!opened.ok) throw new Error(opened.error.code);
  return opened.value;
}

describe("notifications composition", () => {
  test("A waiting question notifies once and counts as attention", async () => {
    const { ts, app, projectId, sent } = await setup();
    await using _ts = ts;
    const change = await startChange(app, projectId);
    await openQuestion(app, projectId, change.id);
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.kind).toBe("request");
    expect(sent[0]?.title).toBe("Socket or port?");
    expect(sent[0]?.body).toBe("The limiter needs an address");
    expect(await app.resolve(AttentionSourceToken).waitingCount(projectId)).toBe(1);
    await app.dispose();
  });

  test("Attention source counts waiting requests", async () => {
    const { ts, app, projectId } = await setup();
    await using _ts = ts;
    const change = await startChange(app, projectId);
    await openQuestion(app, projectId, change.id);
    await openQuestion(app, projectId, change.id);
    const attention = app.resolve(AttentionSourceToken);
    expect(await attention.waitingCount(projectId)).toBe(2);
    expect(await attention.waitingCount(idOf("project", "other"))).toBe(0);
    await app.dispose();
  });

  test("Desktop notification service stops on dispose", async () => {
    const waiting = new FakeWaiting();
    const { ts, app, projectId, sent, problems, bus } = await setup({ waiting });
    await using _ts = ts;
    const problem = (key: string) =>
      problems.raise({
        projectId,
        key,
        title: "t",
        detail: "d",
        target: { kind: "settings", id: "x" },
      });
    waiting.set(projectId, row("r1"));
    await bus.publish([requestEvent("request.opened", projectId, "r1")]);
    problem("k1");
    await settle();
    expect(sent).toHaveLength(2);
    await app.dispose();
    waiting.set(projectId, row("r1"), row("r2"));
    await bus.publish([requestEvent("request.opened", projectId, "r2")]);
    problem("k2");
    await settle();
    expect(sent).toHaveLength(2);
  });

  test("Stop while start is pending neither throws nor notifies", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const waiting = new FakeWaiting();
    const slow: WaitingRequests = {
      list: async (id) => {
        await gate;
        return waiting.list(id);
      },
    };
    const { ts, app, projectId, sent, bus } = await setup({ waiting: slow, start: false });
    await using _ts = ts;
    const started = startNotifications(app);
    await settle();
    await app.dispose();
    waiting.set(projectId, row("r1"));
    release();
    await started;
    await bus.publish([requestEvent("request.opened", projectId, "r1")]);
    await settle();
    expect(sent).toEqual([]);
  });

  test("Default feed is silent", async () => {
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
    expect(app.resolve(SystemProblemFeedToken)).toBe(noSystemProblems);
    await app.dispose();
  });
});
