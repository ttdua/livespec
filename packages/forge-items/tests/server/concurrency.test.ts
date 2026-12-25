import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { FakeForgeItemsForge, flush, forgeItem } from "../testing/index.ts";
import { issue, P1, pullRequest, setupService, stateOf, statusOf } from "./test-support.ts";

type Harness = Awaited<ReturnType<typeof setupService>> & { forge: FakeForgeItemsForge };

let h: Harness;
beforeEach(async () => {
  const forge = new FakeForgeItemsForge();
  h = { ...(await setupService(forge)), forge };
});
afterEach(() => h.dispose());

const ISSUE12 = issue(12);
const PR30 = pullRequest(30);
const pull = (number: number, state: "open" | "closed" | "merged") =>
  forgeItem(number, state, { kind: "pull-request" });

const stored = async (number: number) =>
  (
    await h.store.db
      .selectFrom("forge_items")
      .select("state")
      .where("number", "=", number)
      .executeTakeFirst()
  )?.state;

/** Puts an open copy of issue 12 in the store, read `ageMs` ago. */
async function seedCopy(ageMs = 5 * 60_000) {
  const seeded = h.service.load(P1, [ISSUE12], "now");
  await h.forge.answer(h.forge.calls.length, [forgeItem(12, "open")]);
  await seeded;
  h.clock.advance(ageMs);
}

function holdStore() {
  const gate = Promise.withResolvers<void>();
  const held = h.store.db.transaction().execute(() => gate.promise);
  return async () => {
    gate.resolve();
    await held;
  };
}

const tracked = (promise: Promise<unknown>) => {
  const state = { done: false };
  void promise.then(() => (state.done = true));
  return state;
};

describe("Shared reads", () => {
  test("Two callers, one read", async () => {
    const first = h.service.load(P1, [ISSUE12], "if-old");
    const second = h.service.load(P1, [ISSUE12], "if-old");
    await h.forge.answer(0, [forgeItem(12)]);
    expect([stateOf(await first), stateOf(await second)]).toEqual(["open", "open"]);
    expect(h.forge.calls).toHaveLength(1);
  });

  test("Reader joins a forced read", async () => {
    await seedCopy(0);
    const forced = h.service.load(P1, [ISSUE12], "now");
    const joined = h.service.load(P1, [ISSUE12], "if-old");
    await flush();
    await h.forge.answer(1, [forgeItem(12, "closed")]);
    expect([stateOf(await joined), stateOf(await forced)]).toEqual(["closed", "closed"]);
    expect(h.forge.calls).toHaveLength(2);
  });

  test("a load made while the answer is being stored joins that read", async () => {
    const first = h.service.load(P1, [ISSUE12], "now");
    await h.forge.call(0);
    const release = holdStore();
    await h.forge.answer(0, [forgeItem(12)]);
    const second = h.service.load(P1, [ISSUE12], "now");
    await release();
    expect([stateOf(await first), stateOf(await second)]).toEqual(["open", "open"]);
    expect(h.forge.calls).toHaveLength(1);
  });
});

