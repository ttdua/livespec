import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Kysely } from "kysely";
import { createTestStore, type TestStore } from "../testing";
import { transact } from "../../src/transaction";
import type { NewEffect } from "../../src/outbox/enqueue";
import {
  createEffectRunner,
  type EffectHandler,
  type EffectRunner,
  type EffectToRun,
  type FailedEffect,
} from "../../src/outbox/effect-runner";
import type { OutboxTables } from "../../src/outbox/schema";
import { createFakeClock, type FakeClock } from "./test-support";

const backoff = { baseMs: 1000, maxMs: 60000 };

let store: TestStore<OutboxTables>;
let db: Kysely<OutboxTables>;
let clock: FakeClock;
let failed: FailedEffect[];
let handlers: Record<string, EffectHandler>;
let runner: EffectRunner;

beforeEach(async () => {
  store = await createTestStore();
  db = store.db;
  clock = createFakeClock(1_000_000);
  failed = [];
  handlers = {};
  runner = createEffectRunner({
    db,
    handlers,
    clock,
    backoff,
    onFailed: (effect) => failed.push(effect),
  });
});

afterEach(async () => {
  await store.dispose();
});

async function commit(effect: NewEffect): Promise<number> {
  const result = await transact(db, clock, (uow) => uow.enqueueEffect(effect));
  const added = result.value;
  if (!added.added) throw new Error("effect not added");
  return added.effect.id;
}

const notify = (key: string, kind = "notify"): NewEffect => ({
  kind,
  idempotencyKey: key,
  payload: { key },
});

function row(id: number) {
  return db.selectFrom("store_effects").selectAll().where("id", "=", id).executeTakeFirstOrThrow();
}

test("performs a committed effect once", async () => {
  const calls: EffectToRun[] = [];
  handlers.notify = async (effect) => {
    calls.push(effect);
  };
  const id = await commit(notify("k1"));
  expect(await runner.runDue()).toBe(1);
  expect(await runner.runDue()).toBe(0);
  expect(calls).toEqual([{ id, kind: "notify", idempotencyKey: "k1", payload: { key: "k1" } }]);
  expect((await row(id)).state).toBe("done");
});

test("runs due effects one at a time in order", async () => {
  const log: string[] = [];
  handlers.notify = async (effect) => {
    log.push(`start:${effect.idempotencyKey}`);
    await Promise.resolve();
    log.push(`end:${effect.idempotencyKey}`);
  };
  await commit(notify("k1"));
  await commit(notify("k2"));
  await runner.runDue();
  expect(log).toEqual(["start:k1", "end:k1", "start:k2", "end:k2"]);
});

test("leaves an effect that is not yet due", async () => {
  let called = 0;
  handlers.notify = async () => {
    called++;
  };
  const id = await commit(notify("k1"));
  await db
    .updateTable("store_effects")
    .set({ next_attempt_at: clock.nowMs() + 5000 })
    .where("id", "=", id)
    .execute();
  expect(await runner.runDue()).toBe(0);
  expect(called).toBe(0);
});

test("recovers an interrupted effect", async () => {
  let called = 0;
  handlers.notify = async () => {
    called++;
  };
  const id = await commit(notify("k1"));
  await db.updateTable("store_effects").set({ state: "running" }).where("id", "=", id).execute();
  expect(await runner.runDue()).toBe(0);
  expect(await runner.recover()).toBe(1);
  expect((await row(id)).state).toBe("pending");
  await runner.runDue();
  expect(called).toBe(1);
});

test("effect from a rolled-back transaction never runs", async () => {
  let called = 0;
  handlers.notify = async () => {
    called++;
  };
  await expect(
    transact(db, clock, async (uow) => {
      await uow.enqueueEffect(notify("kr"));
      throw new Error("boom");
    }),
  ).rejects.toThrow("boom");
  const rows = await db
    .selectFrom("store_effects")
    .selectAll()
    .where("idempotency_key", "=", "kr")
    .execute();
  expect(rows).toEqual([]);
  expect(await runner.runDue()).toBe(0);
  expect(called).toBe(0);
});

test("retries a failing effect with backoff", async () => {
  let called = 0;
  handlers.notify = async () => {
    called++;
    if (called <= 2) throw new Error("fail");
  };
  const id = await commit(notify("k1"));
  await runner.runDue();
  let current = await row(id);
  expect(current.state).toBe("pending");
  expect(current.consecutive_failures).toBe(1);
  expect(current.next_attempt_at).toBe(clock.nowMs() + 1000);

  clock.advance(999);
  await runner.runDue();
  expect(called).toBe(1);
  clock.advance(1);
  await runner.runDue();
  expect(called).toBe(2);
  current = await row(id);
  expect(current.next_attempt_at).toBe(clock.nowMs() + 2000);

  clock.advance(1999);
  await runner.runDue();
  expect(called).toBe(2);
  clock.advance(1);
  await runner.runDue();
  expect(called).toBe(3);
  expect((await row(id)).state).toBe("done");
});

test("reports after three failures in a row", async () => {
  let called = 0;
  handlers.notify = async () => {
    called++;
    throw new Error("down");
  };
  const id = await commit(notify("k1"));
  await runner.runDue();
  clock.advance(1000);
  await runner.runDue();
  expect(failed).toEqual([]);
  clock.advance(2000);
  await runner.runDue();
  const current = await row(id);
  expect(current.state).toBe("failed");
  expect(current.last_error).toBe("down");
  expect(failed).toEqual([{ id, kind: "notify", idempotencyKey: "k1", lastError: "down" }]);
  clock.advance(3_600_000);
  await runner.runDue();
  expect(called).toBe(3);
});

