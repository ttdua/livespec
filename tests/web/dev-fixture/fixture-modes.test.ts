import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { safeParse } from "valibot";
import { idOf } from "@livespec/contracts";
import { testAppConfig } from "@livespec/config/testing";
import type { Scope } from "@livespec/di";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import { createPhaseTimer, type PhaseTimer } from "./support.ts";
import {
  setDevComposer,
  resetAppScopeForTest,
} from "../../../apps/web/src/lib/server/composition/app-scope.ts";
import { seedBoardScenario } from "../../../apps/web/src/lib/features/dev-fixture/server/board-seed.ts";
import { boardSeedPorts } from "../../../apps/web/src/lib/features/dev-fixture/server/board-seed-ports.ts";
import { seedChatOn } from "../../../apps/web/src/lib/features/dev-fixture/server/chat-seed.ts";
import { chatSeedPorts } from "../../../apps/web/src/lib/features/dev-fixture/server/chat-seed-ports.ts";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  devFixtureAdapters,
  fixtureHandles,
} from "../../../apps/web/src/lib/features/dev-fixture/server/handles.ts";
import { createFixtureClock } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-clock.ts";
import { ensureFixtureModel } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-model.ts";
import { seedProjectsOn } from "../../../apps/web/src/lib/features/dev-fixture/server/seed-projects.ts";
import { resetFixtureState } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts";
import {
  seedAccountsSchema,
  seedCloneSchema,
  seedConnectionSchema,
} from "../../../apps/web/src/lib/features/dev-fixture/schemas/seed.ts";
import {
  AppSettingsToken,
  BoardToken,
  ChangesToken,
  GitToken,
  GiteaForgeFactoryToken,
  GithubForgeFactoryToken,
  ChatServiceToken,
  ChatVersionsToken,
  CloneJobsToken,
  ConnectionsViewToken,
  EnvironmentProbeToken,
  ModelPoolsToken,
  OrchestratorToken,
  ProjectForgeToken,
  ProjectsToken,
  RoutingLogToken,
  RepositorySearchToken,
  StoreToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";

let dir = "";
let app: Scope | undefined;
/** Set by the compose-heavy tests: a run over 1 s logs its phases, so a CI timeout names the slow one (#198). */
let timing: { readonly name: string; readonly timer: PhaseTimer } | undefined;
const timePhases = (name: string): PhaseTimer => {
  const timer = createPhaseTimer({ thresholdMs: 1000 });
  timing = { name, timer };
  return timer;
};

const wallClock = fixtureHandles().clock;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "livespec-fixture-"));
});
afterEach(async () => {
  fixtureHandles().clock = wallClock;
  const current = timing;
  timing = undefined;
  try {
    current?.timer.mark("afterEach: dispose");
    await app?.dispose();
    app = undefined;
    current?.timer.mark("afterEach: rm");
    // Phase entries materialise skills read-only; make them removable.
    await Bun.$`chmod -R u+w ${dir}`.quiet().nothrow();
    await rm(dir, { recursive: true, force: true });
  } finally {
    const slow = current?.timer.report();
    if (slow !== undefined) console.warn(`slow phases of "${current?.name}": ${slow}`);
  }
});

const config = () =>
  testAppConfig({ dataDir: dir, storage: { databasePath: join(dir, "livespec.db") } });

const boardSeams = ({
  mainSessions,
  statusSignals,
  shapingSignals,
  gateStatus,
  gateConditions,
  unitsExitCheck,
  reviewsExitCheck,
  decorateBoardService,
  decorateChatService,
  decorateChatVersions,
  decorateReferenceSearch,
}: ReturnType<typeof devFixtureAdapters>) => ({
  ...(decorateChatService === undefined ? {} : { decorateChatService }),
  ...(decorateChatVersions === undefined ? {} : { decorateChatVersions }),
  ...(decorateReferenceSearch === undefined ? {} : { decorateReferenceSearch }),
  ...(mainSessions === undefined ? {} : { mainSessions }),
  ...(statusSignals === undefined ? {} : { statusSignals }),
  ...(shapingSignals === undefined ? {} : { shapingSignals }),
  ...(gateStatus === undefined ? {} : { gateStatus }),
  ...(gateConditions === undefined ? {} : { gateConditions }),
  ...(unitsExitCheck === undefined ? {} : { unitsExitCheck }),
  ...(reviewsExitCheck === undefined ? {} : { reviewsExitCheck }),
  ...(decorateBoardService === undefined ? {} : { decorateBoardService }),
});