describe("Read after a write", () => {
  test("Slow answer from before the merge", async () => {
    const before = h.service.load(P1, [PR30], "now");
    const after = h.service.load(P1, [PR30], "after-write");
    await h.forge.answer(1, [pull(30, "merged")]);
    await h.forge.answer(0, [pull(30, "open")]);
    expect(stateOf(await after)).toBe("merged");
    expect(stateOf(await before)).toBe("merged");
    expect(stateOf(await h.service.lookup(P1, [PR30]))).toBe("merged");
  });

  test("Waiting caller gets the new result", async () => {
    const before = h.service.load(P1, [PR30], "now");
    const waiting = tracked(before);
    const after = h.service.load(P1, [PR30], "after-write");
    await h.forge.answer(1, [pull(30, "merged")]);
    expect(waiting.done).toBe(true);
    expect(stateOf(await before)).toBe("merged");
    await after;
  });

  test("Replaced while waiting for the store", async () => {
    const first = h.service.load(P1, [ISSUE12], "now");
    await h.forge.call(0);
    const release = holdStore();
    await h.forge.answer(0, [forgeItem(12, "open")]);
    const second = h.service.load(P1, [ISSUE12], "after-write");
    await h.forge.fail(1);
    await release();
    expect([statusOf(await first), statusOf(await second)]).toEqual([["unread"], ["unread"]]);
    expect(await stored(12)).toBeUndefined();
    expect(h.published()).toEqual([]);
  });

  test("Read after a write fails", async () => {
    await seedCopy();
    const before = h.service.load(P1, [ISSUE12], "now");
    const after = h.service.load(P1, [ISSUE12], "after-write");
    await h.forge.fail(2);
    await h.forge.answer(1, [forgeItem(12, "closed")]);
    expect([stateOf(await before), stateOf(await after)]).toEqual(["open", "open"]);
    expect(await stored(12)).toBe("open");
    expect(h.published()).toHaveLength(1);
  });

  test("a replaced read still stores the numbers it kept", async () => {
    const both = h.service.load(P1, [issue(30), issue(31)], "now");
    const one = h.service.load(P1, [issue(30)], "after-write");
    await h.forge.answer(1, [forgeItem(30, "closed")]);
    await h.forge.answer(0, [forgeItem(30, "open"), forgeItem(31, "open")]);
    await Promise.all([both, one]);
    expect([await stored(30), await stored(31)]).toEqual(["closed", "open"]);
  });

  test("a number that moved to a failing read is unread although the first read stored", async () => {
    const both = h.service.load(P1, [issue(30), issue(31)], "now");
    const one = h.service.load(P1, [issue(30)], "after-write");
    await h.forge.answer(0, [forgeItem(30), forgeItem(31)]);
    await h.forge.fail(1);
    expect(statusOf(await both)).toEqual(["unread", "known"]);
    expect(statusOf(await one)).toEqual(["unread"]);
  });
});

describe("Limited wait", () => {
  test("Slow forge", async () => {
    await seedCopy();
    const registeredAt = h.clock.now().getTime();
    const slow = h.service.load(P1, [ISSUE12], "if-old");
    await h.forge.call(1);
    expect(h.timers.delays.at(-1)).toBe(10_000);
    h.clock.advance(10_000);
    h.timers.runPending();
    expect(stateOf(await slow)).toBe("open");
    await h.forge.answer(1, [forgeItem(12, "closed")]);
    expect(await stored(12)).toBe("closed");
    const row = await h.store.db.selectFrom("forge_items").select("read_at").executeTakeFirst();
    expect(row?.read_at).toBe(registeredAt);
  });

  test("Slow forge without a copy", async () => {
    const slow = h.service.load(P1, [ISSUE12], "now");
    await h.forge.call(0);
    h.timers.runPending();
    expect(statusOf(await slow)).toEqual(["unread"]);
    await h.forge.answer(0, [forgeItem(12)]);
    expect(statusOf(await h.service.load(P1, [ISSUE12], "if-old"))).toEqual(["known"]);
    expect(h.forge.calls).toHaveLength(1);
  });

  test("a miss confirmed before the wait ran out is missing while another read runs", async () => {
    const first = h.service.load(P1, [issue(30)], "now");
    const both = h.service.load(P1, [issue(30), issue(999)], "if-old");
    await h.forge.answer(1, []);
    h.timers.runPending();
    expect(statusOf(await both)).toEqual(["unread", "missing"]);
    expect(h.forge.calls.map((c) => c.numbers)).toEqual([[30], [999]]);
    await first;
  });

  test("a miss confirmed before the service closed is missing while another read runs", async () => {
    const first = h.service.load(P1, [issue(30)], "now");
    const both = h.service.load(P1, [issue(30), issue(999)], "if-old");
    await h.forge.answer(1, []);
    await h.service.close();
    expect(statusOf(await both)).toEqual(["unread", "missing"]);
    await first;
  });

  test("an old miss is unread when the wait for its new read ran out", async () => {
    const seeded = h.service.load(P1, [issue(999)], "now");
    await h.forge.answer(0, []);
    expect(statusOf(await seeded)).toEqual(["missing"]);
    const slow = h.service.load(P1, [issue(999)], "now");
    await h.forge.call(1);
    h.timers.runPending();
    expect(statusOf(await slow)).toEqual(["unread"]);
  });

  test.each([
    [2_000, 2_000],
    [60_000, 10_000],
  ])("a load given %i ms waits %i ms and leaves no timer", async (waitMs, delay) => {
    const load = h.service.load(P1, [ISSUE12], "now", waitMs);
    expect(h.timers.delays).toEqual([delay]);
    await h.forge.answer(0, [forgeItem(12)]);
    await load;
    expect(h.timers.pending()).toBe(0);
  });
});

