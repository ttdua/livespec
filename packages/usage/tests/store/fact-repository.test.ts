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
import { createFactRepository } from "../../src/store/fact-repository.ts";
import { createUsageFactsProjector } from "../../src/store/facts-projector.ts";
import { usageMigrations } from "../../src/store/migrations.ts";
import type { UsageTables } from "../../src/store/schema.ts";

type DB = OutboxTables & UsageTables;
const clock = { now: () => new Date(0) };
const stores: TestStore<DB>[] = [];
afterAll(() => Promise.all(stores.map((s) => s.dispose())));

async function setup() {
  const store = await createTestStore<DB>({ modules: [usageMigrations] });
  stores.push(store);
  attachProjectors<DB, DomainEvent>(store.db, [createUsageFactsProjector()]);
  return store.db;
}

const day = (d: number, h = 10) => new Date(Date.UTC(2026, 11, d, h));
const c1 = idOf("change", "c1");
const c2 = idOf("change", "c2");
const pA = idOf("project", "pa");
const pB = idOf("project", "pb");
const u1 = idOf("unit", "u1");

function ev<T extends EventType>(
  type: T,
  id: string,
  project: typeof pA,
  payload: EventPayloads[T],
  at: Date,
): EventOf<T> {
  return { id: idOf("event", id), type, occurredAt: at, projectId: project, payload };
}

async function seed(db: Awaited<ReturnType<typeof setup>>) {
  await transact(db, clock, async (uow: UnitOfWork<DB, DomainEvent>) => {
    const r = (e: DomainEvent) => uow.recordEvent(e);
    r(ev("change.merged", "m1", pA, { changeId: c1, sha: "s" }, day(5)));
    r(ev("change.merged", "m2", pA, { changeId: c2, sha: "s" }, day(5)));
    r(ev("change.merged", "m3", pB, { changeId: c1, sha: "s" }, day(5)));
    r(
      ev(
        "request.opened",
        "q1",
        pA,
        { requestId: idOf("request", "rq1"), kind: "question", changeId: c1 },
        day(5),
      ),
    );
    r(
      ev(
        "request.opened",
        "q2",
        pA,
        { requestId: idOf("request", "rq2"), kind: "question", changeId: c1 },
        day(1),
      ),
    );
    r(
      ev(
        "review.finished",
        "v1",
        pA,
        { changeId: c1, phaseKind: "build", round: 1, findings: 1 },
        day(5),
      ),
    );
    r(
      ev(
        "unit.attempt-finished",
        "a0",
        pA,
        { changeId: c1, unitId: u1, round: 1, outcome: "red" },
        day(1),
      ),
    );
    r(
      ev(
        "unit.attempt-finished",
        "a1",
        pA,
        { changeId: c1, unitId: u1, round: 2, outcome: "green" },
        day(5),
      ),
    );
    r(
      ev(
        "decider.decided",
        "d1",
        pA,
        { decision: "session", entry: "x", failedEntries: [] },
        day(5),
      ),
    );
    r(
      ev(
        "decider.decided",
        "d2",
        pB,
        { decision: "session", entry: "x", failedEntries: [] },
        day(5),
      ),
    );
  });
}

const W = { from: day(3, 0), to: day(8, 0) };

test("list filters by window and project", async () => {
  const db = await setup();
  await seed(db);
  const f = await createFactRepository(db).list({ ...W, projectId: pA });
  expect(f.changes.map((c) => String(c.eventId))).toEqual(["m1", "m2"]);
  expect(f.requests.map((r) => String(r.requestId))).toEqual(["rq1"]);
  expect(f.attempts.map((a) => String(a.eventId))).toEqual(["a1"]);
  expect(f.reviews).toHaveLength(1);
  expect(f.decisions.map((d) => String(d.eventId))).toEqual(["d1"]);
});

test("list by change; decisions ignore changeId", async () => {
  const db = await setup();
  await seed(db);
  const f = await createFactRepository(db).list({ ...W, projectId: pA, changeId: c2 });
  expect(f.changes.map((c) => String(c.eventId))).toEqual(["m2"]);
  expect(f.requests).toEqual([]);
  expect(f.decisions.map((d) => String(d.eventId))).toEqual(["d1"]);
});

test("window end is exclusive; requests use opened_at", async () => {
  const db = await setup();
  await seed(db);
  const f = await createFactRepository(db).list({ from: day(1, 0), to: day(5, 10) });
  expect(f.requests.map((r) => String(r.requestId))).toEqual(["rq2"]);
});