async function composeWith(env: Record<string, string>): Promise<Scope> {
  const adapters = devFixtureAdapters(env);
  const { dialogItemSources, decorateAttention, decorateWaitingRequests } = adapters;
  const { forge, forgeFactories, git, clock, environment, modelRegistry } = adapters;
  const { wrapProjects } = adapters;
  app = await composeApp(config(), {
    input: { argv: [], env: {}, platform: process.platform, home: "/home/u" },
    home: "/home/u",
    env: {},
    keychain: new InMemoryKeychain(),
    ui: {
      dialogItemSources,
      ...(decorateAttention === undefined ? {} : { decorateAttention }),
      ...(decorateWaitingRequests === undefined ? {} : { decorateWaitingRequests }),
      ...boardSeams(adapters),
    },
    ...(forge === undefined ? {} : { forge }),
    ...(forgeFactories === undefined ? {} : { forgeFactories }),
    ...(git === undefined ? {} : { git }),
    ...(clock === undefined ? {} : { clock }),
    ...(environment === undefined ? {} : { environment }),
    ...(modelRegistry === undefined ? {} : { modelRegistry }),
    ...(wrapProjects === undefined ? {} : { wrapProjects }),
  });
  return app;
}

const wait = async (probe: () => boolean | Promise<boolean>): Promise<void> => {
  for (let i = 0; i < 200; i++) {
    if (await probe()) return;
    await Bun.sleep(10);
  }
  throw new Error("timed out");
};

