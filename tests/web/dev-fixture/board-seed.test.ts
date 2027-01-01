import { afterEach, describe, expect, test } from "bun:test";
import {
  createChangesService,
  sqliteChangeRepositories,
  type ChangesServiceDeps,
  type Flow,
} from "@livespec/changes";
import {
  FakeChangeUnits,
  FakeExitCheck,
  FakeGateStatus,
  FakeIncomingFindings,
  FakeInputSink,
  FakePhaseEntries,
  FakePlanRevisions,
  FakePackFlows,
  FakeProjectRules,
  FakeSpecDeltas,
  FakeStuckRequests,
} from "@livespec/changes/fakes";
import { idOf, type ProjectId } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import { createRoutingLog, sqliteInputsRepositories } from "@livespec/inputs";
import {
  createShapingsService,
  sqliteShapingRepositories,
  type ShapingsServiceDeps,
} from "@livespec/shapings";
import { FakePackPins, FakeShapingLimit } from "@livespec/shapings/fakes";
import { createTestStore } from "@livespec/store/testing";
import type { PackList, PacksService, PackSource } from "@livespec/packs";
import { createBoardService } from "../../../apps/web/src/lib/features/board/server/board.service.ts";
import { seedBoardScenario } from "../../../apps/web/src/lib/features/dev-fixture/server/board-seed.ts";
import type { BoardSeedPorts } from "../../../apps/web/src/lib/features/dev-fixture/server/board-seed-steps.ts";
import { createFixtureGates } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-gates.ts";
import { createFixtureSessions } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-sessions.ts";
import { createFixtureSignals } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-signals.ts";
import { clearBoardData } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts";
import type { AppDatabase } from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { approveReview, must } from "../../../packages/shapings/tests/server/test-support.ts";
import { MODULES } from "../support/app-modules.ts";
import { mergedChangeIssues } from "../../../apps/web/src/lib/server/composition/change-issues.ts";
import { changeCreatorOf } from "../../../apps/web/src/lib/server/composition/shapings-adapters.ts";

const PIN = { packId: "agent-skills", versionId: "v1", number: 1 } as const;
const BUNDLED: Flow = {
  changeIterations: 3,
  phases: [
    { id: "define", kind: "specify", gate: "human", checks: [] },
    { id: "plan", kind: "plan", gate: "escalating", checks: [] },
    { id: "build", kind: "build", gate: "self", checks: [] },
    { id: "review", kind: "review", gate: "self", checks: [] },
    { id: "ship", kind: "ship", gate: "human", checks: [] },
  ],
};

const TWO_PIN = { packId: "two-reviews", versionId: "tr1", number: 1 } as const;
const TWO_REVIEWS: Flow = {
  changeIterations: 3,
  phases: [
    { id: "define", kind: "specify", gate: "human", checks: [] },
    { id: "build", kind: "build", gate: "self", checks: [] },
    { id: "review-1", kind: "review", gate: "self", checks: [] },
    { id: "review-2", kind: "review", gate: "self", checks: [] },
    { id: "ship", kind: "ship", gate: "human", checks: [] },
  ],
};
const twoReviewsList = {
  pack: { id: "two-reviews", name: "two-reviews", source: { kind: "bundled" } },
  currentVersionId: TWO_PIN.versionId,
  versions: [
    {
      id: TWO_PIN.versionId,
      number: TWO_PIN.number,
      sourceRevision: "r1",
      installedAt: new Date(0),
      phases: TWO_REVIEWS.phases,
    },
  ],
} satisfies PackList["packs"][number];

/** The pinned version's flow as the packs service lists it. */
const packList = {
  packs: [
    {
      pack: { id: "agent-skills", name: "agent-skills", source: { kind: "bundled" } },
      currentVersionId: PIN.versionId,
      versions: [
        {
          id: PIN.versionId,
          number: PIN.number,
          sourceRevision: "r1",
          installedAt: new Date(0),
          phases: BUNDLED.phases,
        },
      ],
    },
  ],
  holders: [],
} satisfies PackList;

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposers.splice(0).map((d) => d()));
});

