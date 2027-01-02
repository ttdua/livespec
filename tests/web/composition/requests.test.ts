import { describe, expect, test } from "bun:test";
import { changesMigrations, type Change } from "@livespec/changes";
import { FakeMainSessions } from "@livespec/changes/fakes";
import { idOf, type ChangeId, type ProjectId, type SessionId } from "@livespec/contracts";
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
import { verifyMigrations } from "@livespec/repo-git";
import { requestsMigrations } from "@livespec/requests";
import { scoutsMigrations } from "@livespec/scouts";
import { fixLoopMigrations } from "@livespec/fix-loop";
import { sessionsMigrations } from "@livespec/session-pool";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import { unitsMigrations } from "@livespec/units";
import { reviewsMigrations } from "@livespec/reviews";
import { shippingMigrations } from "@livespec/shipping";
import { shapingsMigrations } from "@livespec/shapings";
import { skillsMigrations } from "@livespec/skills/server";
import { file, skillMd } from "@livespec/skills/testing";
import { openStore } from "@livespec/store";
import { sqliteRequestRepositories } from "@livespec/requests";
import { requestOf, roundOf } from "@livespec/requests/testing";
import { createTestStore } from "@livespec/store/testing";
import { usageMigrations } from "@livespec/usage";
import { dialogsMigrations } from "../../../apps/web/src/lib/features/dialogs/server/drafts.store.ts";
import {
  AppSettingsToken,
  ChangesToken,
  DialogDraftsToken,
  DurableDocsToken,
  EffectDispatcherToken,
  InputQueueToken,
  PacksToken,
  ProjectsToken,
  RequestsToken,
  SessionPoolToken,
  StoreToken,
  UserAnswersToken,
  type AppDatabase,
  type Store,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { startRequests } from "../../../apps/web/src/lib/server/composition/wire-requests.ts";
import { startEffects, wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { verifyFakes } from "./verify-fakes.ts";
import { requirementSource } from "./support/requirement-source.ts";
import { storeDefineDrafts } from "../support/define-drafts.ts";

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
  // Milestone Inputs go through the session pool, which reads its sessions table.
  sessionsMigrations,
  // A replacement reads whether the work of the session is open.
  scoutsMigrations,
  fixLoopMigrations,
  shapingsMigrations,
  unitsMigrations,
  reviewsMigrations,
  // The units exit check reads the Verify runs of a plan phase.
  verifyMigrations,
  shippingMigrations,
];

const S1 = idOf("session", "s-1");

/** A flow with no gates and a change-iterations cap of 0, so the first counted return is over it. */
const LOOP_MANIFEST = `name: loop
phases:
${["define:specify", "plan:plan", "build:build"]
  .map((p) => {
    const [id, kind] = p.split(":");
    return `  - id: ${id}
    kind: ${kind}
    gate: self
    checks: []
    skills:
      main:
        required: [a]
        optional: []
    subagents: []
    fragments: {}`;
  })
  .join("\n")}
loops:
  change_iterations: 0
limits: {}
`;

type Order = "changes-first" | "requests-first" | "none";

/** Wires the app over `store`; disposing the app closes that connection. */
function wire(store: Store, ids: SequentialIdGenerator): Scope {
  return wireApp({
    bus: new InMemoryEventBus(),
    store,
    clock: new ManualClock(new Date(0)),
    ids,
    logger: noopLogger,
    tracer: noopTracer,
    forge: fakeForgeAdapters(),
    git: new InMemoryGit(),
    ...verifyFakes(),
    skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    agentProbe: new ScriptedAgentProbe({}),
    modelRegistry: new StaticModelRegistry([]),
    mainSessions: new FakeMainSessions(),
    referenceSources: [requirementSource],
  });
}

async function setup(order: Order = "none") {
  const ts = await createTestStore<AppDatabase>({ modules: MODULES });
  const ids = new SequentialIdGenerator();
  const app = wire(ts.db, ids);
  if (order === "changes-first") app.resolve(ChangesToken);
  if (order === "requests-first") {
    app.resolve(RequestsToken);
    app.resolve(UserAnswersToken);
  }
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
  return { ts, app, ids, projectId: added.value.id };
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

/** Stores `S1` as the main session of the change; answers the session repository. */
async function storeAsker(app: Scope, projectId: ProjectId, changeId: ChangeId) {
  const sessions = sqliteSessionRepository(app.resolve(StoreToken));
  await sessions.insert({
    id: S1,
    projectId,
    subject: { kind: "change", id: changeId },
    role: "main",
    generation: 1,
    taskId: `change:${changeId}`,
    cwd: "/w",
    work: { kind: "scout" },
    phaseKind: null,
    pack: null,
    priority: "normal",
    paused: false,
    createdAt: new Date(0),
  });
  return sessions;
}

/** Replaces `S1`; answers its successor. */
async function replaceAsker(app: Scope): Promise<SessionId> {
  const replaced = await app.resolve(SessionPoolToken).replace(S1);
  if (!replaced.ok) throw new Error(replaced.error.code);
  expect(replaced.value.session).not.toBe(S1);
  return replaced.value.session;
}

describe("requests composition", () => {
  for (const order of ["changes-first", "requests-first"] as const) {
    test(`Approved Define gate lets a change leave define (${order})`, async () => {
      const { ts, app, projectId } = await setup(order);
      await using _ts = ts;
      const change = await startChange(app, projectId);
      const delta = await app.resolve(DurableDocsToken).writeDelta({
        projectId,
        changeId: change.id,
        op: "add",
        kind: "product",
        content: { text: "P" },
      });
      expect(delta.ok).toBe(true);
      await storeDefineDrafts(app, projectId, change.id);
      const changes = app.resolve(ChangesToken);
      const refused = await changes.nextPhase(change.id, "user");
      expect(!refused.ok && refused.error.code).toBe("phase-incomplete");
      if (change.state.stage !== "started") throw new Error("not started");
      const { phaseId, kind, iteration } = change.state.phase;
      const requests = app.resolve(RequestsToken);
      const gate = await requests.open({
        projectId,
        kind: "define-gate",
        subject: { kind: "change", changeId: change.id },
        origin: { phaseId, phaseKind: kind, iteration },
        content: {
          ask: "Approve the spec?",
          whyNow: "Define is done",
          evidence: [
            { kind: "change", id: change.id, version: change.version },
            { kind: "requirement", id: change.id, version: 1 },
          ],
          ifNotAnswered: { blocking: true, onLater: "the change waits" },
        },
      });
      if (!gate.ok) throw new Error(gate.error.code);
      const view = await requests.get(gate.value.id);
      if (!view.ok) throw new Error(view.error.code);
      expect(view.value.evidence.map((e) => e.status)).toEqual(["current", "current"]);
      const answered = await app.resolve(UserAnswersToken).answer(gate.value.id, {
        optionId: "approve",
        contentVersion: view.value.contentVersion,
      });
      expect(answered.ok).toBe(true);
      const moved = await changes.nextPhase(change.id, "user");
      if (!moved.ok) throw new Error(moved.error.code);
      expect(moved.value.state.stage === "started" && moved.value.state.phase.phaseId).toBe("plan");
      await app.dispose();
    }, 5000);
  }

  test("Open gate of the phase that is left", async () => {
    const { ts, app, projectId } = await setup();
    await using _ts = ts;
    const change = await startChange(app, projectId);
    const changes = app.resolve(ChangesToken);
    const inPlan = await changes.nextPhase(change.id, "user");
    if (!inPlan.ok || inPlan.value.state.stage !== "started") throw new Error("not in plan");
    const { phaseId, kind, iteration } = inPlan.value.state.phase;
    expect(phaseId).toBe("plan");
    const requests = app.resolve(RequestsToken);
    const gate = requestOf("g-1", {
      projectId,
      kind: "plan-gate",
      subject: { kind: "change", changeId: change.id },
      origin: { phaseId, phaseKind: kind, iteration },
    });
    await sqliteRequestRepositories(ts.db).insert(gate, roundOf());
    const view = await requests.get(gate.id);
    if (!view.ok) throw new Error(view.error.code);
    const waiting = async () => (await requests.listWaiting(projectId)).map((r) => r.id);
    expect(await waiting()).toEqual([gate.id]);

    const back = await changes.returnToPhase(change.id, { phaseId: "define", reason: "r" }, "user");
    expect(back.ok).toBe(true);

    expect(await waiting()).toEqual([]);
    expect((await sqliteRequestRepositories(ts.db).get(gate.id))?.state).toMatchObject({
      stage: "withdrawn",
      reason: "the change returned to define",
    });
    const answered = await app.resolve(UserAnswersToken).answer(gate.id, {
      optionId: "approve",
      contentVersion: view.value.contentVersion,
    });
    expect(!answered.ok && answered.error.code).toBe("request-closed");
    await app.dispose();
  }, 5000);

  test("Open request shows waiting for you", async () => {
    const { ts, app, projectId } = await setup();
    await using _ts = ts;
    const change = await startChange(app, projectId);
    const opened = await openQuestion(app, projectId, change.id);
    const rows = await app.resolve(ChangesToken).listChanges(projectId);
    const row = rows.find((r) => r.id === change.id);
    expect(row?.status.status).toBe("waiting-for-you");
    expect(row?.status.reasons).toContainEqual({
      code: "open-request",
      detail: opened.content.ask,
    });
    await app.dispose();
  }, 5000);

  test("Answer reaches the asker and clears the draft", async () => {
    const { ts, app, projectId } = await setup();
    await using _ts = ts;
    const change = await startChange(app, projectId);
    const opened = await openQuestion(app, projectId, change.id);
    const drafts = app.resolve(DialogDraftsToken);
    const key = `request:${opened.id}`;
    await drafts.save(key, { optionId: "socket" });
    const view = await app.resolve(RequestsToken).get(opened.id);
    if (!view.ok) throw new Error(view.error.code);
    const answered = await app.resolve(UserAnswersToken).answer(opened.id, {
      optionId: "socket",
      contentVersion: view.value.contentVersion,
    });
    expect(answered.ok).toBe(true);
    await app.resolve(EffectDispatcherToken).runDue();
    const inputs = await app.resolve(InputQueueToken).list({ sessionId: S1 });
    expect(inputs.map((i) => i.class)).toEqual(["answer"]);
    expect(await drafts.get(key)).toBeUndefined();
    await app.dispose();
  }, 5000);

  test("Answer survives a stop right after its commit", async () => {
    const { ts, app, ids, projectId } = await setup();
    await using _ts = ts;
    const change = await startChange(app, projectId);
    const opened = await openQuestion(app, projectId, change.id);
    const view = await app.resolve(RequestsToken).get(opened.id);
    if (!view.ok) throw new Error(view.error.code);
    const answered = await app.resolve(UserAnswersToken).answer(opened.id, {
      optionId: "socket",
      contentVersion: view.value.contentVersion,
    });
    expect(answered.ok).toBe(true);
    const requestEffects = (scope: Scope) =>
      scope
        .resolve(StoreToken)
        .selectFrom("store_effects")
        .select(["state", "last_error"])
        .where("kind", "=", "requests.input")
        .execute();
    expect(await app.resolve(InputQueueToken).list({ sessionId: S1 })).toEqual([]);
    expect(await requestEffects(app)).toEqual([{ state: "pending", last_error: null }]);
    await app.dispose();
    const second = wire(openStore<AppDatabase>(ts.path), ids);
    await startEffects(second);
    await second.dispose();
    const third = wire(openStore<AppDatabase>(ts.path), ids);
    await startEffects(third);
    const inputs = await third.resolve(InputQueueToken).list({ sessionId: S1 });
    expect(inputs.map((i) => i.class)).toEqual(["answer"]);
    expect(await requestEffects(third)).toEqual([{ state: "done", last_error: null }]);
    await third.dispose();
  }, 5000);

  test("Successor replies", async () => {
    const { ts, app, projectId } = await setup();
    await using _ts = ts;
    const change = await startChange(app, projectId);
    await storeAsker(app, projectId, change.id);
    const opened = await openQuestion(app, projectId, change.id);
    const successor = await replaceAsker(app);
    const requests = app.resolve(RequestsToken);
    expect((await requests.reply(opened.id, successor, "go on")).ok).toBe(true);
    const late = await requests.reply(opened.id, S1, "late");
    expect(late.ok ? "ok" : late.error.code).toBe("not-the-asker");
    await app.dispose();
  }, 5000);

  test("Asker replaced while the answer is on its way", async () => {
    const { ts, app, projectId } = await setup();
    await using _ts = ts;
    const change = await startChange(app, projectId);
    const sessions = await storeAsker(app, projectId, change.id);
    const requests = app.resolve(RequestsToken);
    const opened = await requests.open({
      ...question(projectId, change.id),
      kind: "scope-decision",
    });
    if (!opened.ok) throw new Error(opened.error.code);
    const view = await requests.get(opened.value.id);
    if (!view.ok) throw new Error(view.error.code);
    const answered = await app.resolve(UserAnswersToken).answer(opened.value.id, {
      optionId: "socket",
      contentVersion: view.value.contentVersion,
    });
    expect(answered.ok).toBe(true);
    expect(await app.resolve(InputQueueToken).list({ sessionId: S1 })).toEqual([]);
    const successor = await replaceAsker(app);

    const dispatcher = app.resolve(EffectDispatcherToken);
    await dispatcher.runDue();
    await app
      .resolve(StoreToken)
      .updateTable("store_effects")
      .set({ state: "pending" })
      .where("kind", "=", "requests.input")
      .execute();
    expect(await dispatcher.runDue()).toBe(1);

    const answersOf = async (sessionId: SessionId) =>
      (await app.resolve(InputQueueToken).list({ sessionId })).filter((i) => i.class === "answer");
    expect(await answersOf(S1)).toEqual([]);
    const [answer, ...more] = await answersOf(successor);
    if (answer === undefined) throw new Error("no answer at the successor");
    expect(more).toEqual([]);
    expect(await sessions.triggerOf(answer.id)).toMatchObject({
      sessionId: successor,
      trigger: { kind: "answer", id: `request:${opened.value.id}:answer` },
    });
    await app.dispose();
  }, 5000);

  test("Abandoning a change withdraws its requests", async () => {
    const { ts, app, projectId } = await setup();
    await using _ts = ts;
    const change = await startChange(app, projectId);
    const opened = await openQuestion(app, projectId, change.id);
    const abandoned = await app.resolve(ChangesToken).abandon(change.id, "user");
    expect(abandoned.ok).toBe(true);
    const view = await app.resolve(RequestsToken).get(opened.id);
    expect(view.ok && view.value.state.stage).toBe("withdrawn");
    await app.dispose();
  }, 5000);

  for (const order of ["changes-first", "requests-first"] as const) {
    test(`Iteration cap raises a stored Stuck request (${order})`, async () => {
      const { ts, app, projectId } = await setup(order);
      await using _ts = ts;
      const installed = await app.resolve(PacksToken).install({
        source: { kind: "git", url: "https://example.test/loop.git", ref: "main" },
        snapshot: {
          revision: "r1",
          files: [file("manifest.yaml", LOOP_MANIFEST), file("skills/a/SKILL.md", skillMd("a"))],
        },
      });
      expect(installed.ok).toBe(true);
      const switched = await app
        .resolve(ProjectsToken)
        .changeSettings(projectId, 1, { workflowPack: "loop" });
      expect(switched.ok).toBe(true);
      const change = await startChange(app, projectId);
      const changes = app.resolve(ChangesToken);
      for (const phase of ["plan", "build"]) {
        const moved = await changes.nextPhase(change.id, "user");
        if (!moved.ok) throw new Error(`${phase}: ${moved.error.code}`);
      }
      const returned = await changes.returnToPhase(
        change.id,
        { phaseId: "define", reason: "the spec is wrong" },
        "user",
      );
      if (!returned.ok) throw new Error(returned.error.code);
      if (returned.value.kind !== "stuck-raised") throw new Error(returned.value.kind);
      const waiting = await app.resolve(RequestsToken).listWaiting(projectId);
      expect(waiting.map((r) => [r.id, r.kind])).toEqual([[returned.value.requestId, "stuck"]]);
      await app.dispose();
    }, 5000);
  }
});
