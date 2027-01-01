import { idOf, ok } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
} from "@livespec/contracts/fakes";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact, type ModuleMigrations, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { afterEach, describe, expect, test } from "bun:test";
import {
  changesMigrations,
  sqliteChangeRepositories,
  type ChangesTables,
} from "../../src/store/index.ts";
import type { ChangeUnit } from "../../src/server/deps.ts";
import { appendContextInUnit, createInUnit, stagesInUnit } from "../../src/server/in-unit.ts";
import {
  FakeChangeUnits,
  FakeGateStatus,
  FakeIncomingFindings,
  FakeInputSink,
  FakePhaseEntries,
  FakePlanRevisions,
  FakeMainSessions,
  FakePackFlows,
  FakeProjectRules,
  FakeSpecDeltas,
  FakeStuckRequests,
} from "../fakes/ports.ts";
import type { ChangesServiceDeps } from "../../src/server/deps.ts";
import {
  P1,
  P2,
  codeOf,
  must,
  recordingTracer,
  setupChanges,
  type Harness,
} from "./test-support.ts";

const callerMigrations: ModuleMigrations = {
  module: "callertest",
  migrations: {
    "202612200001_callertest_create_tables": {
      up: async (trx) => {
        await sql`create table caller_t (id text)`.execute(trx);
      },
    },
  },
};

type CallerDb = OutboxTables & ChangesTables & { caller_t: { id: string } };

let harness: Harness | undefined;
const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await harness?.dispose();
  harness = undefined;
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

/** A store with the changes and caller tables, and deps over fakes. */
async function setup() {
  const store = await createTestStore<CallerDb>({ modules: [changesMigrations, callerMigrations] });
  disposers.push(() => store.dispose());
  const bus = new InMemoryEventBus();
  const clock = new ManualClock(new Date("2026-12-20T10:00:00Z"));
  const stuck = new FakeStuckRequests();
  const deltas = new FakeSpecDeltas();
  const gates = new FakeGateStatus();
  const deps: ChangesServiceDeps = {
    db: store.db,
    repos: sqliteChangeRepositories,
    flows: new FakePackFlows(),
    projects: new FakeProjectRules(),
    deltas,
    gates,
    plans: new FakePlanRevisions(),
    exitChecks: [],
    signals: [],
    sessions: new FakeMainSessions(),
    inputs: new FakeInputSink(),
    incoming: new FakeIncomingFindings(),
    phaseEntries: new FakePhaseEntries(),
    units: new FakeChangeUnits(store.db, clock, { stuck, gates, deltas }),
    stuck,
    clock,
    ids: new SequentialIdGenerator(),
    bus,
    logger: noopLogger,
    tracer: recordingTracer(),
  };
  const run = <T>(work: (unit: ChangeUnit) => Promise<T>) => transact(store.db, deps.clock, work);
  return { deps, store, bus, run };
}

const named = (base: string, extra: object = {}) => ({
  projectId: P1,
  base,
  priority: "normal",
  dependsOn: [],
  context: { summary: "s", references: [] },
  ...extra,
});

describe("in-unit change writes", () => {
  test("created change rolls back with the caller", async () => {
    const { deps, store, bus, run } = await setup();
    const failing = run(async (unit) => {
      must(await createInUnit(deps, unit, named("rate-limit"), "user"));
      await sql`insert into caller_t (id) values ('x')`.execute(unit.trx);
      throw new Error("boom");
    });
    await expect(failing).rejects.toThrow("boom");
    const repo = sqliteChangeRepositories(store.db);
    expect(await repo.byProject(P1)).toEqual([]);
    expect(await repo.board(P1)).toBe(0);
    expect(bus.published).toEqual([]);
  });

  test("committed change publishes through the caller", async () => {
    const { deps, store, bus, run } = await setup();
    const { value, events } = await run((unit) =>
      createInUnit(deps, unit, named("rate-limit"), "user"),
    );
    const change = must(value);
    await publishAfterCommit(bus, events, deps.logger);
    expect(change.state.stage).toBe("not-started");
    expect(bus.published.map((e) => e.type)).toEqual(["change.created"]);
    const repo = sqliteChangeRepositories(store.db);
    expect((await repo.timeline(change.id)).map((s) => s.kind)).toEqual(["created"]);
  });

  test("same rules as the service", async () => {
    const { deps, store, run } = await setup();
    const { value } = await run((unit) => createInUnit(deps, unit, named("Add_Login"), "user"));
    expect(codeOf(value)).toBe("invalid-change");
    if (value.ok) throw new Error("expected refusal");
    expect(JSON.stringify(value.error.details)).toContain("name");
    const repo = sqliteChangeRepositories(store.db);
    expect(await repo.byProject(P1)).toEqual([]);
    expect(await repo.board(P1)).toBe(0);
  });

  test("appendContextInUnit refuses a started change and writes nothing", async () => {
    const h = await setupChanges();
    harness = h;
    const change = must(await h.service.create(named("rate-limit"), "user"));
    must(await h.service.start(change.id, "user"));
    const before = await h.service.boardVersion(P1);
    const { value } = await transact(h.store.db, h.clock, (unit: ChangeUnit) =>
      appendContextInUnit(h.deps, unit, change.id, "late", "user"),
    );
    expect(codeOf(value)).toBe("change-started");
    expect(await h.service.boardVersion(P1)).toBe(before);
  });

  test("a repeated key in one unit returns the same change", async () => {
    const { deps, run } = await setup();
    const { value } = await run(async (unit) => {
      const a = must(await createInUnit(deps, unit, named("rate-limit", { key: "k" }), "user"));
      const b = must(await createInUnit(deps, unit, named("rate-limit", { key: "k" }), "user"));
      return ok([a.id, b.id]);
    });
    const [a, b] = must(value);
    expect(a).toBe(b);
  });

  test("several writes in one unit bump the board once", async () => {
    const { deps, store, run } = await setup();
    const repo = sqliteChangeRepositories(store.db);
    const third = must((await run((u) => createInUnit(deps, u, named("third"), "user"))).value);
    const before = await repo.board(P1);
    await run(async (unit) => {
      must(await createInUnit(deps, unit, named("first"), "user"));
      must(await createInUnit(deps, unit, named("second"), "user"));
      must(await appendContextInUnit(deps, unit, third.id, "note", "user"));
      return ok(undefined);
    });
    expect(await repo.board(P1)).toBe(before + 1);
    expect((await repo.get(third.id))?.context.notes).toContain("note");
  });

  test("stagesInUnit returns names, stages and missing for another project's id", async () => {
    const { deps, run } = await setup();
    const { value } = await run(async (unit) => {
      const one = must(await createInUnit(deps, unit, named("one"), "user"));
      const other = must(await createInUnit(deps, unit, named("two", { projectId: P2 }), "user"));
      const unknown = idOf("change", "nope");
      const stages = await stagesInUnit(deps, unit, P1, [one.id, other.id, unknown]);
      return ok({ stages, one, other, unknown });
    });
    const { stages, one, other, unknown } = must(value);
    expect(stages.get(one.id)).toEqual({ name: "one", stage: "not-started" });
    expect(stages.get(other.id)).toBe("missing");
    expect(stages.get(unknown)).toBe("missing");
  });
});