async function setup() {
  const store = await createTestStore<AppDatabase>({ modules: MODULES });
  disposers.push(() => store.dispose());
  const clock = new ManualClock(new Date("2026-12-20T10:00:00Z"));
  const ids = new SequentialIdGenerator();
  const bus = new InMemoryEventBus();
  const flows = new FakePackFlows();
  const rules = new FakeProjectRules();
  const projectIds = new Map<string, ProjectId>();
  const setPacks: [ProjectId, string][] = [];
  const installed: PackSource[] = [];
  const gates = createFixtureGates(async () => new FakeGateStatus());
  const signals = createFixtureSignals(async () => bus, ids);
  flows.setFlow(PIN.versionId, BUNDLED);
  flows.setFlow(TWO_PIN.versionId, TWO_REVIEWS);
  const stuck = new FakeStuckRequests();
  const deltas = new FakeSpecDeltas();
  const changeDeps: ChangesServiceDeps = {
    db: store.db,
    repos: sqliteChangeRepositories,
    flows,
    projects: rules,
    deltas,
    gates,
    plans: new FakePlanRevisions(),
    exitChecks: [new FakeExitCheck()],
    signals: [signals.changes],
    sessions: createFixtureSessions(() => Promise.reject(new Error("no pool here"))),
    inputs: new FakeInputSink(),
    incoming: new FakeIncomingFindings(),
    phaseEntries: new FakePhaseEntries(),
    units: new FakeChangeUnits(store.db, clock, {
      stuck,
      gates: { ...gates, withdrawOpen: async () => {} },
      deltas,
    }),
    stuck,
    clock,
    ids,
    bus,
    logger: noopLogger,
    tracer: noopTracer,
  };
  const changes = createChangesService(changeDeps);
  const pins = new FakePackPins();
  const limit = new FakeShapingLimit();
  limit.set(2);
  const shapingDeps: ShapingsServiceDeps<AppDatabase> = {
    db: store.db,
    dbOf: (x) => x,
    repos: sqliteShapingRepositories,
    pins,
    limit,
    unitOf: (x) => x,
    reviews: {
      open: async (_u, req) => ({ ok: true, value: idOf("request", req.key) }),
      withdraw: async () => {},
    },
    signals: signals.shapings,
    changes: changeCreatorOf(changeDeps),
    clock,
    ids,
    bus,
    logger: noopLogger,
    tracer: noopTracer,
  };
  const shapings = createShapingsService(shapingDeps);
  const routing = createRoutingLog({
    db: store.db,
    repos: sqliteInputsRepositories,
    clock,
    ids,
    bus,
    logger: noopLogger,
    tracer: noopTracer,
  });
  const ports: BoardSeedPorts = {
    routing,
    projects: {
      ensure: async (repo) => {
        let id = projectIds.get(repo);
        if (id === undefined) {
          id = idOf("project", `project-${repo}`);
          projectIds.set(repo, id);
          flows.setPin(id, PIN);
          pins.set(id, PIN);
          rules.set(id, { dependencyBlock: "start", planGate: "always" });
        }
        return id;
      },
    },
    changes,
    shapings,
    approveReview: async (id) => {
      must(await approveReview(shapingDeps, id));
    },
    gates,
    signals,
    setShapingLimit: async (n) => limit.set(n),
    installPack: async (source) => void installed.push(source),
    setWorkflowPack: async (projectId, packId) => {
      setPacks.push([projectId, packId]);
      if (packId === "two-reviews") {
        flows.setPin(projectId, TWO_PIN);
        pins.set(projectId, TWO_PIN);
      }
    },
    tick: async () => clock.advance(2),
  };
  const listed: PackList["packs"] = [...packList.packs, twoReviewsList];
  const packs: Pick<PacksService, "flows"> = {
    flows: async (versionIds) =>
      listed
        .flatMap((p) => p.versions)
        .filter((v) => versionIds.includes(v.id))
        .map((v) => ({ id: v.id, number: v.number, phaseIds: v.phases.map((ph) => ph.id) })),
  };
  const changeIssues = mergedChangeIssues(shapings, routing);
  const board = createBoardService({
    changes,
    shapings,
    changeIssues,
    packs,
    stamps: { stamp: () => "0" },
  });
  return { ports, changes, shapings, routing, board, setPacks, installed, signals, store };
}

type Group = { label: string; rows: readonly { name: string }[] };
const names = (groups: readonly Group[]) => groups.flatMap((g) => g.rows.map((r) => r.name));
const labels = (groups: readonly Group[]) =>
  groups.filter((g) => g.rows.length > 0).map((g) => g.label);
