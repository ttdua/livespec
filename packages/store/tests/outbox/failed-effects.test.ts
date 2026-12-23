import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Kysely } from "kysely";
import { createTestStore, type TestStore } from "../testing";
import { createEffectDispatcher } from "../../src/outbox/effect-dispatcher";
import { listFailedEffects } from "../../src/outbox/failed-effects";
import type { OutboxTables } from "../../src/outbox/schema";
import { createFakeClock, insertEffectRow } from "./test-support";

const T10 = Date.UTC(2026, 11, 1, 10);
const T11 = Date.UTC(2026, 11, 1, 11);

let store: TestStore<OutboxTables>;
let db: Kysely<OutboxTables>;

beforeEach(async () => {
  store = await createTestStore();
  db = store.db;
});

afterEach(async () => {
  await store.dispose();
});

test("failed effects are listed newest first", async () => {
  await insertEffectRow(db, {
    kind: "k",
    key: "a",
    state: "failed",
    updatedAt: T10,
    lastError: "ea",
  });
  await insertEffectRow(db, {
    kind: "k",
    key: "b",
    state: "failed",
    updatedAt: T11,
    lastError: "eb",
  });
  await insertEffectRow(db, { kind: "k", key: "c", state: "done", updatedAt: T11 });
  await insertEffectRow(db, {
    kind: "k",
    key: "d",
    state: "failed",
    updatedAt: T11,
    lastError: "ed",
  });

  const rows = await listFailedEffects(db);

  expect(rows.map((r) => r.idempotencyKey)).toEqual(["d", "b", "a"]);
  expect(rows[0]).toEqual({
    id: rows[0]?.id ?? 0,
    kind: "k",
    idempotencyKey: "d",
    lastError: "ed",
    failedAt: new Date(T11),
  });
  expect("payload" in (rows[0] ?? {})).toBe(false);
});

test("retried effect leaves the listing", async () => {
  const id = await insertEffectRow(db, { kind: "k", key: "a", state: "failed", updatedAt: T10 });
  const dispatcher = createEffectDispatcher({
    db,
    clock: createFakeClock(T11),
    handlers: {},
    onFailed: () => undefined,
    onError: () => undefined,
  });

  expect(await dispatcher.retryFailed(id)).toBe(true);

  expect(await listFailedEffects(db)).toEqual([]);
});

test("null last error lists as empty string", async () => {
  await insertEffectRow(db, {
    kind: "k",
    key: "a",
    state: "failed",
    updatedAt: T10,
    lastError: null,
  });

  expect((await listFailedEffects(db))[0]?.lastError).toBe("");
});
