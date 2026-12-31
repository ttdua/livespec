import { afterEach, describe, expect, test } from "bun:test";
import { FakeGateStatus, FakeMainSessions } from "@livespec/changes/fakes";
import { idOf, type ChangeId, type DomainEvent, type ProjectId } from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import type { Scope } from "@livespec/di";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { InMemoryStatusReader } from "@livespec/mcp/testing";
import { ScriptedAgentProbe, StaticModelRegistry } from "@livespec/model-pools/fakes";
import type { ChangesPort } from "@livespec/orchestrator";
import { orchestratorMigrations } from "@livespec/orchestrator/server";
import { installBundledPacks } from "@livespec/packs";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import { statusReaderBySubject } from "../../../apps/web/src/lib/server/composition/orchestrator-adapters.ts";
import {
  AppSettingsToken,
  ChangesToken,
  OrchestratorToken,
  PacksToken,
  ProjectsToken,
  RequestsToken,
  RoutingLogToken,
  ShapingsToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { OrchestratorDepsToken } from "../../../apps/web/src/lib/server/composition/wire-orchestrator.ts";
import { wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { MODULES } from "../support/app-modules.ts";
import { verifyFakes } from "./verify-fakes.ts";

type Setup = Readonly<{
  ts: TestStore<AppDatabase>;
  app: Scope;
  bus: InMemoryEventBus;
  port: ChangesPort;
  queries: () => number;
  clock: ManualClock;
  projectId: ProjectId;
  changeId: ChangeId;
  gates: FakeGateStatus;
}>;

let current: Setup | undefined;
afterEach(async () => {
  await current?.app.dispose();
  await current?.ts.dispose();
  current = undefined;
});

async function setup(): Promise<Setup> {
  const ts = await createTestStore<AppDatabase>({
    modules: [...MODULES, orchestratorMigrations],
  });
  const bus = new InMemoryEventBus();
  let queries = 0;
  const clock = new ManualClock(new Date(0));
  const gates = new FakeGateStatus();
  const noExitIssues = { issues: async () => [] };
  const app = wireApp({
    bus,
    store: ts.db.withPlugin({
      transformQuery: (args) => {
        queries += 1;
        return args.node;
      },
      transformResult: async (args) => args.result,
    }),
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
    mainSessions: new FakeMainSessions(),
    gateStatus: gates,
    unitsExitCheck: noExitIssues,
    reviewsExitCheck: noExitIssues,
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
  const created = await app
    .resolve(ChangesToken)
    .create({ projectId: added.value.id, base: "per-ip-cap", context: { summary: "Cap" } }, "user");
  if (!created.ok) throw new Error(created.error.code);
  current = {
    ts,
    app,
    bus,
    port: app.resolve(OrchestratorDepsToken).changes,
    queries: () => queries,
    clock,
    projectId: added.value.id,
    changeId: created.value.id,
    gates,
  };
  return current;
}

const record = (s: Setup, messageId: string, evidence: readonly string[]) => ({
  kind: "record" as const,
  raw: {
    projectId: s.projectId,
    messageId,
    routing: { decision: "attach", changeId: s.changeId },
    reason: "explicit reference",
    evidence,
  },
});

const notesOf = async (s: Setup) => {
  const change = await s.app.resolve(ChangesToken).get(s.changeId);
  if (!change.ok) throw new Error(change.error.code);
  return change.value.context.notes;
};

/** Starts the change and approves each gate until it is in its ship phase with that gate approved. */
const startToShip = async (s: Setup) => {
  const changes = s.app.resolve(ChangesToken);
  let step = await changes.start(s.changeId, "user");
  for (;;) {
    if (!step.ok) throw new Error(step.error.code);
    const { state } = step.value;
    if (state.stage !== "started") throw new Error(state.stage);
    s.gates.approve(s.changeId, state.phase.phaseId, state.phase.iteration);
    if (state.phase.kind === "ship") return;
    step = await changes.nextPhase(s.changeId, "agent");
  }
};

const typesAfter = (s: Setup, from: number) => s.bus.published.slice(from).map((e) => e.type);

describe("orchestrator ChangesPort.appendContextAndRoute", () => {
  test("a refused routing leaves no note and publishes nothing", async () => {
    const s = await setup();
    const before = s.bus.published.length;
    const invalid = await s.port.appendContextAndRoute({
      projectId: s.projectId,
      changeId: s.changeId,
      note: "also cover the CLI",
      routing: record(s, "msg-1", []),
    });
    expect(!invalid.ok && invalid.error.code).toBe("invalid-routing");

    const routed = await s.app.resolve(RoutingLogToken).record(record(s, "msg-2", ["x"]).raw);
    expect(routed.ok).toBe(true);
    const afterRecord = s.bus.published.length;
    const again = await s.port.appendContextAndRoute({
      projectId: s.projectId,
      changeId: s.changeId,
      note: "also cover the CLI",
      routing: record(s, "msg-2", ["x"]),
    });
    expect(!again.ok && again.error.code).toBe("already-routed");

    const missing = await s.port.appendContextAndRoute({
      projectId: s.projectId,
      changeId: s.changeId,
      note: "also cover the CLI",
      routing: { kind: "redirect", messageId: "msg-9", raw: { decision: "reply" } },
    });
    expect(!missing.ok && missing.error.code).toBe("routing-not-found");

    expect(await notesOf(s)).toEqual([]);
    expect(s.bus.published.length).toBe(afterRecord);
    expect(typesAfter(s, before)).toEqual(["message.routed"]);
  });

  test("a valid routing stores the note and the record, events published after commit", async () => {
    const s = await setup();
    const seen: { type: string; notes: readonly string[] }[] = [];
    const watch = async (e: DomainEvent) => {
      seen.push({ type: e.type, notes: await notesOf(s) });
    };
    s.bus.subscribe("change.step-recorded", watch);
    s.bus.subscribe("message.routed", watch);
    const before = s.bus.published.length;

    const stored = await s.port.appendContextAndRoute({
      projectId: s.projectId,
      changeId: s.changeId,
      note: "also cover the CLI",
      routing: record(s, "msg-1", ["cover the CLI"]),
    });

    expect(stored.ok && stored.value.routing).toEqual({
      decision: "attach",
      changeId: s.changeId,
    });
    expect(await notesOf(s)).toEqual(["also cover the CLI"]);
    const kept = await s.app.resolve(RoutingLogToken).get(s.projectId, "msg-1");
    expect(kept.ok).toBe(true);
    expect(typesAfter(s, before)).toEqual(["change.step-recorded", "message.routed"]);
    expect(seen).toEqual([
      { type: "change.step-recorded", notes: ["also cover the CLI"] },
      { type: "message.routed", notes: ["also cover the CLI"] },
    ]);
  });

  test("a redirect with keepLinks keeps the old link; a refused one leaves no note or link", async () => {
    const s = await setup();
    const routing = s.app.resolve(RoutingLogToken);
    const old = idOf("change", "old");
    const attached = { decision: "attach", changeId: old, issues: [12] };
    const moved = { decision: "attach", changeId: s.changeId, issues: [12] };
    for (const messageId of ["msg-1", "msg-2"]) {
      const stored = await routing.record({
        ...record(s, messageId, ["x"]).raw,
        routing: attached,
      });
      expect(stored.ok).toBe(true);
    }
    const redirect = (messageId: string, raw: object, keepLinks?: boolean) =>
      s.port.appendContextAndRoute({
        projectId: s.projectId,
        changeId: s.changeId,
        note: `note for ${messageId}`,
        routing: {
          kind: "redirect",
          messageId,
          raw,
          ...(keepLinks === undefined ? {} : { keepLinks }),
        },
      });

    const refused = await redirect("msg-9", moved, true);
    expect(!refused.ok && refused.error.code).toBe("routing-not-found");
    expect(await notesOf(s)).toEqual([]);
    expect([...(await routing.changeIssues(s.projectId)).keys()]).toEqual([old]);

    expect((await redirect("msg-1", moved, true)).ok).toBe(true);
    expect((await redirect("msg-2", { decision: "reply", issues: [12] })).ok).toBe(true);
    expect(Object.fromEntries(await routing.changeIssues(s.projectId))).toEqual({
      [old]: [12],
      [s.changeId]: [12],
    });
  });

  test("a redirect without keepLinks takes the old link back", async () => {
    const s = await setup();
    const routing = s.app.resolve(RoutingLogToken);
    await routing.record({
      ...record(s, "msg-1", ["x"]).raw,
      routing: { decision: "attach", changeId: idOf("change", "old"), issues: [12] },
    });
    await s.port.appendContextAndRoute({
      projectId: s.projectId,
      changeId: s.changeId,
      note: "n",
      routing: {
        kind: "redirect",
        messageId: "msg-1",
        raw: { decision: "attach", changeId: s.changeId, issues: [12] },
      },
    });
    expect([...(await routing.changeIssues(s.projectId)).keys()]).toEqual([s.changeId]);
  });

  test("a change of another project is not found and gets no note", async () => {
    const s = await setup();
    const other = idOf("project", "other");
    const refused = await s.port.appendContextAndRoute({
      projectId: other,
      changeId: s.changeId,
      note: "also cover the CLI",
      routing: record({ ...s, projectId: other }, "msg-1", ["x"]),
    });
    expect(!refused.ok && refused.error.code).toBe("change-not-found");
    expect(await notesOf(s)).toEqual([]);
  });
});

describe("orchestrator ports over the app services", () => {
  test("listOpen lists the project's changes that are not closed, with their status", async () => {
    const s = await setup();
    const closed = await s.app
      .resolve(ChangesToken)
      .create({ projectId: s.projectId, base: "dropped", context: { summary: "Drop" } }, "user");
    if (!closed.ok) throw new Error(closed.error.code);
    const abandoned = await s.app.resolve(ChangesToken).abandon(closed.value.id, "user");
    expect(abandoned.ok).toBe(true);
    const open = await s.port.listOpen(s.projectId);
    expect(open.map((u) => u.id)).toEqual([s.changeId]);
    expect(open[0]?.status).not.toBe("");
  });

  test("Closed changes add no query", async () => {
    const s = await setup();
    const changes = s.app.resolve(ChangesToken);
    const abandon = async (base: string) => {
      const created = await changes.create(
        { projectId: s.projectId, base, context: { summary: base } },
        "user",
      );
      if (!created.ok) throw new Error(created.error.code);
      const closed = await changes.abandon(created.value.id, "user");
      if (!closed.ok) throw new Error(closed.error.code);
    };
    const orchestrator = s.app.resolve(OrchestratorToken);
    const measure = async () => {
      const before = s.queries();
      const status = await orchestrator.projectStatus(s.projectId);
      if (!status.ok) throw new Error(status.error.code);
      return { units: status.value.units, queries: s.queries() - before };
    };
    await abandon("closed-0");
    const few = await measure();
    for (let n = 1; n <= 49; n++) await abandon(`closed-${n}`);
    const many = await measure();
    expect(few.units.map((u) => u.id)).toEqual([s.changeId]);
    expect(many.units).toEqual(few.units);
    expect(many.queries).toBe(few.queries);
  });

  test("Status of the project", async () => {
    const s = await setup();
    const changes = s.app.resolve(ChangesToken);
    const started = await changes.start(s.changeId, "user");
    if (!started.ok) throw new Error(started.error.code);
    s.clock.set(new Date(1000));
    const shaping = await s.app.resolve(ShapingsToken).open(
      {
        projectId: s.projectId,
        title: "Rate limits",
        sources: [15, 12].map((number) => ({
          kind: "issue",
          number,
          version: "v1",
          title: `Issue ${number}`,
        })),
      },
      "application",
    );
    if (!shaping.ok) throw new Error(shaping.error.code);
    s.clock.set(new Date(2000));
    const question = await s.app.resolve(RequestsToken).open({
      projectId: s.projectId,
      kind: "question",
      subject: { kind: "change", changeId: s.changeId },
      origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
      asker: idOf("session", "s1"),
      content: {
        ask: "Which limit?",
        whyNow: "Blocks the build",
        evidence: [{ kind: "change", id: s.changeId, version: 1 }],
        options: [
          { id: "a", label: "100", consequence: "default", recommended: true },
          { id: "b", label: "10", consequence: "strict" },
        ],
        ifNotAnswered: { blocking: true, onLater: "waits" },
      },
    });
    if (!question.ok) throw new Error(question.error.code);
    const abandoned = await changes.create(
      { projectId: s.projectId, base: "abandoned", context: { summary: "Done" } },
      "user",
    );
    if (!abandoned.ok) throw new Error(abandoned.error.code);
    const closed = await changes.abandon(abandoned.value.id, "user");
    if (!closed.ok) throw new Error(closed.error.code);

    const status = await s.app.resolve(OrchestratorToken).projectStatus(s.projectId);
    if (!status.ok) throw new Error(status.error.code);
    expect(status.value.units.map((u) => u.id)).toEqual([s.changeId, shaping.value.id]);
    expect(status.value.units.every((u) => u.status !== "")).toBe(true);
    expect(status.value.units.map((u) => u.issues)).toEqual([undefined, [12, 15]]);
    expect(status.value.openRequests.map((r) => r.id)).toEqual([question.value.id]);

    const snapshot = await s.app.resolve(OrchestratorToken).statusSnapshot(s.projectId);
    expect(snapshot?.open.map((item) => [item.kind, item.openedAt.getTime()])).toEqual([
      ["request", 2000],
      ["change", 0],
      ["shaping", 1000],
    ]);
  });

  test("the status snapshot holds recently closed changes in a fixed number of queries", async () => {
    const s = await setup();
    const changes = s.app.resolve(ChangesToken);
    const abandon = async (base: string) => {
      const created = await changes.create(
        { projectId: s.projectId, base, context: { summary: base } },
        "user",
      );
      if (!created.ok) throw new Error(created.error.code);
      const closed = await changes.abandon(created.value.id, "user");
      if (!closed.ok) throw new Error(closed.error.code);
      return created.value.id;
    };
    const orchestrator = s.app.resolve(OrchestratorToken);
    const measure = async () => {
      const before = s.queries();
      const snapshot = await orchestrator.statusSnapshot(s.projectId);
      return { snapshot, queries: s.queries() - before };
    };
    await abandon("too-old");
    s.clock.set(new Date(30 * 86_400_000));
    const closedAt = s.clock.now();
    const recent = await abandon("recent-0");
    const few = await measure();
    for (let n = 1; n <= 49; n++) await abandon(`recent-${n}`);
    const many = await measure();
    expect(few.snapshot?.closed).toStrictEqual([
      { id: recent, name: "recent-0", outcome: "abandoned", closedAt },
    ]);
    expect(few.snapshot?.open).toMatchObject([
      { kind: "change", id: s.changeId, openedAt: new Date(0) },
    ]);
    expect(many.snapshot?.closed).toHaveLength(50);
    expect(many.queries).toBe(few.queries);
  });

  test("the status snapshot holds a merged change with its outcome", async () => {
    const s = await setup();
    await startToShip(s);
    s.clock.set(new Date(1000));
    const merged = await s.app.resolve(ChangesToken).recordMerge(s.changeId, "abc");
    if (!merged.ok) throw new Error(merged.error.code);
    const snapshot = await s.app.resolve(OrchestratorToken).statusSnapshot(s.projectId);
    expect(snapshot?.closed).toStrictEqual([
      { id: s.changeId, name: "per-ip-cap", outcome: "merged", closedAt: new Date(1000) },
    ]);
  });

  test("projects port answers the repository and the orchestrator model", async () => {
    const s = await setup();
    const projects = s.app.resolve(OrchestratorDepsToken).projects;
    expect(await projects.get(s.projectId)).toMatchObject({
      id: s.projectId,
      repo: { host: "github.com", owner: "acme", name: "api" },
      orchestratorModel: { agentId: idOf("agent", "agent-1"), modelId: "m-1" },
    });
    expect(await projects.get(idOf("project", "missing"))).toBeUndefined();
  });
});

describe("statusReaderBySubject", () => {
  const binding = (subject: { kind: "project" | "change"; id: string }) => ({
    sessionId: idOf("session", "s1"),
    projectId: idOf("project", "p1"),
    subject:
      subject.kind === "project"
        ? { kind: "project" as const, id: idOf("project", subject.id) }
        : { kind: "change" as const, id: idOf("change", subject.id) },
    role: "orchestrator" as const,
    taskId: "t1",
  });

  test("a project subject reads the orchestrator's project status, others their kind's reader", async () => {
    const asked: string[] = [];
    const projectStatus = {
      subject: { kind: "project" as const, id: "p1", title: "acme/api" },
      phase: "",
      status: "",
      openRequests: [],
      units: [],
      allowedActions: [],
    };
    const other = new InMemoryStatusReader();
    const reader = statusReaderBySubject(
      {
        projectStatus: async (id) => {
          asked.push(id);
          return { ok: true, value: projectStatus };
        },
      },
      { change: other, shaping: new InMemoryStatusReader() },
    );
    other.set("c1", projectStatus);
    expect(await reader.read(binding({ kind: "project", id: "p1" }))).toEqual({
      ok: true,
      value: projectStatus,
    });
    expect(asked).toEqual(["p1"]);
    const change = await reader.read(binding({ kind: "change", id: "c1" }));
    expect(change).toEqual(await other.read(binding({ kind: "change", id: "c1" })));
    expect(asked).toEqual(["p1"]);
  });
});
