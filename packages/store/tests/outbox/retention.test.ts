import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Kysely } from "kysely";
import { createTestStore, type TestStore } from "../testing";
import { transact } from "../../src/transaction";
import { createEffectDispatcher } from "../../src/outbox/effect-dispatcher";
import {
  createOutboxRetention,
  OUTBOX_RETENTION_INTERVAL_MS,
  pruneDoneEffects,
} from "../../src/outbox/retention";
import type { OutboxTables } from "../../src/outbox/schema";
import {
  createDeferred,
  createFakeClock,
  createManualScheduler,
  createRecordingLogger,
  insertEffectRow,
  type FakeClock,
} from "./test-support";

const DAY = 86_400_000;
const NOW = 100 * DAY;

let store: TestStore<OutboxTables>;
let db: Kysely<OutboxTables>;
let clock: FakeClock;

beforeEach(async () => {
  store = await createTestStore();
  db = store.db;
  clock = createFakeClock(NOW);
});

afterEach(async () => {
  await store.dispose();
});

async function payloadOf(key: string): Promise<{ payload: string; last_error: string | null }> {
  return db
    .selectFrom("store_effects")
    .select(["payload", "last_error"])
    .where("idempotency_key", "=", key)
    .executeTakeFirstOrThrow();
}

test("old done effects lose their payload and keep their key", async () => {
  await insertEffectRow(db, {
    kind: "k",
    key: "old",
    state: "done",
    updatedAt: NOW - 8 * DAY,
    lastError: "x",
  });
  await insertEffectRow(db, { kind: "k", key: "edge", state: "done", updatedAt: NOW - 7 * DAY });
  await insertEffectRow(db, { kind: "k", key: "fresh", state: "done", updatedAt: NOW - 6 * DAY });
  await insertEffectRow(db, {
    kind: "k",
    key: "failed",
    state: "failed",
    updatedAt: NOW - 8 * DAY,
  });
  await insertEffectRow(db, {
    kind: "k",
    key: "pending",
    state: "pending",
    updatedAt: NOW - 8 * DAY,
  });

  expect(await pruneDoneEffects(db, NOW - 7 * DAY)).toBe(1);

  expect(await payloadOf("old")).toEqual({ payload: "null", last_error: null });
  for (const key of ["edge", "fresh", "failed", "pending"]) {
    expect((await payloadOf(key)).payload).toBe('{"n":1}');
  }
});

test("pruned key still blocks a second run", async () => {
  await insertEffectRow(db, { kind: "k", key: "same", state: "done", updatedAt: NOW - 8 * DAY });
  await pruneDoneEffects(db, NOW - 7 * DAY);

  const result = await transact<OutboxTables, never, void>(db, clock, async (uow) => {
    expect(await uow.enqueueEffect({ kind: "k", idempotencyKey: "same", payload: {} })).toEqual({
      added: false,
    });
  });
  expect(result.enqueuedEffects).toEqual([]);

  let attempts = 0;
  const dispatcher = createEffectDispatcher({
    db,
    clock,
    handlers: {
      k: () => {
        attempts += 1;
        return Promise.resolve();
      },
    },
    onFailed: () => undefined,
    onError: () => undefined,
  });
  expect(await dispatcher.runDue()).toBe(0);
  expect(attempts).toBe(0);
});

test("retention repeats daily and reads the retention each run", async () => {
  const scheduler = createManualScheduler();
  const days = [30, 1];
  await insertEffectRow(db, { kind: "k", key: "a", state: "done", updatedAt: NOW - 2 * DAY });
  const retention = createOutboxRetention({
    db,
    clock,
    scheduler,
    logger: createRecordingLogger(),
    retentionDays: () => Promise.resolve(days.shift() ?? 30),
  });

  retention.start();
  await retention.settled();
  expect((await payloadOf("a")).payload).toBe('{"n":1}');
  expect(scheduler.pending.map((t) => t.delayMs)).toEqual([OUTBOX_RETENTION_INTERVAL_MS]);

  clock.advance(DAY);
  scheduler.fire();
  await retention.settled();
  expect((await payloadOf("a")).payload).toBe("null");
  await retention.stop();
});

test("failed run does not stop the retention", async () => {
  const scheduler = createManualScheduler();
  const logger = createRecordingLogger();
  await insertEffectRow(db, { kind: "k", key: "a", state: "done", updatedAt: NOW - 8 * DAY });
  let calls = 0;
  const retention = createOutboxRetention({
    db,
    clock,
    scheduler,
    logger,
    retentionDays: () => {
      calls += 1;
      return calls === 1 ? Promise.reject(new Error("boom")) : Promise.resolve(7);
    },
  });

  retention.start();
  await retention.settled();
  expect(logger.lines.map((l) => l.level)).toEqual(["warn"]);
  expect((await payloadOf("a")).payload).toBe('{"n":1}');

  scheduler.fire();
  await retention.settled();
  expect((await payloadOf("a")).payload).toBe("null");
  await retention.stop();
});

test.each([0, -1, 7.5, Number.NaN])("invalid retention prunes nothing: %p", async (invalid) => {
  const logger = createRecordingLogger();
  await insertEffectRow(db, { kind: "k", key: "a", state: "done", updatedAt: NOW - 8 * DAY });
  const retention = createOutboxRetention({
    db,
    clock,
    scheduler: createManualScheduler(),
    logger,
    retentionDays: () => Promise.resolve(invalid),
  });

  retention.start();
  await retention.settled();

  expect(logger.lines.map((l) => l.level)).toEqual(["warn"]);
  expect((await payloadOf("a")).payload).toBe('{"n":1}');
  await retention.stop();
});

test("stop waits for the run and ends the task", async () => {
  const scheduler = createManualScheduler();
  const gate = createDeferred();
  let calls = 0;
  const retention = createOutboxRetention({
    db,
    clock,
    scheduler,
    logger: createRecordingLogger(),
    retentionDays: async () => {
      calls += 1;
      await gate.promise;
      return 7;
    },
  });

  retention.start();
  let stopped = false;
  const stopping = (async () => {
    await retention.stop();
    stopped = true;
  })();
  await Promise.resolve();
  expect(stopped).toBe(false);

  gate.resolve();
  await stopping;
  expect(stopped).toBe(true);

  expect(scheduler.pending).toEqual([]);
  expect(calls).toBe(1);
});
