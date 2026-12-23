import { afterAll, expect, test } from "bun:test";
import {
  idOf,
  type DomainEvent,
  type EventOf,
  type EventPayloads,
  type EventType,
} from "@livespec/contracts";
import { attachProjectors, transact, type OutboxTables, type UnitOfWork } from "@livespec/store";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import { computeWorkflowMetrics } from "../../src/domain/metrics/index.ts";
import { createFactRepository } from "../../src/store/fact-repository.ts";
import { createUsageFactsProjector } from "../../src/store/facts-projector.ts";
import { usageMigrations } from "../../src/store/migrations.ts";
import type { UsageTables } from "../../src/store/schema.ts";

type DB = OutboxTables & UsageTables;
type Uow = UnitOfWork<DB, DomainEvent>;
const clock = { now: () => new Date(0) };
const stores: TestStore<DB>[] = [];
afterAll(() => Promise.all(stores.map((s) => s.dispose())));

async function setup() {
  const store = await createTestStore<DB>({ modules: [usageMigrations] });
  stores.push(store);
  attachProjectors<DB, DomainEvent>(store.db, [createUsageFactsProjector()]);
  return store.db;
}

const T = (hhmm: string) => new Date(`2026-12-01T${hhmm}:00.000Z`);

function ev<E extends EventType>(
  type: E,
  id: string,
  payload: EventPayloads[E],
  at = "10:00",
): EventOf<E> {
  return {
    id: idOf("event", id),
    type,
    occurredAt: T(at),
    projectId: idOf("project", "p1"),
    payload,
  };
}

const c1 = idOf("change", "c1");
const u1 = idOf("unit", "u1");
const r1 = idOf("request", "r1");
const WINDOW = { from: T("00:00"), to: new Date("2026-12-02T00:00:00.000Z") };

const record = (db: Awaited<ReturnType<typeof setup>>, ...events: DomainEvent[]) =>
  transact(db, clock, async (uow: Uow) => {
    for (const e of events) uow.recordEvent(e);
  });

const opened = (at = "10:00") =>
  ev("request.opened", "e-open", { requestId: r1, kind: "question", changeId: c1 }, at);
const answered = (id: string, at: string) =>
  ev("request.answered", id, { requestId: r1, optionId: "o" }, at);

test("one row per relevant event for all seven types", async () => {
  const db = await setup();
  await record(
    db,
    ev("change.created", "e1", { changeId: c1, name: "n" }),
    ev("change.phase-entered", "e2", { changeId: c1, phaseId: "p", phaseKind: "build" }),
    ev("change.merged", "e3", { changeId: c1, sha: "abc" }),
    ev("change.abandoned", "e4", { changeId: c1 }),
    opened(),
    ev("review.finished", "e6", {
      changeId: c1,
      unitId: u1,
      phaseKind: "build",
      persona: "sec",
      round: 1,
      findings: 3,
    }),
    ev("unit.attempt-finished", "e7", { changeId: c1, unitId: u1, round: 1, outcome: "green" }),
    ev("decider.decided", "e8", { decision: "session", entry: "x", failedEntries: ["a", "b"] }),
  );
  const f = await createFactRepository(db).list({ ...WINDOW });
  expect(f.changes.map((c) => c.kind).toSorted()).toEqual([
    "abandoned",
    "created",
    "merged",
    "phase-entered",
  ]);
  expect(f.changes.find((c) => c.kind === "phase-entered")?.phaseKind).toBe("build");
  expect(f.requests).toHaveLength(1);
  expect(f.reviews).toEqual([
    expect.objectContaining({ persona: "sec", findings: 3, unitId: u1, round: 1 }),
  ]);
  expect(f.attempts).toHaveLength(1);
  expect(f.decisions).toEqual([expect.objectContaining({ failedEntries: ["a", "b"] })]);
});

test("fact commits with its event", async () => {
  const db = await setup();
  const run = transact(db, clock, async (uow: Uow) => {
    uow.recordEvent(ev("change.merged", "e1", { changeId: c1, sha: "s" }));
    throw new Error("boom");
  });
  await expect(run).rejects.toThrow("boom");
  expect(await db.selectFrom("usage_change_events").selectAll().execute()).toEqual([]);
});

