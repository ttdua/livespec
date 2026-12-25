import { afterEach, beforeEach, expect, test } from "bun:test";
import { sql, type Kysely } from "kysely";
import type { Clock } from "../../src/clock";
import { createTestStore, type TestStore } from "../testing";
import { transact, type UnitOfWork } from "../../src/transaction";
import { enqueueEffect, rearmEffect } from "../../src/outbox/enqueue";
import type { OutboxTables } from "../../src/outbox/schema";

const clock: Clock = { now: () => new Date(1_000_000) };

let store: TestStore<OutboxTables>;
let db: Kysely<OutboxTables>;

beforeEach(async () => {
  store = await createTestStore();
  db = store.db;
});

afterEach(async () => {
  await store.dispose();
});

async function rowCount(key: string): Promise<number> {
  const row = await db
    .selectFrom("store_effects")
    .where("idempotency_key", "=", key)
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .executeTakeFirstOrThrow();
  return row.n;
}

test("stores a pending effect due now", async () => {
  const result = await db
    .transaction()
    .execute((trx) =>
      enqueueEffect(trx, clock, { kind: "notify", idempotencyKey: "k", payload: { to: "u" } }),
    );
  const row = await db
    .selectFrom("store_effects")
    .selectAll()
    .where("idempotency_key", "=", "k")
    .executeTakeFirstOrThrow();
  expect(row.state).toBe("pending");
  expect(row.consecutive_failures).toBe(0);
  expect(row.next_attempt_at).toBe(1_000_000);
  expect(JSON.parse(row.payload)).toEqual({ to: "u" });
  expect(row.last_error).toBeNull();
  expect(result).toEqual({
    added: true,
    effect: { id: row.id, kind: "notify", idempotencyKey: "k" },
  });
});

test("ignores a reserved key in any state", async () => {
  for (const state of ["done", "failed"] as const) {
    const key = `key-${state}`;
    await db
      .transaction()
      .execute((trx) =>
        enqueueEffect(trx, clock, { kind: "notify", idempotencyKey: key, payload: {} }),
      );
    await sql`update store_effects set state = ${state} where idempotency_key = ${key}`.execute(db);
    const again = await db
      .transaction()
      .execute((trx) =>
        enqueueEffect(trx, clock, { kind: "notify", idempotencyKey: key, payload: {} }),
      );
    expect(again).toEqual({ added: false });
    expect(await rowCount(key)).toBe(1);
  }
});

test("rejects a payload that cannot be serialised", async () => {
  const bad = { kind: "notify", idempotencyKey: "bad", payload: { n: 1n } };
  await expect(db.transaction().execute((trx) => enqueueEffect(trx, clock, bad))).rejects.toThrow();
  await expect(
    transact(db, clock, async (uow: UnitOfWork<OutboxTables, never>) => {
      await uow.enqueueEffect({ kind: "notify", idempotencyKey: "ok", payload: {} });
      await uow.enqueueEffect(bad);
    }),
  ).rejects.toThrow();
  expect(await rowCount("ok")).toBe(0);
  expect(await rowCount("bad")).toBe(0);
});

const rearmed = { kind: "mail", idempotencyKey: "r", payload: { n: 2 } };

const rearm = () => db.transaction().execute((trx) => rearmEffect(trx, clock, rearmed));

function storedRow() {
  return db
    .selectFrom("store_effects")
    .selectAll()
    .where("idempotency_key", "=", "r")
    .executeTakeFirstOrThrow();
}

async function storeEffect(state: "pending" | "done" | "failed" | "running", failures: number) {
  await db
    .insertInto("store_effects")
    .values({
      kind: "notify",
      idempotency_key: "r",
      payload: JSON.stringify({ n: 1 }),
      state,
      consecutive_failures: failures,
      next_attempt_at: 5_000_000,
      last_error: "x",
      created_at: 1,
      updated_at: 1,
    })
    .execute();
  return storedRow();
}

test("Unknown key is stored", async () => {
  const result = await rearm();
  const row = await storedRow();
  expect(result).toEqual({
    added: true,
    effect: { id: row.id, kind: "mail", idempotencyKey: "r" },
  });
  expect(row.state).toBe("pending");
  expect(row.next_attempt_at).toBe(1_000_000);
  expect(JSON.parse(row.payload)).toEqual({ n: 2 });
  expect(await rowCount("r")).toBe(1);
});

test("Pending effect keeps its schedule", async () => {
  const before = await storeEffect("pending", 1);
  expect(await rearm()).toEqual({ added: false });
  expect(await storedRow()).toEqual(before);
});

test.each(["done", "failed", "running"] as const)(
  "rearms a done, failed or running effect: %s",
  async (state) => {
    const before = await storeEffect(state, 3);
    expect(await rearm()).toEqual({
      added: true,
      effect: { id: before.id, kind: "mail", idempotencyKey: "r" },
    });
    expect(await storedRow()).toEqual({
      ...before,
      kind: "mail",
      payload: JSON.stringify({ n: 2 }),
      state: "pending",
      consecutive_failures: 0,
      next_attempt_at: 1_000_000,
      last_error: null,
      updated_at: 1_000_000,
    });
    expect(await rowCount("r")).toBe(1);
  },
);
