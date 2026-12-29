import { describe, expect, test } from "bun:test";
import { FakeMainSessions } from "@livespec/changes/fakes";
import {
  idOf,
  type ChangeId,
  type DomainEvent,
  type FindingId,
  type ProjectId,
  type RequestId,
  type UnitId,
} from "@livespec/contracts";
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
import { installBundledPacks } from "@livespec/packs";
import { verifyMigrations } from "@livespec/repo-git";
import { sqliteReviewRepositories } from "@livespec/reviews";
import { sqliteUnitRepositories } from "@livespec/units";
import { sessionsMigrations } from "@livespec/session-pool";
import { file, skillMd } from "@livespec/skills/testing";
import { openStore } from "@livespec/store";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import { ManualScheduler } from "@livespec/usage/testing";
import {
  AppSettingsToken,
  ChangesToken,
  EffectDispatcherToken,
  EventBusToken,
  InputQueueToken,
  McpOriginToken,
  PacksToken,
  ProjectsToken,
  RepoWorkspaceToken,
  RequestsToken,
  ReviewsToken,
  SessionPoolToken,
  ShapingsToken,
  StoreToken,
  UnitsToken,
  UserAnswersToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { startRequests } from "../../../apps/web/src/lib/server/composition/wire-requests.ts";
import { startReviews } from "../../../apps/web/src/lib/server/composition/wire-reviews.ts";
import { startUnits } from "../../../apps/web/src/lib/server/composition/wire-units.ts";
import { startEffects, wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";
import {
  findingOf as findingIn,
  roundOf,
} from "../../../packages/reviews/tests/testing/builders.ts";
import { must } from "../../../packages/changes/tests/server/test-support.ts";
import { MODULES } from "../support/app-modules.ts";
import {
  createWorld,
  mainSessionOf,
  ScriptedAcpSessions,
  seedChange,
  seedProject,
  startChange,
  until,
  wireSessions,
  type SessionWorld,
} from "../support/sessions.ts";
import { verifyFakes } from "./verify-fakes.ts";

/** Self-gated define (spec review), build and review (whole-change review) phases. */
const REVIEWS_MANIFEST = `name: reviews
phases:
${[
  ["define", "specify"],
  ["build", "build"],
  ["review", "review"],
  ["ship", "ship"],
]
  .map(
    ([id, kind]) => `  - id: ${id}
    kind: ${kind}
    gate: self
    checks: []
    skills:
      main:
        required: [a]
        optional: []
    subagents: []
    fragments: {}`,
  )
  .join("\n")}
loops: {}
limits: {}
`;

const REMOTE = "https://example.test/acme/api.git";

type World = {
  ts: TestStore<AppDatabase>;
  git: InMemoryGit;
  app: Scope;
  bus: InMemoryEventBus;
  mains: FakeMainSessions;
  ids: SequentialIdGenerator;
  projectId: ProjectId;
};

type Order = "reviews" | "requests" | "units" | "changes" | "none";

/** Resolves one of the services the reviews adapters cross. */
const RESOLVE: Record<Exclude<Order, "none">, (app: Scope) => unknown> = {
  reviews: (app) => app.resolve(ReviewsToken),
  requests: (app) => app.resolve(RequestsToken),
  units: (app) => app.resolve(UnitsToken),
  changes: (app) => app.resolve(ChangesToken),
};

function wire(
  store: TestStore<AppDatabase>["db"],
  git: InMemoryGit,
  scheduler?: ManualScheduler,
  mains = new FakeMainSessions(),
  ids = new SequentialIdGenerator(),
) {
  const bus = new InMemoryEventBus();
  const app = wireApp({
    bus,
    store,
    clock: new ManualClock(new Date(0)),
    ids,
    logger: noopLogger,
    tracer: noopTracer,
    forge: fakeForgeAdapters(),
    git,
    ...verifyFakes(),
    skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    mainSessions: mains,
    ...(scheduler === undefined ? {} : { scheduler }),
  });
  return { app, bus, mains, ids };
}

async function setup(order: Order = "none", scheduler?: ManualScheduler): Promise<World> {
  const ts = await createTestStore<AppDatabase>({
    modules: [...MODULES, sessionsMigrations, verifyMigrations],
  });
  const git = new InMemoryGit();
  git.createRemote(REMOTE, { "README.md": "x" });
  const { app, bus, mains, ids } = wire(ts.db, git, scheduler);
  if (order !== "none") RESOLVE[order](app);
  startRequests(app);
  await startUnits(app);
  await startReviews(app);
  await app.resolve(AppSettingsToken).ensure("/home/u");
  await installBundledPacks(app.resolve(PacksToken));
  const installed = await app.resolve(PacksToken).install({
    source: { kind: "git", url: "https://example.test/reviews.git", ref: "main" },
    snapshot: {
      revision: "r1",
      files: [file("manifest.yaml", REVIEWS_MANIFEST), file("skills/a/SKILL.md", skillMd("a"))],
    },
  });
  if (!installed.ok) throw new Error(installed.error.code);
  const projects = app.resolve(ProjectsToken);
  const added = await projects.add({
    repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
    integrationBranch: "main",
    connection: "conn-1",
    orchestratorModel: { agentId: idOf("agent", "agent-1"), modelId: "m-1" },
  });
  if (!added.ok) throw new Error(added.error.code);
  // `build`: a follow-up change may start while the change it depends on is open.
  const switched = await projects.changeSettings(added.value.id, 1, {
    workflowPack: "reviews",
    dependencyBlock: "build",
  });
  if (!switched.ok) throw new Error(switched.error.code);
  const cloned = await git.clone(REMOTE, added.value.clonePath);
  if (!cloned.ok) throw new Error(cloned.error.code);
  return { ts, git, app, bus, mains, ids, projectId: added.value.id };
}

async function dispose(w: World): Promise<void> {
  await w.app.dispose();
  await w.ts.dispose();
}

/** A started change walked to `phaseId`. */
async function changeIn(w: World, phaseId: string, base = "per-ip-cap"): Promise<ChangeId> {
  const changes = w.app.resolve(ChangesToken);
  const created = await changes.create(
    { projectId: w.projectId, base, context: { summary: "Cap per IP" } },
    "user",
  );
  if (!created.ok) throw new Error(created.error.code);
  const started = await changes.start(created.value.id, "user");
  if (!started.ok) throw new Error(started.error.code);
  await openChangeBranch(w, base);
  for (;;) {
    const got = await changes.get(created.value.id);
    if (!got.ok || got.value.state.stage !== "started") throw new Error("not started");
    if (got.value.state.phase.phaseId === phaseId) return created.value.id;
    const moved = await changes.nextPhase(created.value.id, "user");
    if (!moved.ok) throw new Error(`${phaseId}: ${moved.error.code}`);
  }
}

/** Opens the change worktree, so the change branch has a head. */
async function openChangeBranch(w: World, change: string): Promise<void> {
  const project = await w.app.resolve(ProjectsToken).get(w.projectId);
  if (!project.ok) throw new Error(project.error.code);
  const clone = project.value.clonePath;
  const root = clone.slice(0, clone.length - "/acme/api".length);
  const opened = await w.app
    .resolve(RepoWorkspaceToken)
    .openChange({ root, owner: "acme", repo: "api", change }, { from: "main" });
  if (!opened.ok) throw new Error(opened.error.code);
}

/** Stores one unit of the change whose latest finish is green and merged. */
async function seedMergedUnit(
  w: World,
  changeId: ChangeId,
  unit: { name: string; files: string[] },
): Promise<UnitId> {
  const repo = sqliteUnitRepositories(w.ts.db);
  const unitId = idOf("unit", `unit-${unit.name}`);
  const plan = { changeId, projectId: w.projectId, changeName: "build-cap", version: 1 };
  if (!(await repo.savePlan(plan, 0))) throw new Error("plan not saved");
  await repo.putUnits([
    {
      id: unitId,
      changeId,
      name: unit.name,
      position: 0,
      contract: { covers: [], scenarios: [], files: unit.files, depends: [], verify: "bun test" },
      classification: { difficulty: "low", tags: [], buildMode: "inline", buildModeBy: "user" },
      digest: "d",
      dropped: false,
      budgetFrom: 0,
    },
  ]);
  const green = { outcome: "green", exitCode: 0, outputTail: "" } as const;
  await repo.appendReceipt({
    unitId,
    seq: 1,
    kind: "finish",
    digest: "d",
    sha: "unit-head",
    run: green,
    round: 1,
    outcome: "green",
    commits: [],
    merge: { sha: "merge-sha" },
    changeRun: green,
    actor: "agent",
    at: new Date(0),
  });
  return unitId;
}

const FINDING = {
  severity: "major",
  category: "defect",
  title: "Missing index",
  location: { kind: "file", path: "src/db.ts", line: 4 },
  evidence: "scan on every request",
  fix: "add an index",
};

/** Opens a round on the change, submits one finding and optionally completes the round. */
async function openFinding(
  w: World,
  changeId: ChangeId,
  opts: { subject?: unknown; complete?: boolean; finding?: Record<string, unknown> } = {},
): Promise<FindingId> {
  const reviews = w.app.resolve(ReviewsToken);
  const round = await reviews.openRound({
    changeId,
    subject: opts.subject ?? { kind: "change" },
    reviewerSession: "reviewer-1",
  });
  if (!round.ok) throw new Error(round.error.code);
  const submitted = await reviews.submitFindings(round.value.id, [{ ...FINDING, ...opts.finding }]);
  if (!submitted.ok) throw new Error(submitted.error.code);
  const [finding] = submitted.value.accepted;
  if (finding === undefined) throw new Error(JSON.stringify(submitted.value.refused));
  if (opts.complete === true) {
    const done = await reviews.completeReview(round.value.id);
    if (!done.ok) throw new Error(done.error.code);
  }
  return finding.id;
}

const DECISION = {
  reason: "Out of this change's scope",
  changeName: "db-index",
  shapingTitle: "Index strategy",
  consequences: {
    "fix-here": "fixed in this change",
    "new-change": "a new change fixes it",
    shaping: "a Shaping decides",
    skip: "nothing is done",
  },
};

async function requestDecision(w: World, findingId: FindingId): Promise<RequestId> {
  const decided = await w.app.resolve(ReviewsToken).requestFindingDecision(findingId, DECISION);
  if (!decided.ok) throw new Error(decided.error.code);
  return decided.value.requestId;
}

async function answer(w: World, requestId: RequestId, optionId: string): Promise<void> {
  const view = await w.app.resolve(RequestsToken).get(requestId);
  if (!view.ok) throw new Error(view.error.code);
  const answered = await w.app.resolve(UserAnswersToken).answer(requestId, {
    optionId,
    contentVersion: view.value.contentVersion,
  });
  if (!answered.ok) throw new Error(answered.error.code);
}

async function findingOf(w: World, changeId: ChangeId, id: FindingId) {
  const rounds = await w.app.resolve(ReviewsToken).listFindings(changeId);
  return rounds.flatMap((r) => r.findings).find((f) => f.id === id);
}

/** A started change that reviews, and a second one, `c9` of the scenarios, in the given stage. */
async function originAndTarget(w: World, target: "started" | "not-started" = "started") {
  const origin = await changeIn(w, "review");
  const created = await w.app
    .resolve(ChangesToken)
    .create({ projectId: w.projectId, base: "target-cap", context: { summary: "s" } }, "user");
  if (!created.ok) throw new Error(created.error.code);
  const id = created.value.id;
  if (target === "started") await start(w.app, id);
  return { origin, target: id, finding: await openFinding(w, origin) };
}

async function start(app: Scope, id: ChangeId): Promise<void> {
  const started = await app.resolve(ChangesToken).start(id, "user");
  if (!started.ok) throw new Error(started.error.code);
}

async function move(app: Scope, from: ChangeId, findingId: FindingId, to: ChangeId) {
  const item = { findingId, kind: "moved-to-change", changeId: to, reason: "owned there" };
  const closed = await app.resolve(ReviewsToken).closeFindings(from, [item]);
  if (!closed.ok || closed.value.accepted.length !== 1) throw new Error("not moved");
}

const runEffects = (app: Scope) => app.resolve(EffectDispatcherToken).runDue();

/** The Inputs of the change's main session, position order. */
async function mainInputs(app: Scope, changeId: ChangeId) {
  const session = await app.resolve(ChangesToken).mainSession(changeId);
  if (session === undefined) throw new Error("no main session");
  return app.resolve(InputQueueToken).list({ sessionId: session });
}

/** How often the finding reaches the main session: as a handoff and as a context line. */
async function received(app: Scope, changeId: ChangeId, findingId: FindingId) {
  const inputs = await mainInputs(app, changeId);
  return {
    handoffs: inputs.filter((i) => i.idempotencyKey === `finding:${findingId}:handoff`).length,
    inContext: inputs.filter((i) => i.text.includes(`, ${findingId}):`)).length,
  };
}

const HANDED = { handoffs: 1, inContext: 0 };
const LISTED = { handoffs: 0, inContext: 1 };

describe("moved findings reach the target's main session once", () => {
  test("Linked to a running change", async () => {
    const w = await setup();
    try {
      const c = await originAndTarget(w);
      await move(w.app, c.origin, c.finding, c.target);
      await runEffects(w.app);
      expect(await received(w.app, c.target, c.finding)).toEqual(HANDED);
      const handoff = (await mainInputs(w.app, c.target)).at(-1);
      expect(handoff?.class).toBe("signal");
    } finally {
      await dispose(w);
    }
  });

  test("the context line of a finding is the one the handoff check reads", async () => {
    const w = await setup();
    try {
      const c = await originAndTarget(w, "not-started");
      await move(w.app, c.origin, c.finding, c.target);
      await start(w.app, c.target);
      await runEffects(w.app);
      expect(await received(w.app, c.target, c.finding)).toEqual(LISTED);
    } finally {
      await dispose(w);
    }
  });

  test("Stop right after the disposition", async () => {
    const first = await setup();
    try {
      const c = await originAndTarget(first);
      await move(first.app, c.origin, c.finding, c.target);
      expect(await received(first.app, c.target, c.finding)).toEqual({
        handoffs: 0,
        inContext: 0,
      });
      await first.app.dispose();
      const store = openStore<AppDatabase>(first.ts.path);
      const { app } = wire(store, first.git, undefined, first.mains, first.ids);
      startRequests(app);
      await startReviews(app);
      await startEffects(app);
      await runEffects(app);
      expect(await received(app, c.target, c.finding)).toEqual(HANDED);
      await app.dispose();
    } finally {
      await first.ts.dispose();
    }
  });

  test("Finding recorded while the context is written", async () => {
    const w = await setup();
    try {
      const c = await originAndTarget(w, "not-started");
      const reviews = w.app.resolve(ReviewsToken);
      const read = reviews.findingsForContext.bind(reviews);
      const reading = Promise.withResolvers<void>();
      const released = Promise.withResolvers<void>();
      reviews.findingsForContext = async (id) => {
        const found = await read(id);
        reading.resolve();
        await released.promise;
        return found;
      };
      const starting = start(w.app, c.target);
      await reading.promise;
      await move(w.app, c.origin, c.finding, c.target);
      await runEffects(w.app);
      released.resolve();
      await starting;
      await runEffects(w.app);
      expect(await received(w.app, c.target, c.finding)).toEqual(HANDED);
    } finally {
      await dispose(w);
    }
  });
});

describe("moved findings and the pool's main sessions", () => {
  /** A started change on the real pool, and a finding of another change stored without a round. */
  async function pooled(world: SessionWorld, app: Scope, port: ScriptedAcpSessions) {
    const { projectId } = await seedProject(world, app);
    app.resolve(McpOriginToken).set("http://127.0.0.1:4321");
    const target = await startChange(app, projectId);
    const origin = await seedChange(app.resolve(StoreToken), projectId, "origin");
    const round = roundOf("r-moved", { changeId: origin, projectId, state: "completed" });
    const repo = sqliteReviewRepositories(app.resolve(StoreToken));
    await repo.insertRound(round);
    await repo.insertFindings([findingIn("f-moved", round)]);
    const session = await mainSessionOf(app, target);
    if (session === undefined) throw new Error("no main session");
    const state = async () => (await app.resolve(SessionPoolToken).session(session))?.state;
    const queue = app.resolve(InputQueueToken);
    const readEverything = () =>
      until(async () => {
        if ((await port.state(session)).ok) port.finishTurn(session);
        const unread = await queue.list(
          { sessionId: session },
          { states: ["queued", "delivered"] },
        );
        return unread.length === 0 && (await state()) === "idle";
      }, "briefing read");
    return { target, origin, finding: idOf("finding", "f-moved"), session, state, readEverything };
  }

  async function withPool(
    run: (world: SessionWorld, app: Scope, port: ScriptedAcpSessions) => Promise<void>,
  ): Promise<void> {
    const world = await createWorld();
    const port = new ScriptedAcpSessions();
    const app = wireSessions(world, { agentSessions: port });
    try {
      await run(world, app, port);
    } finally {
      await app.dispose();
      await world.dispose();
    }
  }

  test(
    "Handoff to an interrupted session",
    () =>
      withPool(async (world, app, port) => {
        const c = await pooled(world, app, port);
        await c.readEverything();
        await until(async () => {
          const done = await app.resolve(ChangesToken).interrupt(c.target, "user");
          return done.ok;
        }, "interrupted");
        await move(app, c.origin, c.finding, c.target);
        await runEffects(app);
        const inputs = await mainInputs(app, c.target);
        expect(inputs.at(-1)).toMatchObject({
          idempotencyKey: `finding:${c.finding}:handoff`,
          class: "signal",
          state: "queued",
        });
        expect(await c.state()).toBe("idle");
      }),
    10_000,
  );

  for (const read of [true, false]) {
    test(
      `Successor learns of an earlier finding once, its handoff ${read ? "read" : "unread"}`,
      () =>
        withPool(async (world, app, port) => {
          const c = await pooled(world, app, port);
          await c.readEverything();
          if (!read) must(await app.resolve(ChangesToken).interrupt(c.target, "user"));
          await move(app, c.origin, c.finding, c.target);
          await runEffects(app);
          if (read) await c.readEverything();
          must(await app.resolve(ChangesToken).replaceMainSession(c.target, "user"));
          await runEffects(app);
          expect(await mainSessionOf(app, c.target)).not.toBe(c.session);
          expect(await received(app, c.target, c.finding)).toEqual(read ? LISTED : HANDED);
        }),
      10_000,
    );
  }
});

describe("reviews composition", () => {
  test("Review exit check is bound", async () => {
    const w = await setup();
    try {
      const changeId = await changeIn(w, "review");
      const findingId = await openFinding(w, changeId, { complete: true });
      const refused = await w.app.resolve(ChangesToken).nextPhase(changeId, "user");
      expect(!refused.ok && refused.error.code).toBe("phase-incomplete");
      expect(!refused.ok && refused.error.details?.["issues"]).toEqual([
        {
          source: "reviews",
          code: "open-finding",
          message: "Finding is open: Missing index",
          subject: findingId,
        },
      ]);
    } finally {
      await dispose(w);
    }
  }, 10_000);

  test("Gates and units read the reviews", async () => {
    const w = await setup();
    try {
      const defining = await changeIn(w, "define", "spec-cap");
      const specFinding = await openFinding(w, defining);
      const gate = await w.app.resolve(RequestsToken).open({
        projectId: w.projectId,
        kind: "define-gate",
        subject: { kind: "change", changeId: defining },
        origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
        content: {
          ask: "Approve the spec?",
          whyNow: "Define is done",
          evidence: [
            { kind: "change", id: defining, version: 1 },
            { kind: "finding", id: specFinding, version: 1 },
          ],
          ifNotAnswered: { blocking: true, onLater: "the change waits" },
        },
      });
      expect(!gate.ok && gate.error.code).toBe("open-findings");

      const building = await changeIn(w, "build", "build-cap");
      const unitId = await seedMergedUnit(w, building, { name: "db", files: ["src/db.ts"] });
      await openFinding(w, building, { subject: { kind: "unit", unitId }, complete: true });
      const [unit] = (await w.app.resolve(UnitsToken).listUnits(building)).units;
      expect(unit?.status).toBe("reopened");
      expect(unit?.reasons).toContain("open-findings");
    } finally {
      await dispose(w);
    }
  }, 10_000);

  test("Follow-up effect handler is registered", async () => {
    const w = await setup();
    try {
      const changeId = await changeIn(w, "review");
      const findingId = await openFinding(w, changeId);
      await answer(w, await requestDecision(w, findingId), "shaping");
      await w.app.resolve(EffectDispatcherToken).runDue();
      const finding = await findingOf(w, changeId, findingId);
      expect(finding?.disposition?.kind).toBe("needs-shaping");
      const shapings = await w.app.resolve(ShapingsToken).listShapings(w.projectId);
      expect(shapings).toHaveLength(1);
      expect(shapings[0]?.title).toBe("Index strategy");
      expect(shapings[0]?.sources).toEqual([
        expect.objectContaining({ kind: "reference", ref: `finding/${findingId}`, version: "1" }),
      ]);
    } finally {
      await dispose(w);
    }
  }, 10_000);

  test("A failed answer is applied after the dispatcher runs, without a restart", async () => {
    const w = await setup();
    try {
      const changeId = await changeIn(w, "review");
      const findingId = await openFinding(w, changeId);
      const requestId = await requestDecision(w, findingId);
      const requests = w.app.resolve(RequestsToken);
      const view = await requests.get(requestId);
      if (!view.ok) throw new Error(view.error.code);
      const realGet = requests.get.bind(requests);
      let down = true;
      requests.get = async (id) => {
        if (down) throw new Error("requests unavailable");
        return realGet(id);
      };
      const answered = await w.app.resolve(UserAnswersToken).answer(requestId, {
        optionId: "skip",
        contentVersion: view.value.contentVersion,
        notes: "accepted risk",
      });
      expect(answered.ok).toBe(true);
      expect((await findingOf(w, changeId, findingId))?.disposition).toBeUndefined();
      down = false;
      await w.app.resolve(EffectDispatcherToken).runDue();
      expect((await findingOf(w, changeId, findingId))?.disposition).toMatchObject({
        kind: "rejected",
      });
    } finally {
      await dispose(w);
    }
  }, 10_000);

  test("A new change gets the finding once", async () => {
    const w = await setup();
    try {
      const origin = await changeIn(w, "review");
      const findingId = await openFinding(w, origin);
      await answer(w, await requestDecision(w, findingId), "new-change");
      await w.app.resolve(EffectDispatcherToken).runDue();
      const finding = await findingOf(w, origin, findingId);
      if (finding?.disposition?.kind !== "new-change") throw new Error("not new-change");
      const created = finding.disposition.changeId;
      const changes = w.app.resolve(ChangesToken);
      const createdChange = await changes.get(created);
      expect(createdChange.ok && createdChange.value.dependsOn).toEqual([origin]);
      const started = await changes.start(created, "user");
      if (!started.ok) throw new Error(started.error.code);
      if (started.value.state.stage !== "started") throw new Error("not started");
      const session = await changes.mainSession(created);
      if (session === undefined) throw new Error("no main session");
      const inputs = await w.app.resolve(InputQueueToken).list({ sessionId: session });
      const context = inputs.filter((i) => i.idempotencyKey === `change:${created}:context`);
      expect(context).toHaveLength(1);
      // The context references cite the finding; its content arrives once, as incoming.
      const text = context[0]?.text ?? "";
      expect(text.split(FINDING.evidence).length - 1).toBe(1);
      expect(text).toContain("## Incoming findings");
      expect(inputs.some((i) => i.idempotencyKey.endsWith(":handoff"))).toBe(false);
    } finally {
      await dispose(w);
    }
  }, 10_000);

  test("Finding decisions resume at start", async () => {
    const first = await setup();
    try {
      const changeId = await changeIn(first, "review");
      const findingId = await openFinding(first, changeId);
      const requestId = await requestDecision(first, findingId);
      // The reviews subscription is gone when the answer comes: it is not recorded.
      await first.app.dispose();
      const { app } = wire(openStore<AppDatabase>(first.ts.path), first.git);
      startRequests(app);
      const second: World = { ...first, app };
      await answer(second, requestId, "new-change");
      expect((await findingOf(second, changeId, findingId))?.choice).toBeUndefined();
      await startReviews(app);
      await startEffects(app);
      await app.resolve(EffectDispatcherToken).runDue();
      const finding = await findingOf(second, changeId, findingId);
      expect(finding?.disposition?.kind).toBe("new-change");
      await app.dispose();
    } finally {
      await first.ts.dispose();
    }
  }, 10_000);

  for (const order of ["reviews", "requests", "units", "changes"] as const) {
    test(`resolving ${order} first does not loop`, async () => {
      const w = await setup(order);
      try {
        for (const resolve of Object.values(RESOLVE)) expect(resolve(w.app)).toBeDefined();
        const changeId = await changeIn(w, "review");
        await openFinding(w, changeId, { complete: true });
        const refused = await w.app.resolve(ChangesToken).nextPhase(changeId, "user");
        expect(!refused.ok && refused.error.code).toBe("phase-incomplete");
      } finally {
        await dispose(w);
      }
    }, 10_000);
  }

  test("a reviews.changed wakes the dispatcher; a wake with nothing pending runs nothing", async () => {
    const scheduler = new ManualScheduler();
    const w = await setup("none", scheduler);
    try {
      await startEffects(w.app);
      const event = (changeId: ChangeId): DomainEvent => ({
        id: idOf("event", `e-${changeId}`),
        type: "reviews.changed",
        occurredAt: new Date(0),
        projectId: w.projectId,
        payload: { changeId, version: 1 },
      });
      const idle = await w.bus.publish([event(idOf("change", "none"))]);
      expect(idle.failures).toEqual([]);
      expect(await w.ts.db.selectFrom("store_effects").selectAll().execute()).toEqual([]);

      const changeId = await changeIn(w, "review");
      const findingId = await openFinding(w, changeId);
      await answer(w, await requestDecision(w, findingId), "shaping");
      // No poll: the reviews.changed of the recorded answer woke the dispatcher.
      for (let i = 0; i < 50; i++) {
        if ((await findingOf(w, changeId, findingId))?.disposition !== undefined) break;
        await Bun.sleep(5);
      }
      expect((await findingOf(w, changeId, findingId))?.disposition?.kind).toBe("needs-shaping");
    } finally {
      await dispose(w);
    }
  }, 10_000);

  test("disposing the app removes the reviews subscriptions", async () => {
    const w = await setup();
    const bus = w.app.resolve(EventBusToken);
    await w.app.dispose();
    const report = await bus.publish([
      {
        id: idOf("event", "after-dispose"),
        type: "request.withdrawn",
        occurredAt: new Date(0),
        projectId: w.projectId,
        payload: { requestId: idOf("request", "r-1") },
      },
    ]);
    expect(report.failures).toEqual([]);
    await w.ts.dispose();
  }, 10_000);
});