test("attemptsOfUnits ignores the window", async () => {
  const db = await setup();
  await seed(db);
  const a = await createFactRepository(db).attemptsOfUnits([u1]);
  expect(a.map((x) => String(x.eventId)).toSorted()).toEqual(["a0", "a1"]);
  expect(await createFactRepository(db).attemptsOfUnits([])).toEqual([]);
});

test("mergedChangeIds", async () => {
  const db = await setup();
  await seed(db);
  const repo = createFactRepository(db);
  expect([...(await repo.mergedChangeIds({ ...W, projectId: pA }))].toSorted()).toEqual([c1, c2]);
  expect(await repo.mergedChangeIds({ ...W, projectId: pA, changeId: c2 })).toEqual([c2]);
});

test("works on a transaction handle", async () => {
  const db = await setup();
  await seed(db);
  const out = await db.transaction().execute(async (trx) => {
    const repo = createFactRepository(trx);
    return {
      changes: (await repo.list({ ...W })).changes.length,
      attempts: (await repo.attemptsOfUnits([u1])).length,
      merged: (await repo.mergedChangeIds({ ...W, projectId: pA })).length,
      deleted: await repo.deleteBefore(day(2, 0)),
    };
  });
  expect(out).toEqual({ changes: 3, attempts: 2, merged: 2, deleted: 2 });
  expect(await createFactRepository(db).attemptsOfUnits([u1])).toHaveLength(1);
  expect(
    (await createFactRepository(db).list({ from: day(1, 0), to: day(2, 0) })).requests,
  ).toEqual([]);
});

test("a corrupt failed_entries row names its table and id", async () => {
  const db = await setup();
  await db
    .insertInto("usage_decisions")
    .values({
      event_id: "bad",
      project_id: "pa",
      decision: "session",
      entry: "x",
      failed_entries: '{"not":"an array"}',
      at: day(5).getTime(),
    })
    .execute();
  await expect(createFactRepository(db).list({ ...W })).rejects.toThrow(
    "corrupt usage_decisions bad failed_entries",
  );
});

test("a corrupt change-event kind names its table and id", async () => {
  const db = await setup();
  await db
    .insertInto("usage_change_events")
    .values({
      event_id: "bad-kind",
      project_id: "pa",
      change_id: "c1",
      kind: "exploded",
      phase_kind: null,
      at: day(5).getTime(),
    })
    .execute();
  await expect(createFactRepository(db).list({ ...W })).rejects.toThrow(
    "corrupt usage_change_events bad-kind: unknown kind exploded",
  );
});

test("deleteBefore removes old rows of all tables and counts them", async () => {
  const db = await setup();
  await seed(db);
  const repo = createFactRepository(db);
  // rq2 (request, day 1) and a0 (attempt, day 1)
  expect(await repo.deleteBefore(day(2, 0))).toBe(2);
  expect(await repo.deleteBefore(day(2, 0))).toBe(0);
  expect(await repo.deleteBefore(day(9, 0))).toBe(8);
});

test("attemptsOfChange is bounded, newest kept, oldest first, since inclusive", async () => {
  const db = await setup();
  await seed(db);
  const repo = createFactRepository(db);
  const all = await repo.attemptsOfChange(c1, day(1), 10);
  expect(all.truncated).toBe(false);
  expect(all.attempts.map((a) => String(a.eventId))).toEqual(["a0", "a1"]);
  const cut = await repo.attemptsOfChange(c1, day(1), 1);
  expect(cut.truncated).toBe(true);
  expect(cut.attempts.map((a) => String(a.eventId))).toEqual(["a1"]);
  const later = await repo.attemptsOfChange(c1, day(2), 10);
  expect(later.attempts.map((a) => String(a.eventId))).toEqual(["a1"]);
  expect((await repo.attemptsOfChange(c2, day(1), 10)).attempts).toEqual([]);
});

test("reviewsOfChange is bounded, since inclusive and excludes other changes", async () => {
  const db = await setup();
  await seed(db);
  const repo = createFactRepository(db);
  const got = await repo.reviewsOfChange(c1, day(5), 10);
  expect(got.truncated).toBe(false);
  expect(got.reviews.map((r) => String(r.eventId))).toEqual(["v1"]);
  expect((await repo.reviewsOfChange(c1, day(6), 10)).reviews).toEqual([]);
  expect((await repo.reviewsOfChange(c2, day(1), 10)).reviews).toEqual([]);
  expect((await repo.reviewsOfChange(c1, day(1), 0)).truncated).toBe(true);
});
