import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { attachCommitListener, type CommitListener } from "../src/commit-listeners";
import type { Clock } from "../src/clock";
import type { EnqueuedEffect } from "../src/outbox/enqueue";
import type { OutboxTables } from "../src/outbox/schema";
import { createTestStore, type TestStore } from "./testing";
import { transact } from "../src/transaction";

const clock: Clock = { now: () => new Date(1_000_000) };

let store: TestStore<OutboxTables>;

beforeEach(async () => {
  store = await createTestStore<OutboxTables>();
});

afterEach(async () => {
  await store.dispose();
});

const effect = (key: string) => ({ kind: "k", idempotencyKey: key, payload: { key } });

function recorder(): CommitListener & { calls: (readonly EnqueuedEffect[])[] } {
  const calls: (readonly EnqueuedEffect[])[] = [];
  return { calls, onCommit: (effects) => calls.push(effects), onError: () => undefined };
}

test("listener receives only new effects after commit", async () => {
  const { db } = store;
  let seen: Promise<unknown[]> | undefined;
  const calls: (readonly EnqueuedEffect[])[] = [];
  attachCommitListener(db, {
    onCommit: (effects) => {
      calls.push(effects);
      seen = db.selectFrom("store_effects").selectAll().execute();
    },
    onError: () => undefined,
  });
  await transact(db, clock, async (uow) => {
    await uow.enqueueEffect(effect("a"));
  });
  calls.length = 0;
  await transact(db, clock, async (uow) => {
    await uow.enqueueEffect(effect("a"));
    await uow.enqueueEffect(effect("b"));
  });
  expect(calls).toHaveLength(1);
  expect(calls[0]?.map((e) => e.idempotencyKey)).toEqual(["b"]);
  expect(await seen).toHaveLength(2);
});

test("no new effect, no call", async () => {
  const { db } = store;
  const listener = recorder();
  attachCommitListener(db, listener);
  await transact<OutboxTables, string, void>(db, clock, async (uow) => {
    uow.recordEvent("e");
  });
  await expect(
    transact(db, clock, async (uow) => {
      await uow.enqueueEffect(effect("x"));
      throw new Error("rollback");
    }),
  ).rejects.toThrow("rollback");
  expect(listener.calls).toHaveLength(0);
});

test("throwing listener does not fail the unit", async () => {
  const { db } = store;
  const boom = new Error("boom");
  const onError = mock((_error: unknown) => undefined);
  const b = recorder();
  attachCommitListener(db, {
    onCommit: () => {
      throw boom;
    },
    onError,
  });
  attachCommitListener(db, b);
  const result = await transact(db, clock, async (uow) => {
    await uow.enqueueEffect(effect("a"));
    return 42;
  });
  expect(result.value).toBe(42);
  expect(onError).toHaveBeenCalledWith(boom);
  expect(b.calls).toHaveLength(1);
  expect(result.enqueuedEffects).toHaveLength(1);
  expect(
    await db
      .selectFrom("store_effects")
      .select("idempotency_key")
      .where("idempotency_key", "=", "a")
      .execute(),
  ).toHaveLength(1);
});

test("throwing error callback does not fail the unit", async () => {
  const { db } = store;
  const b = recorder();
  attachCommitListener(db, {
    onCommit: () => {
      throw new Error("commit");
    },
    onError: () => {
      throw new Error("error");
    },
  });
  attachCommitListener(db, b);
  const result = await transact(db, clock, async (uow) => {
    await uow.enqueueEffect(effect("a"));
    return "ok";
  });
  expect(result.value).toBe("ok");
  expect(b.calls).toHaveLength(1);
});

test("listeners run in attach order", async () => {
  const { db } = store;
  const order: string[] = [];
  for (const name of ["A", "B"]) {
    attachCommitListener(db, { onCommit: () => order.push(name), onError: () => undefined });
  }
  await transact(db, clock, async (uow) => {
    await uow.enqueueEffect(effect("a"));
  });
  expect(order).toEqual(["A", "B"]);
});

test("detached listener is not called", async () => {
  const { db } = store;
  const listener = recorder();
  const detach = attachCommitListener(db, listener);
  detach();
  await transact(db, clock, async (uow) => {
    await uow.enqueueEffect(effect("a"));
  });
  expect(listener.calls).toHaveLength(0);
});

test("listeners are per handle", async () => {
  const other = await createTestStore<OutboxTables>();
  try {
    const listener = recorder();
    attachCommitListener(store.db, listener);
    await transact(other.db, clock, async (uow) => {
      await uow.enqueueEffect(effect("a"));
    });
    expect(listener.calls).toHaveLength(0);
  } finally {
    await other.dispose();
  }
});

test("Listener receives a rearmed effect", async () => {
  const { db } = store;
  await transact(db, clock, (uow) => uow.enqueueEffect(effect("a")));
  await db.updateTable("store_effects").set({ state: "done" }).execute();
  const listener = recorder();
  attachCommitListener(db, listener);
  const { value } = await transact(db, clock, (uow) => uow.rearmEffect(effect("a")));
  if (!value.added) throw new Error("effect not rearmed");
  expect(listener.calls).toEqual([[value.effect]]);
});
