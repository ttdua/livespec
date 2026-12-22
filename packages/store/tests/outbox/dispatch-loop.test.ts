import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Kysely } from "kysely";
import { createTestStore, type TestStore } from "../testing";
import { transact } from "../../src/transaction";
import { DispatchLoop, type RunTrigger } from "../../src/outbox/dispatch-loop";
import { createEffectDispatcher, type EffectDispatcher } from "../../src/outbox/effect-dispatcher";
import {
  createEffectRunner,
  type EffectHandler,
  type EffectToRun,
} from "../../src/outbox/effect-runner";
import type { OutboxTables } from "../../src/outbox/schema";
import {
  createDeferred,
  createFakeClock,
  createManualScheduler,
  type FakeClock,
  type ManualScheduler,
} from "./test-support";

const backoff = { baseMs: 1000, maxMs: 60000 };

let store: TestStore<OutboxTables>;
let db: Kysely<OutboxTables>;
let clock: FakeClock;
let scheduler: ManualScheduler;
let handlers: Record<string, EffectHandler>;
let errors: unknown[];
let dispatcher: EffectDispatcher;

beforeEach(async () => {
  store = await createTestStore();
  db = store.db;
  clock = createFakeClock(1_000_000);
  scheduler = createManualScheduler();
  handlers = {};
  errors = [];
  dispatcher = createEffectDispatcher({
    db,
    handlers,
    clock,
    backoff,
    scheduler,
    onFailed: () => {},
    onError: (error) => errors.push(error),
  });
});

afterEach(async () => {
  await dispatcher.stop();
  await store.dispose();
});

async function commit(key: string): Promise<number> {
  const result = await transact(db, clock, (uow) =>
    uow.enqueueEffect({ kind: "notify", idempotencyKey: key, payload: {} }),
  );
  if (!result.value.added) throw new Error("effect not added");
  return result.value.effect.id;
}

async function stateOf(id: number): Promise<string> {
  const row = await db
    .selectFrom("store_effects")
    .select("state")
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
  return row.state;
}

test("started dispatcher performs effects after wake", async () => {
  const calls: string[] = [];
  handlers.notify = async (effect) => {
    calls.push(effect.idempotencyKey);
  };
  await dispatcher.start();
  const id = await commit("k1");
  await dispatcher.wake();
  expect(calls).toEqual(["k1"]);
  expect(await stateOf(id)).toBe("done");
});

test("start recovers and performs interrupted effects", async () => {
  let called = 0;
  handlers.notify = async () => {
    called++;
  };
  const id = await commit("k1");
  await db.updateTable("store_effects").set({ state: "running" }).where("id", "=", id).execute();
  await dispatcher.start();
  expect(called).toBe(1);
  expect(await stateOf(id)).toBe("done");
});

test("retry is performed when it becomes due", async () => {
  let called = 0;
  handlers.notify = async () => {
    called++;
    if (called === 1) throw new Error("fail");
  };
  const triggers: RunTrigger[] = [];
  const loop = new DispatchLoop({
    ...createEffectRunner({ db, handlers, clock, backoff, onFailed: () => {} }),
    nextDueAt: async () => {
      const row = await db
        .selectFrom("store_effects")
        .select((eb) => eb.fn.min("next_attempt_at").as("due"))
        .where("state", "=", "pending")
        .executeTakeFirst();
      return row?.due ?? undefined;
    },
    clock,
    scheduler,
    onError: (error) => errors.push(error),
    onRun: (trigger) => triggers.push(trigger),
  });
  await loop.start();
  const id = await commit("k1");
  await loop.wake();
  expect(called).toBe(1);
  expect(scheduler.pending.map((t) => t.delayMs)).toEqual([1000]);
  clock.advance(1000);
  scheduler.fire();
  await loop.wake();
  expect(called).toBe(2);
  expect(triggers.at(-1)).toBe("timer");
  expect(await stateOf(id)).toBe("done");
  await loop.stop();
});

test("stopped dispatcher performs nothing", async () => {
  let called = 0;
  handlers.notify = async () => {
    called++;
  };
  await dispatcher.start();
  await dispatcher.stop();
  await commit("k1");
  await dispatcher.wake();
  scheduler.fire();
  expect(called).toBe(0);
  expect(scheduler.pending).toEqual([]);
});