type T = Awaited<ReturnType<typeof setup>>;
const rowsOf = async (t: T, projectId: ProjectId) => (await t.board.read(projectId)).changes;
const byName = async (t: T, projectId: ProjectId) =>
  new Map((await t.changes.listChanges(projectId)).map((r) => [r.name, r]));

describe("seedBoardScenario", () => {
  test("flow-order: one change per group in flow order", async () => {
    const t = await setup();
    const seeded = await seedBoardScenario(t.ports, { scenario: "flow-order" });
    const board = await t.board.read(seeded.projectId);
    expect(labels(board.changes)).toEqual(["Not started", "Define", "Build", "Closed"]);
    expect(names(board.changes)).toEqual([
      "per-ip-cap",
      "search-index",
      "auth-refresh",
      "old-cache",
    ]);
    expect(Object.keys(seeded.ids).toSorted()).toEqual([
      "auth-refresh",
      "old-cache",
      "per-ip-cap",
      "search-index",
    ]);
  });

  test("phases-only: define and build, nothing else", async () => {
    const t = await setup();
    const seeded = await seedBoardScenario(t.ports, { scenario: "phases-only" });
    expect(labels(await rowsOf(t, seeded.projectId))).toEqual(["Define", "Build"]);
  });

  test("closed: merged and abandoned", async () => {
    const t = await setup();
    const seeded = await seedBoardScenario(t.ports, { scenario: "closed" });
    const rows = (await rowsOf(t, seeded.projectId)).flatMap((g) => g.rows);
    expect(new Map(rows.map((r) => [r.name, r.outcome]))).toEqual(
      new Map([
        ["old-cache", "Shipped"],
        ["dead-end", "Abandoned"],
      ]),
    );
  });

  test("ordering: alpha is updated first, gamma last; beta has an open request", async () => {
    const t = await setup();
    const seeded = await seedBoardScenario(t.ports, { scenario: "ordering" });
    const rows = await byName(t, seeded.projectId);
    const at = (n: string) => rows.get(n)?.updatedAt.getTime() ?? 0;
    expect(at("alpha")).toBeLessThan(at("beta"));
    expect(at("beta")).toBeLessThan(at("gamma"));
    expect(at("beta") - at("alpha")).toBeGreaterThanOrEqual(2);
    expect(rows.get("beta")?.status.reasons.map((r) => r.code)).toContain("open-request");
  });

  test("reasons: a paused auth-refresh covering issue 15 with two signals", async () => {
    const t = await setup();
    const seeded = await seedBoardScenario(t.ports, { scenario: "reasons" });
    const auth = (await byName(t, seeded.projectId)).get("auth-refresh");
    expect(auth?.status.reasons.map((r) => r.code)).toEqual(
      expect.arrayContaining(["paused", "open-request", "external-wait"]),
    );
    const issues = await t.shapings.changeIssues(seeded.projectId);
    expect(issues.get(idOf("change", seeded.ids["auth-refresh"] ?? ""))).toEqual([15]);
  });

  test("actions: a blocked audit-log, a ready per-ip-cap, two started changes", async () => {
    const t = await setup();
    const seeded = await seedBoardScenario(t.ports, { scenario: "actions" });
    const rows = await byName(t, seeded.projectId);
    expect(rows.get("audit-log")?.status.status).toBe("blocked");
    expect(rows.get("per-ip-cap")?.status.status).toBe("ready");
    expect(rows.get("old-dep")?.state.stage).toBe("not-started");
    expect(rows.get("search-index")?.state.stage).toBe("started");
    expect(rows.get("auth-refresh")?.state.stage).toBe("started");
    expect(rows.get("auth-refresh")?.status.reasons.map((r) => r.code)).toContain("open-request");
  });

  test("shapings: Rate limits investigating, Login review waiting, Old idea declined", async () => {
    const t = await setup();
    const seeded = await seedBoardScenario(t.ports, { scenario: "shapings" });
    const rows = new Map(
      (await t.shapings.listShapings(seeded.projectId)).map((r) => [r.title, r]),
    );
    expect(rows.get("Rate limits")?.status).toBe("investigating");
    expect(rows.get("Login review")?.status).toBe("waiting-for-you");
    expect(rows.get("Old idea")?.status).toBe("declined");
    expect(rows.get("Rate limits")?.sources.map((s) => s.kind)).toEqual(["issue", "message"]);
  });

  test("count: n changes and n Shapings, most Shapings queued", async () => {
    const t = await setup();
    const seeded = await seedBoardScenario(t.ports, { scenario: "count", count: 5 });
    expect((await t.changes.listChanges(seeded.projectId)).map((c) => c.name).toSorted()).toEqual(
      [1, 2, 3, 4, 5].map((i) => `bulk-${i}`),
    );
    const shapings = await t.shapings.listShapings(seeded.projectId);
    expect(shapings).toHaveLength(5);
    expect(shapings.filter((s) => s.status === "queued").length).toBeGreaterThan(0);
  });

  test("missing-pack: a ready per-ip-cap and the pack port called", async () => {
    const t = await setup();
    const seeded = await seedBoardScenario(t.ports, { scenario: "missing-pack" });
    expect(t.setPacks).toEqual([[seeded.projectId, "missing-pack"]]);
    expect((await byName(t, seeded.projectId)).get("per-ip-cap")?.status.status).toBe("ready");
  });

  test("two-reviews: one change per review phase", async () => {
    const t = await setup();
    const seeded = await seedBoardScenario(t.ports, { scenario: "two-reviews" });
    expect(t.installed).toHaveLength(1);
    expect(labels(await rowsOf(t, seeded.projectId))).toEqual(["Review 1", "Review 2"]);
    expect(Object.keys(seeded.ids).toSorted()).toEqual(["review-one", "review-two"]);
  });

  test("linked-issue: a message attached to per-ip-cap names issue 12", async () => {
    const t = await setup();
    const seeded = await seedBoardScenario(t.ports, { scenario: "linked-issue" });
    const id = idOf("change", seeded.ids["per-ip-cap"] ?? "");
    expect((await t.routing.changeIssues(seeded.projectId)).get(id)).toEqual([12]);
    const rows = (await rowsOf(t, seeded.projectId)).flatMap((g) => g.rows);
    expect(rows.map((r) => [r.name, r.refs])).toEqual([["per-ip-cap", ["#12"]]]);
    expect(await seedBoardScenario(t.ports, { scenario: "linked-issue" })).toEqual(seeded);
  });

  test("seeding twice reuses the rows", async () => {
    const t = await setup();
    const first = await seedBoardScenario(t.ports, { scenario: "flow-order" });
    const again = await seedBoardScenario(t.ports, { scenario: "flow-order" });
    expect(again).toEqual(first);
  });

  test("seeding `shapings` after a reset still yields an investigating `Rate limits`", async () => {
    const t = await setup();
    const first = await seedBoardScenario(t.ports, { scenario: "shapings" });
    await clearBoardData(t.store.db);
    expect(await t.shapings.listShapings(first.projectId)).toEqual([]);
    expect(await t.changes.listChanges(first.projectId)).toEqual([]);
    const again = await seedBoardScenario(t.ports, { scenario: "shapings" });
    const rows = await t.shapings.listShapings(again.projectId);
    expect(rows.find((r) => r.title === "Rate limits")?.status).toBe("investigating");
  });

  test("reset clears recorded change issues", async () => {
    const t = await setup();
    await t.store.db
      .insertInto("shaping_change_issue")
      .values({ project_id: "p1", change_id: "c1", issue: 12 })
      .execute();
    await clearBoardData(t.store.db);
    expect(await t.store.db.selectFrom("shaping_change_issue").selectAll().execute()).toEqual([]);
  });

  test("reset clears change documents", async () => {
    const t = await setup();
    const seeded = await seedBoardScenario(t.ports, { scenario: "actions" });
    const [row] = await t.changes.listChanges(seeded.projectId);
    if (row === undefined) throw new Error("expected a seeded change");
    await sqliteChangeRepositories(t.store.db).saveDocument({
      changeId: row.id,
      problem: "p",
      version: 1,
      updatedAt: new Date(0),
    });
    await clearBoardData(t.store.db);
    expect(await t.store.db.selectFrom("change_document").selectAll().execute()).toEqual([]);
  });

  test("reset clears fixture signals", async () => {
    const t = await setup();
    const seeded = await seedBoardScenario(t.ports, { scenario: "actions" });
    expect(
      ((await byName(t, seeded.projectId)).get("auth-refresh")?.status.reasons ?? []).length,
    ).toBeGreaterThan(0);
    t.signals.clear();
    expect((await t.signals.changes.signals(seeded.projectId)).size).toBe(0);
  });
});