describe("Publishing", () => {
  test("a handler of forge-item.changed may load and look up without a deadlock", async () => {
    const seen: (string | undefined)[] = [];
    h.bus.subscribe("forge-item.changed", async () => {
      seen.push(stateOf(await h.service.lookup(P1, [ISSUE12])));
      seen.push(stateOf(await h.service.load(P1, [ISSUE12], "if-old")));
    });
    const load = h.service.load(P1, [ISSUE12], "now");
    await h.forge.answer(0, [forgeItem(12)]);
    await load;
    await flush();
    expect(seen).toEqual(["open", "open"]);
    expect(h.forge.calls).toHaveLength(1);
  });
});

describe("Closing the service", () => {
  test("Close during a read", async () => {
    const load = h.service.load(P1, [ISSUE12], "now");
    await h.forge.call(0);
    await h.service.close();
    await h.forge.answer(0, [forgeItem(12)]);
    expect(statusOf(await load)).toEqual(["unread"]);
    expect(await stored(12)).toBeUndefined();
    expect(h.published()).toEqual([]);
  });

  test("Close while a load waits", async () => {
    await seedCopy();
    const load = h.service.load(P1, [ISSUE12], "if-old");
    const answered = tracked(load);
    await h.forge.call(1);
    await h.service.close();
    expect(answered.done).toBe(true);
    expect(stateOf(await load)).toBe("open");
    expect(h.timers.pending()).toBe(0);
  });

  test("Load after closing", async () => {
    await h.service.close();
    expect(statusOf(await h.service.load(P1, [ISSUE12], "now"))).toEqual(["unread"]);
    expect(h.forge.calls).toEqual([]);
    expect(statusOf(await h.service.lookup(P1, [ISSUE12]))).toEqual(["unread"]);
  });

  test("closing waits for a load still in its first store read, which starts no read", async () => {
    const release = holdStore();
    const load = h.service.load(P1, [ISSUE12], "if-old");
    const answered = tracked(load);
    const closed = tracked(h.service.close());
    await flush();
    expect(closed.done).toBe(false);
    await release();
    await flush();
    expect([closed.done, answered.done]).toEqual([true, true]);
    expect(h.forge.calls).toEqual([]);
  });

  test("closing before the forge is resolved asks the forge for nothing", async () => {
    const load = h.service.load(P1, [ISSUE12], "now");
    await h.service.close();
    await load;
    await flush();
    expect(h.forge.calls).toEqual([]);
  });

  test("closing waits for a store write in progress", async () => {
    const load = h.service.load(P1, [ISSUE12], "now");
    await h.forge.call(0);
    const release = holdStore();
    await h.forge.answer(0, [forgeItem(12)]);
    const closed = tracked(h.service.close());
    await flush();
    expect(closed.done).toBe(false);
    await release();
    await load;
    await flush();
    expect(closed.done).toBe(true);
    expect(await stored(12)).toBeUndefined();
  });
});
