import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ChangeId, DocId, DomainEvent } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopTracer,
} from "@livespec/contracts/fakes";
import { transact, type OutboxTables, type UnitOfWork } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import type { SpecConcurrency } from "../../src/domain/records.ts";
import {
  applyDeltaInUnit,
  createDocsRepository,
  createDurableDocs,
  discardDeltaInUnit,
  docsMigrations,
  type DocsTables,
} from "../../src/index.ts";
import { recordingLogger } from "../testing.ts";
import { P, START, change, content, must, unwrap } from "./harness.ts";

const A = change("a");
const B = change("b");

/** The caller's database has tables of its own besides the docs tables. */
type CallerTables = OutboxTables & DocsTables & { caller_rows: { id: string } };
type CallerUnit = UnitOfWork<CallerTables, DomainEvent>;

async function setup() {
  const store = await createTestStore<CallerTables>({ modules: [docsMigrations] });
  const clock = new ManualClock(START);
  const ids = new SequentialIdGenerator();
  const bus = new InMemoryEventBus();
  const { logger } = recordingLogger();
  let mode: SpecConcurrency = "lock";
  const docs = createDurableDocs({
    repo: createDocsRepository(store.db, clock),
    concurrency: { mode: async () => mode },
    clock,
    ids,
    logger,
    tracer: noopTracer,
    bus,
  });
  return {
    store,
    clock,
    ids,
    bus,
    logger,
    docs,
    setMode: (next: SpecConcurrency) => {
      mode = next;
    },
    addTerm: async (name: string, c = A) =>
      unwrap(
        await docs.writeDelta({
          projectId: P,
          changeId: c,
          op: "add",
          kind: "glossary-term",
          content: content.term(name),
        }),
      ).itemId,
    changeTerm: (itemId: DocId, c: ChangeId) =>
      docs.writeDelta({
        projectId: P,
        changeId: c,
        op: "change",
        itemId,
        content: content.term("Unit", `by ${c}`),
      }),
    inUnit: <T>(work: (unit: CallerUnit) => Promise<T>) =>
      transact(store.db, clock, (unit: CallerUnit) => work(unit)),
  };
}

let h: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => {
  h = await setup();
});
afterEach(() => h.store.dispose());

/** A living glossary term with version 1. */
async function livingTerm() {
  const id = await h.addTerm("Unit", change("seed"));
  unwrap(await h.docs.applyOnMerge(P, change("seed")));
  return id;
}

const publishedCount = () => h.bus.published.length;

describe("applyDeltaInUnit", () => {
  test("Applied delta rolls back with the caller", async () => {
    const term = await livingTerm();
    unwrap(await h.changeTerm(term, A));
    const [delta, locks, published] = [
      await h.docs.delta(A),
      await h.docs.locks(P),
      publishedCount(),
    ];
    expect(locks).toHaveLength(1);

    const run = h.inUnit(async (unit) => {
      expect(unwrap(await applyDeltaInUnit(h, unit, P, A)).versions).toHaveLength(1);
      throw new Error("boom");
    });

    await expect(run).rejects.toThrow("boom");
    expect(unwrap(await h.docs.history(P, term))).toHaveLength(1);
    expect(await h.docs.delta(A)).toEqual(delta);
    expect(await h.docs.locks(P)).toEqual(locks);
    expect(publishedCount()).toBe(published);
    const blocked = await h.changeTerm(term, B);
    expect(blocked.ok ? "written" : blocked.error.code).toBe("spec-locked");
  });

  test("Committed apply publishes through the caller", async () => {
    const one = await h.addTerm("One");
    const two = await h.addTerm("Two");
    const before = publishedCount();

    const { value, events } = await h.inUnit((unit) => applyDeltaInUnit(h, unit, P, A));

    expect(publishedCount()).toBe(before);
    await publishAfterCommit(h.bus, events, h.logger);
    const published = h.bus.published.slice(before);
    expect(published.map((e) => [e.type, e.payload])).toEqual([
      ["doc.version-created", { docId: one, version: 1 }],
      ["doc.version-created", { docId: two, version: 1 }],
      ["doc.locks-changed", { changeId: A }],
    ]);
    expect(events.map((e) => e.projectId)).toEqual([P, P, P]);
    expect(events.slice(0, 2)).toEqual([...unwrap(value).events]);
    expect(await h.docs.living(P)).toHaveLength(2);
    expect(await h.docs.delta(A)).toEqual([]);
    expect(await h.docs.locks(P)).toEqual([]);
  });

  test("Refusal writes nothing", async () => {
    const term = await livingTerm();
    h.setMode("detect");
    unwrap(await h.changeTerm(term, A));
    unwrap(await h.changeTerm(term, B));
    unwrap(await h.docs.applyOnMerge(P, B));
    const delta = await h.docs.delta(A);

    const { value, events } = await h.inUnit((unit) => applyDeltaInUnit(h, unit, P, A));

    expect(value.ok ? "applied" : value.error.code).toBe("spec-conflict");
    expect(events).toEqual([]);
    expect(await h.docs.delta(A)).toEqual(delta);
    expect(unwrap(await h.docs.history(P, term))).toHaveLength(2);
  });

  test("a refusal keeps held locks and records no lock event", async () => {
    const capability = unwrap(
      await h.docs.writeDelta({
        projectId: P,
        changeId: A,
        op: "add",
        kind: "capability",
        content: content.capability(),
      }),
    ).itemId;
    unwrap(
      await h.docs.writeDelta({
        projectId: P,
        changeId: A,
        op: "add",
        kind: "requirement",
        content: { ...content.requirement(capability), scenarios: [] },
      }),
    );
    const locks = await h.docs.locks(P);
    expect(locks).not.toEqual([]);

    const { value, events } = await h.inUnit((unit) => applyDeltaInUnit(h, unit, P, A));

    expect(value.ok ? "applied" : value.error.code).toBe("invalid-docs");
    expect(events).toEqual([]);
    expect(await h.docs.locks(P)).toEqual(locks);
  });
});

describe("discardDeltaInUnit", () => {
  test("Discard inside a unit", async () => {
    const term = await h.addTerm("Unit");
    expect(await h.docs.locks(P)).toHaveLength(1);
    const before = publishedCount();

    const { events } = await h.inUnit((unit) => discardDeltaInUnit(h, unit, P, A));

    expect(await h.docs.delta(A)).toEqual([]);
    expect(await h.docs.locks(P)).toEqual([]);
    expect(events.map((e) => e.type)).toEqual(["doc.delta-changed", "doc.locks-changed"]);
    expect(events.map((e) => e.payload)).toEqual([
      { changeId: A, itemIds: [term] },
      { changeId: A },
    ]);
    expect(must(events[0]).occurredAt).toEqual(START);
    expect(publishedCount()).toBe(before);
  });
});