describe("fixture modes", () => {
  test("flag off: only the dialog and usage fixtures, no adapter override", () => {
    const adapters = devFixtureAdapters({});
    expect(Object.keys(adapters).toSorted()).toEqual(["decorateUsageReports", "dialogItemSources"]);
    expect(Object.keys(devFixtureAdapters({ LIVESPEC_DEV_FIXTURE: "0" })).length).toBe(2);
  });

  test("flag off: the composed app binds the real forge factories and git", async () => {
    const scope = await composeWith({});
    const handles = fixtureHandles();
    expect(scope.resolve(GithubForgeFactoryToken)).not.toBe(handles.forge.factories.github);
    expect(scope.resolve(GiteaForgeFactoryToken)).not.toBe(handles.forge.factories.gitea);
    expect(scope.resolve(GitToken)).not.toBe(handles.git.git);
  });

  test("flag on: the composed app binds the fixture factories and git", async () => {
    const scope = await composeWith({ LIVESPEC_DEV_FIXTURE: "1" });
    const handles = fixtureHandles();
    expect(scope.resolve(GithubForgeFactoryToken)).toBe(handles.forge.factories.github);
    expect(scope.resolve(GiteaForgeFactoryToken)).toBe(handles.forge.factories.gitea);
    expect(scope.resolve(GitToken)).toBe(handles.git.git);
  });

  test("a seed naming an unknown failure code is refused by the schema", () => {
    expect(safeParse(seedCloneSchema, { behaviour: "fail:bogus" }).success).toBe(false);
    expect(safeParse(seedCloneSchema, { behaviour: "fail:unauthorized" }).success).toBe(true);
    expect(
      safeParse(seedCloneSchema, { behaviour: "fail:unauthorized", later: "succeed" }).success,
    ).toBe(true);
    expect(safeParse(seedCloneSchema, { behaviour: "hold-at:40:2000" }).success).toBe(false);
    expect(safeParse(seedCloneSchema, { behaviour: "pause-at:40" }).success).toBe(true);
    expect(safeParse(seedAccountsSchema, { github: [], gitea: [], ghFails: "bogus" }).success).toBe(
      false,
    );
    expect(safeParse(seedConnectionSchema, { ref: "r", scopes: [], checkFails: "x" }).success).toBe(
      false,
    );
  });

  test("flag on: every override is present", () => {
    const adapters = devFixtureAdapters({ LIVESPEC_DEV_FIXTURE: "1" });
    expect(Object.keys(adapters).toSorted()).toEqual([
      "agentProbe",
      "agentSandbox",
      "agentSessions",
      "clock",
      "decorateAttention",
      "decorateBoardService",
      "decorateChatService",
      "decorateChatVersions",
      "decoratePlanApprovals",
      "decorateReferenceSearch",
      "decorateSettingsServices",
      "decorateTimelineService",
      "decorateUsageReports",
      "decorateWaitingRequests",
      "dialogItemSources",
      "effectHandlers",
      "environment",
      "forge",
      "forgeFactories",
      "gateConditions",
      "gateStatus",
      "git",
      "holderSources",
      "mainSessions",
      "mcpLibrary",
      "modelRegistry",
      "providerCatalog",
      "referenceSources",
      "reviewsExitCheck",
      "sessionScratch",
      "shapingSignals",
      "skillFolderRoots",
      "specInit",
      "statusSignals",
      "unitsExitCheck",
      "wrapProjects",
    ]);
  });

  test("flag off: the composed app probes the real machine, not the fixture", async () => {
    const scope = await composeWith({});
    fixtureHandles().environment.setGitOutput("git version 0.0.1");
    const real = await scope.resolve(EnvironmentProbeToken).gitVersion();
    expect(real).not.toBe("git version 0.0.1");
    fixtureHandles().environment.reset();
  });

  test("flag on: seeds drive the composed app and reset restores the fresh state", async () => {
    const phase = timePhases("seeds drive the composed app").mark;
    phase("compose");
    const scope = await composeWith({ LIVESPEC_DEV_FIXTURE: "1" });
    const handles = fixtureHandles();
    phase("first reset");
    await resetFixtureState(scope, handles);
    phase("connect");

    expect(await scope.resolve(EnvironmentProbeToken).gitVersion()).toBe("git version 2.45.1");
    handles.forge.seedAccounts({ github: ["bob"], gitea: [] });
    const ref = "github:github.com:bob";
    const view = scope.resolve(ConnectionsViewToken);
    const connected = await view.connect(ref);
    expect(connected.ok).toBe(true);
    phase("add model");
    handles.models.add("anthropic/claude-opus-5");
    const pools = scope.resolve(ModelPoolsToken);
    await pools.registerProvider({ kind: "builtin", id: "anthropic", name: "Anthropic" });
    const model = await pools.addOrchestratorModel("anthropic/claude-opus-5");
    expect(model.ok).toBe(true);
    for (const url of handles.forge.addRepositories(ref, [{ name: "acme/api" }])) {
      handles.git.know(url);
    }
    handles.git.setBehaviour("pause-at:40");

    phase("search and add project");
    const found = await scope
      .resolve(RepositorySearchToken)
      .search({ connection: ref, text: "api" });
    expect(found.ok && found.value.length).toBe(1);
    const added = await scope.resolve(ProjectsToken).add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
      integrationBranch: "main",
      connection: ref,
      orchestratorModel: { agentId: "pi-ai", modelId: "anthropic/claude-opus-5" },
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    const connection = (await view.list()).connections.find((c) => c.ref === ref);
    if (connection === undefined) throw new Error("connection vanished");
    const jobs = scope.resolve(CloneJobsToken);
    phase("clone to 40%");
    jobs.start(added.value, connection);
    await wait(() => jobs.state(added.value.id)?.percent === 40);
    expect(handles.counters.snapshot().tokenReads).toBeGreaterThan(0);

    handles.plans.add(idOf("change", "seeded"));
    phase("second reset");
    await resetFixtureState(scope, handles);
    phase("fresh-state checks");
    expect(handles.counters.snapshot()).toEqual({
      ghCalls: 0,
      scopeChecks: 0,
      tokenReads: 0,
      projectLists: 0,
      forgeLists: 0,
      forgeReads: 0,
    });

    expect(handles.plans.size).toBe(0);
    expect(jobs.state(added.value.id)).toBeUndefined();
    expect(await scope.resolve(ProjectsToken).list()).toEqual([]);
    expect(await scope.resolve(ModelPoolsToken).listOrchestrator()).toEqual([]);
    expect((await view.list()).connections).toEqual([]);
    expect((await view.accounts()).accounts).toEqual([]);
    expect((await scope.resolve(AppSettingsToken).get()).value.projectsRoot).toBe(
      "/home/u/ls_projects",
    );
  });

  test("seeded projects created in the same instant list in seed order", async () => {
    const handles = fixtureHandles();
    handles.clock = createFixtureClock(() => 1_000);
    for (let round = 0; round < 20; round++) {
      const scope = await composeWith({ LIVESPEC_DEV_FIXTURE: "1" });
      await resetFixtureState(scope, handles);
      await seedProjectsOn(
        scope.resolve(ProjectsToken),
        {
          repositories: [
            { name: "acme/api", connection: "conn-1" },
            { name: "acme/web", connection: "conn-1" },
          ],
        },
        await ensureFixtureModel(scope.resolve(ModelPoolsToken)),
      );
      const listed = await scope.resolve(ProjectsToken).list();
      expect(listed.map((p) => p.repo.name)).toEqual(["api", "web"]);
      await app?.dispose();
      app = undefined;
    }
  });

  test("projectLists counts ProjectService.list calls", async () => {
    const scope = await composeWith({ LIVESPEC_DEV_FIXTURE: "1" });
    const handles = fixtureHandles();
    handles.counters.reset();
    await scope.resolve(ProjectsToken).list();
    await scope.resolve(ProjectsToken).list();
    expect(handles.counters.snapshot().projectLists).toBe(2);
  });

  test("flag on: seedBoard drives the real services, counts reads and reset clears the board", async () => {
    const phase = timePhases("seedBoard drives the real services").mark;
    phase("compose");
    const handles = fixtureHandles();
    handles.clock = createFixtureClock(() => 1_000);
    const scope = await composeWith({ LIVESPEC_DEV_FIXTURE: "1" });
    setDevComposer(async () => scope);
    phase("first reset");
    await resetFixtureState(scope, handles);
    phase("seed missing-pack");
    const seeded = await seedBoardScenario(boardSeedPorts(scope, handles), {
      scenario: "missing-pack",
    });
    const board = scope.resolve(BoardToken);
    expect(
      (await board.read(seeded.projectId)).changes.flatMap((g) => g.rows).map((r) => r.name),
    ).toEqual(["per-ip-cap"]);
    expect(handles.board.current?.calls()).toEqual({ reads: 1, versions: 0 });
    phase("seed flow-order");
    const flow = await seedBoardScenario(boardSeedPorts(scope, handles), {
      scenario: "flow-order",
    });
    const labels = (await board.read(flow.projectId)).changes.map((g) => g.label);
    expect(labels).toEqual(["Not started", "Define", "Build", "Closed"]);
    phase("seed ordering twice");
    const orderedNames = async (): Promise<string[]> => {
      const seededOrdering = await seedBoardScenario(boardSeedPorts(scope, handles), {
        scenario: "ordering",
      });
      const read = await board.read(seededOrdering.projectId);
      return read.changes.flatMap((g) => g.rows).map((r) => r.name);
    };
    expect(await orderedNames()).toEqual(["beta", "gamma", "alpha"]);
    await resetFixtureState(scope, handles);
    expect(await orderedNames()).toEqual(["beta", "gamma", "alpha"]);
    phase("seed the other scenarios");
    for (const scenario of ["reasons", "shapings", "actions", "count"] as const) {
      await seedBoardScenario(boardSeedPorts(scope, handles), { scenario, count: 3 });
    }
    await handles.signals.set({
      projectId: flow.projectId,
      changeId: idOf("change", flow.ids["auth-refresh"] ?? ""),
      reasons: [{ code: "open-request" }],
    });
    expect((await handles.signals.changes.signals(flow.projectId)).size).toBe(1);
    phase("second reset");
    await resetFixtureState(scope, handles);
    phase("cleared-board checks");
    expect((await handles.signals.changes.signals(flow.projectId)).size).toBe(0);
    expect(await scope.resolve(ChangesToken).listChanges(flow.projectId)).toEqual([]);
    resetAppScopeForTest();
  });
});

