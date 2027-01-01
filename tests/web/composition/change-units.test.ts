import { afterEach, describe, expect, test } from "bun:test";
import {
  createChangesService,
  sqliteChangeRepositories,
  type Change,
  type ChangesServiceDeps,
} from "@livespec/changes";
import {
  FakeGateStatus,
  FakeIncomingFindings,
  FakeInputSink,
  FakeMainSessions,
  FakePackFlows,
  FakePhaseEntries,
  FakePlanRevisions,
  FakeProjectRules,
  FakeSpecDeltas,
  FakeStuckRequests,
} from "@livespec/changes/fakes";
import { idOf, type ChangeId, type DocId, type DomainEvent } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import {
  createDocsRepository,
  createDurableDocs,
  type SpecConcurrency,
  writeDeltaInUnit,
} from "@livespec/durable-docs";
import { sqliteRequestRepositories } from "@livespec/requests";
import { requestOf, roundOf } from "@livespec/requests/testing";
import { sqliteShipmentRepositories, type Shipment } from "@livespec/shipping";
import { shipmentIn } from "@livespec/shipping/testing";
import { attachProjectors } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import {
  changeUnitsOf,
  planRevisionsOf,
} from "../../../apps/web/src/lib/server/composition/change-units.ts";
import type { AppUnit } from "../../../apps/web/src/lib/server/composition/shapings-adapters.ts";
import type { AppDatabase, Store } from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { sqliteUnitRepositories } from "@livespec/units";
import { planOf } from "../../../packages/units/tests/testing/builders.ts";
import { MODULES } from "../support/app-modules.ts";

const P = idOf("project", "p-1");
const A = idOf("change", "a");
const B = idOf("change", "b");
const SEED = idOf("change", "seed");

const inShip = (id: ChangeId): Change => ({
  id,
  projectId: P,
  name: id,
  createdAt: new Date(0),
  priority: "normal",
  dependsOn: [],
  context: { summary: "s", references: [], notes: [] },
  state: {
    stage: "started",
    pin: { packId: "pk", versionId: "v-1", number: 1 },
    phase: { phaseId: "ship", kind: "ship", iteration: 1 },
    paused: false,
    mainSessionOpened: false,
    startedAt: new Date(0),
    changeIterations: 0,
    leftPlan: true,
    phaseIterations: { ship: 1 },
  },
  version: 1,
});

type Res<T> = { ok: true; value: T } | { ok: false; error: { code: string } };
const must = <T>(r: Res<T>): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

/** Real changes and docs over one app store; changes `a` and `b` are in an approved `ship`. */
async function setup() {
  const store = await createTestStore<AppDatabase>({ modules: MODULES });
  disposers.push(() => store.dispose());
  const clock = new ManualClock(new Date("2026-12-20T10:00:00Z"));
  const ids = new SequentialIdGenerator();
  const bus = new InMemoryEventBus();
  let mode: SpecConcurrency = "lock";
  const docs = createDurableDocs({
    repo: createDocsRepository(store.db, clock),
    concurrency: { mode: async () => mode },
    clock,
    ids,
    logger: noopLogger,
    tracer: noopTracer,
    bus,
  });
  const flows = new FakePackFlows();
  flows.setFlow("v-1", {
    changeIterations: 3,
    phases: [
      { id: "build", kind: "build", gate: "self", checks: [] },
      { id: "ship", kind: "ship", gate: "human", checks: [] },
    ],
  });
  const projects = new FakeProjectRules();
  projects.set(P, { dependencyBlock: "build", planGate: "on-escalation" });
  const gates = new FakeGateStatus();
  const units = changeUnitsOf({
    store: store.db,
    clock,
    ids,
    requests: { repos: sqliteRequestRepositories, clock, ids, tracer: noopTracer },
  });
  const deps: ChangesServiceDeps = {
    db: store.db,
    repos: sqliteChangeRepositories,
    flows,
    projects,
    deltas: new FakeSpecDeltas(),
    gates,
    plans: new FakePlanRevisions(),
    exitChecks: [],
    signals: [],
    sessions: new FakeMainSessions(),
    inputs: new FakeInputSink(),
    incoming: new FakeIncomingFindings(),
    phaseEntries: new FakePhaseEntries(),
    units,
    stuck: new FakeStuckRequests(),
    clock,
    ids,
    bus,
    logger: noopLogger,
    tracer: noopTracer,
  };
  for (const id of [A, B]) {
    await sqliteChangeRepositories(store.db).insert(inShip(id));
    gates.approve(id, "ship", 1);
  }
  const addTerm = async (term: string, changeId: ChangeId) =>
    must(
      await docs.writeDelta({
        projectId: P,
        changeId,
        op: "add",
        kind: "glossary-term",
        content: { term, definition: "A piece of work." },
      }),
    ).itemId;
  return {
    db: store.db,
    docs,
    docsDeps: { clock, ids },
    bus,
    units,
    addTerm,
    changes: createChangesService(deps),
    /** A living glossary term at version 1. */
    livingTerm: async (term: string) => {
      const itemId = await addTerm(term, SEED);
      must(await docs.applyOnMerge(P, SEED));
      return itemId;
    },
    changeTerm: (itemId: DocId, changeId: ChangeId, term: string) =>
      docs.writeDelta({
        projectId: P,
        changeId,
        op: "change",
        itemId,
        content: { term, definition: `Defined by ${changeId}.` },
      }),
    detectConflicts: () => {
      mode = "detect";
    },
    typesSince: (count: number) => bus.published.slice(count).map((e) => e.type),
  };
}

