import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql, type Kysely } from "kysely";
import type { Clock } from "../clock";
import { openStore } from "../connection";
import { migrateToLatest } from "../migrations";
import { transact, type UnitOfWork } from "../transaction";
import { enqueueEffect } from "./enqueue";
import { storeMigrations, type OutboxTables } from "./schema";

const clock: Clock = { now: () => new Date(1_000_000) };

let dir: string;
let db: Kysely<OutboxTables>;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "store-enqueue-"));
  db = openStore<OutboxTables>(join(dir, "store.sqlite"));
  await migrateToLatest(db, [storeMigrations]);
});

afterEach(async () => {
  await db.destroy();
  await rm(dir, { recursive: true, force: true });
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