test("surfaces an effect without a handler", async () => {
  const id = await commit(notify("k1", "unknown.kind"));
  for (const advance of [0, 1000, 2000]) {
    clock.advance(advance);
    await runner.runDue();
  }
  const current = await row(id);
  expect(current.state).toBe("failed");
  expect(current.last_error).toContain("unknown.kind");
  expect(failed).toHaveLength(1);
});

test("records a thrown non-Error value as a failure message", async () => {
  handlers.notify = () => rejectWith("nope");
  const first = await commit(notify("k1"));
  await runner.runDue();
  expect((await row(first)).last_error).toBe("nope");

  handlers.other = () => rejectWith(undefined);
  const second = await commit(notify("k2", "other"));
  await runner.runDue();
  const message = (await row(second)).last_error;
  expect(typeof message).toBe("string");
  expect(message).not.toBe("");
});

// Handlers may reject with any value; `throw` of a non-Error is forbidden by lint, a rejection is not.
function rejectWith(reason: unknown): Promise<never> {
  const { promise, reject } = Promise.withResolvers<never>();
  reject(reason);
  return promise;
}

async function makeFailed(): Promise<number> {
  handlers.notify = async () => {
    throw new Error("down");
  };
  const id = await commit(notify("k1"));
  for (const advance of [0, 1000, 2000]) {
    clock.advance(advance);
    await runner.runDue();
  }
  expect((await row(id)).state).toBe("failed");
  return id;
}

test("retries a failed effect on request", async () => {
  const id = await makeFailed();
  expect(await runner.retryFailed(id)).toBe(true);
  const current = await row(id);
  expect(current.state).toBe("pending");
  expect(current.consecutive_failures).toBe(0);
  expect(current.next_attempt_at).toBe(clock.nowMs());
  handlers.notify = async () => {};
  await runner.runDue();
  expect((await row(id)).state).toBe("done");
});

test("retry of an effect that is not failed changes nothing", async () => {
  const id = await commit(notify("k1"));
  const before = await row(id);
  expect(await runner.retryFailed(id)).toBe(false);
  expect(await runner.retryFailed(999999)).toBe(false);
  expect(await row(id)).toEqual(before);
});

test("a success resets the failure count", async () => {
  let called = 0;
  handlers.notify = async () => {
    called++;
    if (called === 1) throw new Error("once");
  };
  const id = await commit(notify("k1"));
  await runner.runDue();
  clock.advance(1000);
  await runner.runDue();
  const current = await row(id);
  expect(current.state).toBe("done");
  expect(current.consecutive_failures).toBe(0);
});

const rearmItself = () => transact(db, clock, (uow) => uow.rearmEffect(notify("k1")));

test("Effect rearmed while it runs", async () => {
  let called = 0;
  handlers.notify = async () => {
    called++;
    if (called === 1) await rearmItself();
  };
  const id = await commit(notify("k1"));
  expect(await runner.runDue()).toBe(2);
  expect(called).toBe(2);
  expect((await row(id)).state).toBe("done");
});

test("Running effect fails after it was rearmed", async () => {
  const claimedAgain: Awaited<ReturnType<typeof row>>[] = [];
  let called = 0;
  handlers.notify = async (effect) => {
    called++;
    if (called === 1) {
      await rearmItself();
      throw new Error("late");
    }
    claimedAgain.push(await row(effect.id));
  };
  await commit(notify("k1"));
  await runner.runDue();
  expect(claimedAgain).toMatchObject([
    { state: "running", consecutive_failures: 0, next_attempt_at: clock.nowMs() },
  ]);
  expect(failed).toEqual([]);
});

async function rearmFinished(): Promise<void> {
  const done = await commit(notify("k-done"));
  const exhausted = await commit(notify("k-failed", "other"));
  await db.updateTable("store_effects").set({ state: "done" }).where("id", "=", done).execute();
  await db
    .updateTable("store_effects")
    .set({ state: "failed", consecutive_failures: 3, last_error: "down" })
    .where("id", "=", exhausted)
    .execute();
  await transact(db, clock, async (uow) => {
    await uow.rearmEffect({ kind: "notify", idempotencyKey: "k-done", payload: { again: true } });
    await uow.rearmEffect({ kind: "other", idempotencyKey: "k-failed", payload: { again: true } });
  });
}

test("Finished effect runs again", async () => {
  const calls: unknown[] = [];
  const record: EffectHandler = async (effect) => {
    calls.push([effect.idempotencyKey, effect.payload]);
  };
  handlers.notify = record;
  handlers.other = record;
  await rearmFinished();
  await runner.runDue();
  expect(calls).toEqual([
    ["k-done", { again: true }],
    ["k-failed", { again: true }],
  ]);
  expect(await db.selectFrom("store_effects").select("id").execute()).toHaveLength(2);
});

test("a failure of a finished effect that runs again counts as the first", async () => {
  handlers.notify = () => rejectWith("down again");
  handlers.other = () => rejectWith("down again");
  await rearmFinished();
  await runner.runDue();
  const rows = await db.selectFrom("store_effects").select("consecutive_failures").execute();
  expect(rows).toEqual([{ consecutive_failures: 1 }, { consecutive_failures: 1 }]);
});