test("same event once", async () => {
  const db = await setup();
  const review = ev("review.finished", "e1", {
    changeId: c1,
    phaseKind: "build",
    round: 1,
    findings: 4,
  });
  const attempt = ev("unit.attempt-finished", "e2", {
    changeId: c1,
    unitId: u1,
    round: 1,
    outcome: "red",
  });
  await record(db, review, attempt);
  await record(db, review, attempt);
  const repo = createFactRepository(db);
  const facts = await repo.list({ ...WINDOW });
  expect(facts.reviews).toHaveLength(1);
  expect(facts.attempts).toHaveLength(1);
  const m = computeWorkflowMetrics({
    records: [],
    mergedChangeRecords: [],
    facts,
    unitAttempts: await repo.attemptsOfUnits([u1]),
    costOf: () => ({ kind: "unpriced" }),
    now: T("12:00"),
  });
  expect(m.findingsPerReview).toBe(4);
  expect(m.units.roundsPerUnit).toBe(1);
});

test("unrelated events write nothing", async () => {
  const db = await setup();
  await record(
    db,
    ev("input.queued", "e1", { inputId: idOf("input", "i"), sessionId: idOf("session", "s") }),
    ev("doc.version-created", "e2", { docId: idOf("doc", "d"), version: 1 }),
  );
  for (const t of [
    "usage_change_events",
    "usage_requests",
    "usage_reviews",
    "usage_unit_attempts",
    "usage_decisions",
  ] as const) {
    expect(await db.selectFrom(t).selectAll().execute()).toEqual([]);
  }
});

const requestsOf = async (db: Awaited<ReturnType<typeof setup>>) =>
  (await createFactRepository(db).list({ ...WINDOW })).requests;

test("answer closes the request fact", async () => {
  const db = await setup();
  await record(db, opened("10:00"));
  await record(db, answered("a1", "10:20"));
  expect(await requestsOf(db)).toEqual([
    expect.objectContaining({ openedAt: T("10:00"), answeredAt: T("10:20") }),
  ]);
});

test("second answer keeps the first time", async () => {
  const db = await setup();
  await record(db, opened("10:00"));
  await record(db, answered("a1", "10:20"));
  await record(db, answered("a2", "10:50"));
  expect((await requestsOf(db))[0]?.answeredAt).toEqual(T("10:20"));
});

test("answer before open in one unit is ignored", async () => {
  const db = await setup();
  await record(db, answered("a1", "09:50"), opened("10:00"));
  const [r] = await requestsOf(db);
  expect(r?.answeredAt).toBeUndefined();
  expect(r?.openedAt).toEqual(T("10:00"));
});

test("answer for an unknown request is ignored", async () => {
  const db = await setup();
  await record(db, answered("a1", "10:20"));
  expect(await requestsOf(db)).toEqual([]);
});

test("Closed review and withdrawal end the waiting", async () => {
  const db = await setup();
  const [review, gate, asked] = [
    idOf("request", "review"),
    idOf("request", "gate"),
    idOf("request", "asked"),
  ];
  const open = (requestId: typeof review, kind: "shaping-review" | "define-gate" | "question") =>
    ev("request.opened", `open-${requestId}`, { requestId, kind }, "10:00");
  await record(
    db,
    open(review, "shaping-review"),
    open(gate, "define-gate"),
    open(asked, "question"),
  );
  await record(
    db,
    ev("request.changes-requested", "c1", { requestId: review, round: 1 }, "10:20"),
    ev("request.changes-requested", "c2", { requestId: gate, round: 1 }, "10:20"),
    ev("request.withdrawn", "w1", { requestId: asked }, "10:30"),
  );
  await record(db, ev("request.withdrawn", "w2", { requestId: review }, "10:40"));
  const ends = new Map((await requestsOf(db)).map((r) => [r.kind, r.answeredAt]));
  expect(ends).toEqual(
    new Map([
      ["shaping-review", T("10:20")],
      ["define-gate", undefined],
      ["question", T("10:30")],
    ]),
  );
});