test("wake during a run does not overlap handlers", async () => {
  const gate = createDeferred();
  let active = 0;
  let maxActive = 0;
  const calls: string[] = [];
  handlers.notify = async (effect: EffectToRun) => {
    active++;
    maxActive = Math.max(maxActive, active);
    calls.push(effect.idempotencyKey);
    if (effect.idempotencyKey === "k1") await gate.promise;
    active--;
  };
  await dispatcher.start();
  const k1 = await commit("k1");
  const a = dispatcher.wake();
  while (calls.length === 0) await Bun.sleep(1);
  const k2 = await commit("k2");
  const b = dispatcher.wake();
  const c = dispatcher.wake();
  gate.resolve();
  await Promise.all([a, b, c]);
  expect(calls).toEqual(["k1", "k2"]);
  expect(maxActive).toBe(1);
  expect(await stateOf(k1)).toBe("done");
  expect(await stateOf(k2)).toBe("done");
});

test("reports infrastructure errors to onError", async () => {
  const boom = new Error("db down");
  const seen: unknown[] = [];
  const loop = new DispatchLoop({
    recover: async () => 0,
    runDue: async () => {
      throw boom;
    },
    nextDueAt: async () => 5000,
    clock,
    scheduler,
    onError: (error) => seen.push(error),
  });
  await loop.start();
  await loop.wake();
  expect(seen).toEqual([boom, boom]);
  expect(scheduler.pending.map((t) => t.delayMs)).toEqual([0]);
  await loop.stop();
});

test("start rejects when recovery fails", async () => {
  const loop = new DispatchLoop({
    recover: async () => {
      throw new Error("recover failed");
    },
    runDue: async () => 0,
    nextDueAt: async () => undefined,
    clock,
    scheduler,
    onError: () => {},
  });
  await expect(loop.start()).rejects.toThrow("recover failed");
});

test("stop waits for the in-flight effect", async () => {
  const gate = createDeferred();
  handlers.notify = async () => {
    await gate.promise;
  };
  await dispatcher.start();
  const id = await commit("k1");
  void dispatcher.wake();
  while ((await stateOf(id)) !== "running") await Bun.sleep(1);
  const stopping = dispatcher.stop();
  gate.resolve();
  await stopping;
  await dispatcher.stop();
  expect(await stateOf(id)).toBe("done");
});

test("stop during recovery prevents the start run", async () => {
  const gate = createDeferred();
  let runs = 0;
  const loop = new DispatchLoop({
    recover: async () => {
      await gate.promise;
      return 0;
    },
    runDue: async () => {
      runs++;
      return 0;
    },
    nextDueAt: async () => undefined,
    clock,
    scheduler,
    onError: () => {},
  });
  const starting = loop.start();
  await loop.stop();
  gate.resolve();
  await starting;
  await loop.wake();
  expect(runs).toBe(0);
});

test("a stale start does not run after stop then restart", async () => {
  const gates = [createDeferred(), createDeferred()];
  let recovers = 0;
  let runs = 0;
  const loop = new DispatchLoop({
    recover: async () => {
      await gates[recovers++]?.promise;
      return 0;
    },
    runDue: async () => {
      runs++;
      return 0;
    },
    nextDueAt: async () => undefined,
    clock,
    scheduler,
    onError: () => {},
  });
  const first = loop.start();
  await loop.stop();
  const second = loop.start();
  gates[0]?.resolve();
  await first;
  expect(runs).toBe(0);
  gates[1]?.resolve();
  await second;
  expect(runs).toBe(1);
  await loop.stop();
});

test("a wake landing right after a run finishes is served", async () => {
  for (let depth = 0; depth < 8; depth++) {
    let runs = 0;
    let armed = false;
    const loop: DispatchLoop = new DispatchLoop({
      recover: async () => 0,
      runDue: async () => ++runs,
      nextDueAt: async () => {
        if (!armed) return undefined;
        armed = false;
        let p: Promise<void> = Promise.resolve();
        for (let i = 0; i < depth; i++) p = p.then(() => undefined);
        void p.then(() => loop.wake());
        return undefined;
      },
      clock,
      scheduler,
      onError: () => {},
    });
    await loop.start();
    armed = true;
    await loop.wake();
    await Bun.sleep(1);
    expect(runs).toBe(3);
    await loop.stop();
  }
});