describe("dev fixture chat", () => {
  test("flag on: seedChat over the composed app, the project forge, counters and reset", async () => {
    const scope = await composeWith({ LIVESPEC_DEV_FIXTURE: "1" });
    const handles = fixtureHandles();
    setDevComposer(async () => scope);
    await resetFixtureState(scope, handles);
    const input = {
      changes: [{ name: "build-change", phase: "build" }],
      requests: [{ change: "build-change", ask: "Ship it?", whyNow: "Blocks the build" }],
      forgeItems: [{ number: 12, kind: "issue", title: "Rate limit bug", state: "open" }],
      messages: [
        { author: "user", text: "see {change:build-change}", routing: { decision: "reply" } },
        { author: "user", text: "thread reply", thread: "change:build-change" },
      ],
    } as const;
    const seeded = await seedChatOn(chatSeedPorts(scope, handles), input);
    const forge = await scope.resolve(ProjectForgeToken).forProject(seeded.projectId);
    expect(forge.ok).toBe(true);
    if (!forge.ok) return;
    const items = await forge.value.forge.listOpenItems(forge.value.repo);
    expect(items.ok && items.value.map((i) => i.number)).toEqual([12]);
    expect(handles.counters.snapshot().forgeLists).toBe(1);
    const chat = scope.resolve(ChatServiceToken);
    const page = await chat.messages(seeded.projectId);
    // The unavailable model source adds its own orchestrator notice; count the user's messages.
    expect(page.ok && page.value.entries.filter((e) => e.message.author === "user")).toHaveLength(
      2,
    );
    expect(handles.chat.calls().listMessages).toBe(1);

    const unavailable = await seedChatOn(chatSeedPorts(scope, handles), {
      ...input,
      repo: "chat-down",
      forge: "unavailable",
    });
    const down = await scope.resolve(ProjectForgeToken).forProject(unavailable.projectId);
    expect(!down.ok && down.error.code).toBe("unavailable");

    await resetFixtureState(scope, handles);
    expect(handles.chat.calls()).toEqual({
      listMessages: 0,
      resolveMany: 0,
      related: 0,
      versions: 0,
    });
    expect(handles.counters.snapshot().forgeLists).toBe(0);
    const left = await scope.resolve(ChatServiceToken).messages(seeded.projectId);
    expect(left.ok && left.value.entries).toEqual([]);
    resetAppScopeForTest();
  });

  test("flag on: posts and routing show in the chat, stream reads are counted, reset clears all chat state", async () => {
    const scope = await composeWith({ LIVESPEC_DEV_FIXTURE: "1" });
    const handles = fixtureHandles();
    setDevComposer(async () => scope);
    await resetFixtureState(scope, handles);
    const seeded = await seedChatOn(chatSeedPorts(scope, handles), { messages: [] });
    // what the chatPost and chatRoute commands do
    const posted = await scope
      .resolve(OrchestratorToken)
      .postUserMessage({ projectId: seeded.projectId, text: "hello", key: "live-1" });
    expect(posted.ok).toBe(true);
    if (!posted.ok) return;
    const routed = await scope.resolve(RoutingLogToken).record({
      projectId: seeded.projectId,
      messageId: posted.value.id,
      routing: { decision: "reply" },
      reason: "routed by the fixture",
      evidence: ["fixture"],
    });
    expect(routed.ok).toBe(true);
    const page = await scope.resolve(ChatServiceToken).messages(seeded.projectId);
    const entry = page.ok
      ? page.value.entries.find((e) => e.message.id === posted.value.id)
      : undefined;
    expect(entry?.routing?.current.decision).toBe("reply");

    // a stream read is counted per yielded value, not per bus event
    handles.chat.reset();
    const abort = new AbortController();
    const stream = scope.resolve(ChatVersionsToken).watch(seeded.projectId, abort.signal);
    await stream.next();
    expect(handles.chat.calls().versions).toBe(1);
    abort.abort();
    await stream.return(undefined);
    const after = handles.chat.calls().versions;
    await scope.resolve(OrchestratorToken).postUserMessage({
      projectId: seeded.projectId,
      text: "again",
      key: "live-2",
    });
    expect(handles.chat.calls().versions).toBe(after);

    // the reset leaves no chat state behind
    const store = scope.resolve(StoreToken);
    const linked = await scope.resolve(RoutingLogToken).record({
      projectId: seeded.projectId,
      messageId: "msg-linked",
      routing: { decision: "attach", changeId: idOf("change", "c1"), issues: [12] },
      reason: "routed by the fixture",
      evidence: ["fixture"],
    });
    expect(linked.ok).toBe(true);
    await store
      .insertInto("orchestrator_issue_labels")
      .values({ project_id: seeded.projectId, issue: 12, label: "livespec:c1" })
      .execute();
    await store.insertInto("orchestrator_own_requests").values({ request_id: "r" }).execute();
    await store
      .insertInto("orchestrator_pending_scope_decisions")
      .values({ project_id: seeded.projectId, idempotency_key: "k", change_id: "c1" })
      .execute();
    await store
      .insertInto("orchestrator_undelivered_events")
      .values({ project_id: seeded.projectId, event_id: "e1", route: "{}" })
      .execute();
    await store
      .insertInto("orchestrator_clarifications")
      .values({
        project_id: seeded.projectId,
        message_id: "msg-1",
        attempt: 2,
        question_id: "msg-2",
        choices: "[]",
      })
      .execute();
    await resetFixtureState(scope, handles);
    const db = scope.resolve(StoreToken);
    for (const table of [
      "orchestrator_chat_messages",
      "orchestrator_own_requests",
      "orchestrator_pending_scope_decisions",
      "orchestrator_undelivered_events",
      "orchestrator_issue_labels",
      "orchestrator_clarifications",
      "routing_records",
      "routing_issue_links",
    ] as const) {
      expect(await db.selectFrom(table).selectAll().execute()).toEqual([]);
    }
    const linkEffects = db
      .selectFrom("store_effects")
      .selectAll()
      .where("kind", "=", "routing.issue-link");
    expect(await linkEffects.execute()).toEqual([]);
    expect(handles.chat.calls().versions).toBe(0);
    resetAppScopeForTest();
  });
});