describe("changeUnitsOf", () => {
  test("the bound gates and deltas see the writes of the same unit", async () => {
    const h = await setup();
    const concurrency = { mode: async () => "lock" as const };
    const gate = requestOf("g-1", {
      kind: "define-gate",
      projectId: P,
      subject: { kind: "change", changeId: A },
      state: {
        stage: "answered",
        answer: { optionId: "approve", notes: "", comments: [], at: new Date(0), actor: "user" },
      },
    });

    const { value } = await h.units.transact(async (changeUnit, { gates, deltas }) => {
      const unit = changeUnit as AppUnit;
      const before = [await gates.approved(A, "define", 1), await deltas.has(A)];
      const trx: Store = unit.trx;
      await sqliteRequestRepositories(trx).insert(gate, roundOf());
      const written = await writeDeltaInUnit({ ...h.docsDeps, concurrency }, unit, {
        projectId: P,
        changeId: A,
        op: "add",
        kind: "glossary-term",
        content: { term: "Unit", definition: "A piece of work." },
      });
      must(written);
      return {
        before,
        after: [await gates.approved(A, "define", 1), await deltas.has(A)],
        otherIteration: await gates.approved(A, "define", 2),
      };
    });

    expect(value).toEqual({ before: [false, false], after: [true, true], otherIteration: false });
  });

  test("a move withdraws the open gates with it, or not at all", async () => {
    const h = await setup();
    const requests = sqliteRequestRepositories(h.db);
    const gate = requestOf("g-1", {
      kind: "ship-gate",
      projectId: P,
      subject: { kind: "change", changeId: A },
    });
    await requests.insert(gate, roundOf());
    const withdrawn = h.units.transact(async (_unit, { gates }) => {
      await gates.withdrawOpen(A, "the change moved");
      throw new Error("boom");
    });
    await expect(withdrawn).rejects.toThrow("boom");
    expect((await requests.get(gate.id))?.state.stage).toBe("open");
    const before = h.bus.published.length;

    must(await h.changes.returnToPhase(A, { phaseId: "build", reason: "more" }, "user"));

    expect((await requests.get(gate.id))?.state).toMatchObject({
      stage: "withdrawn",
      reason: "the change returned to build",
    });
    expect(h.typesSince(before)).toContain("request.withdrawn");
  });

  test("the bound plans see the revision written in the same unit", async () => {
    const h = await setup();
    const { value } = await h.units.transact(async (unit, { plans }) => {
      const trx: Store = (unit as AppUnit).trx;
      const before = await plans.current(A);
      await sqliteUnitRepositories(trx).savePlan(planOf({ changeId: A, revision: 4 }), 0);
      return [before, await plans.current(A), await plans.current(B)];
    });
    expect(value).toEqual([undefined, 4, undefined]);
    expect(await planRevisionsOf(sqliteUnitRepositories(h.db)).current(A)).toBe(4);
  });

  test("Abandon releases spec locks", async () => {
    const h = await setup();
    const term = await h.livingTerm("Unit");
    must(await h.changeTerm(term, A, "Unit"));
    const blocked = await h.changeTerm(term, B, "Unit");
    expect(blocked.ok ? "written" : blocked.error.code).toBe("spec-locked");
    const before = h.bus.published.length;

    must(await h.changes.abandon(A, "user"));

    expect(await h.docs.delta(A)).toEqual([]);
    expect(h.typesSince(before).toSorted()).toEqual([
      "change.abandoned",
      "doc.delta-changed",
      "doc.locks-changed",
    ]);
    expect((await h.changeTerm(term, B, "Unit")).ok).toBe(true);
  });

  test("a recorded merge creates the doc versions and publishes them with the merge", async () => {
    const h = await setup();
    const term = await h.addTerm("Unit", A);
    const before = h.bus.published.length;

    must(await h.changes.recordMerge(A, "abc"));

    expect((await h.docs.living(P)).map((i) => [i.id, i.version])).toEqual([[term, 1]]);
    expect(await h.docs.delta(A)).toEqual([]);
    expect(await h.docs.locks(P)).toEqual([]);
    expect(h.typesSince(before).toSorted()).toEqual([
      "change.merged",
      "doc.locks-changed",
      "doc.version-created",
    ]);
    expect(h.bus.published.find((e) => e.type === "doc.version-created")).toMatchObject({
      projectId: P,
      payload: { docId: term, version: 1 },
    });
  });

  test("a throw after the apply leaves the delta, the locks and the change", async () => {
    const h = await setup();
    await h.addTerm("Unit", A);
    const [delta, locks] = [await h.docs.delta(A), await h.docs.locks(P)];
    expect(locks).toHaveLength(1);
    const before = h.bus.published.length;
    const recorded: string[] = [];
    attachProjectors(h.db, [
      {
        name: "failing",
        project: async (_trx, events: readonly DomainEvent[]) => {
          recorded.push(...events.map((e) => e.type));
          throw new Error("disk full");
        },
      },
    ]);

    await expect(h.changes.recordMerge(A, "abc")).rejects.toThrow("disk full");

    expect(recorded).toEqual(["doc.version-created", "doc.locks-changed", "change.merged"]);
    expect(await h.docs.living(P)).toEqual([]);
    expect(await h.docs.delta(A)).toEqual(delta);
    expect(await h.docs.locks(P)).toEqual(locks);
    expect(must(await h.changes.get(A))).toEqual(inShip(A));
    expect(h.typesSince(before)).toEqual([]);
  });

  test("a delta that conflicts gives one issue per conflict and keeps the change open", async () => {
    const h = await setup();
    const terms = [await h.livingTerm("Unit"), await h.livingTerm("Gate")];
    h.detectConflicts();
    for (const [i, term] of terms.entries()) {
      must(await h.changeTerm(term, A, `Term ${i}`));
      must(await h.changeTerm(term, B, `Term ${i}`));
    }
    must(await h.changes.recordMerge(B, "b-sha"));
    const delta = await h.docs.delta(A);
    const before = h.bus.published.length;

    const result = await h.changes.recordMerge(A, "a-sha");

    if (result.ok) throw new Error("expected a refusal");
    expect(result.error.code).toBe("phase-incomplete");
    const conflict = { source: "durable-docs", code: "spec-conflict", message: expect.any(String) };
    expect(result.error.details?.issues).toEqual(
      terms.toSorted().map((subject) => ({ ...conflict, subject })),
    );
    expect(must(await h.changes.get(A))).toEqual(inShip(A));
    expect(await h.docs.delta(A)).toEqual(delta);
    expect(h.typesSince(before)).toEqual([]);
  });

  test("a delta that makes the docs invalid gives one issue per error naming the item", async () => {
    const h = await setup();
    await h.livingTerm("Unit");
    const duplicate = await h.addTerm("unit", A);

    const { value: issues, events } = await h.units.transact((_unit, { closing }) =>
      closing.merged({ projectId: P, changeId: A, sha: "abc" }),
    );

    expect(issues).toEqual([
      {
        source: "durable-docs",
        code: "invalid-docs",
        message: 'glossary term "unit" is already defined',
        subject: duplicate,
      },
    ]);
    expect(events).toEqual([]);
  });

  test("a return is accepted and leaves the delta", async () => {
    const h = await setup();
    await h.addTerm("Unit", A);
    const { value, events } = await h.units.transact((_unit, { closing }) =>
      closing.returned({ projectId: P, changeId: A }),
    );
    expect(value).toBe("done");
    expect(events).toEqual([]);
    expect(await h.docs.delta(A)).toHaveLength(1);
  });

  type World = Awaited<ReturnType<typeof setup>>;
  const ship = async (h: World, stage: Shipment["stage"]) => {
    const shipment: Shipment = { ...shipmentIn[stage](), changeId: A, projectId: P };
    await sqliteShipmentRepositories(h.db).insert(shipment);
    return shipment;
  };
  const shipped = (h: World) => sqliteShipmentRepositories(h.db).get(A);
  const effects = async (h: World) =>
    (await h.db.selectFrom("store_effects").select("idempotency_key").execute())
      .map((e) => e.idempotency_key)
      .toSorted();
  const refusal = (r: Res<unknown>) => (r.ok ? "accepted" : r.error.code);

  test("a merge moves the shipment and stores the work after it", async () => {
    const h = await setup();
    await h.addTerm("Unit", A);
    await ship(h, "landing");
    must(await h.changes.recordMerge(A, "merge-1"));
    expect(await shipped(h)).toMatchObject({ stage: "merged", version: 2 });
    expect(await effects(h)).toEqual(["change:a:clean-up", "change:a:close-issues"]);
    expect(h.bus.published.map((e) => e.type)).toContain("shipment.changed");
  });

  test("a refused delta leaves the shipment and stores no work", async () => {
    const h = await setup();
    const term = await h.livingTerm("Unit");
    h.detectConflicts();
    must(await h.changeTerm(term, A, "Mine"));
    must(await h.changeTerm(term, B, "Theirs"));
    must(await h.changes.recordMerge(B, "b-sha"));
    const landing = await ship(h, "landing");
    expect(refusal(await h.changes.recordMerge(A, "merge-1"))).toBe("phase-incomplete");
    expect(await shipped(h)).toEqual(landing);
    expect(await effects(h)).toEqual([]);
  });

  test("a merge that shipping did not start rolls back", async () => {
    const h = await setup();
    await h.addTerm("Unit", A);
    const open = await ship(h, "open");
    await expect(h.changes.recordMerge(A, "elsewhere")).rejects.toThrow();
    expect(await shipped(h)).toEqual(open);
    expect(await h.docs.delta(A)).toHaveLength(1);
    expect(must(await h.changes.get(A))).toEqual(inShip(A));
  });

  test("a merge and an abandon without a shipment", async () => {
    const h = await setup();
    must(await h.changes.recordMerge(A, "fixture-sha"));
    expect(await effects(h)).toEqual([]);
    must(await h.changes.abandon(B, "user"));
    expect(await effects(h)).toEqual(["change:b:release"]);
  });

  test("an abandon moves the shipment and stores its release", async () => {
    const h = await setup();
    await ship(h, "open");
    must(await h.changes.abandon(A, "user"));
    expect(await shipped(h)).toMatchObject({ stage: "abandoned" });
    expect(await effects(h)).toEqual(["change:a:release"]);
  });

  test("Abandon during a merge", async () => {
    const h = await setup();
    await h.addTerm("Unit", A);
    const landing = await ship(h, "landing");
    const before = h.bus.published.length;
    expect(refusal(await h.changes.abandon(A, "user"))).toBe("merge-in-progress");
    expect(must(await h.changes.get(A))).toEqual(inShip(A));
    expect(await shipped(h)).toEqual(landing);
    expect(await h.docs.delta(A)).toHaveLength(1);
    expect(await h.docs.locks(P)).toHaveLength(1);
    expect(await effects(h)).toEqual([]);
    expect(h.typesSince(before)).toEqual([]);
  });

  test("Return during a merge", async () => {
    const h = await setup();
    const back = () => h.changes.returnToPhase(A, { phaseId: "build", reason: "more" }, "user");
    await ship(h, "landing");
    expect(refusal(await back())).toBe("merge-in-progress");
    expect(must(await h.changes.get(A))).toEqual(inShip(A));
  });

  test("a return moves the version of the shipment on", async () => {
    const h = await setup();
    const open = await ship(h, "open");
    const back = { phaseId: "build", reason: "more" };
    must(await h.changes.returnToPhase(A, back, "user"));
    expect(await shipped(h)).toEqual({ ...open, version: open.version + 1 });
  });
});
