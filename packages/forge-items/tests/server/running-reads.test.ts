import { describe, expect, test } from "bun:test";
import { createRunningReads } from "../../src/server/running-reads.ts";

const tracked = (promise: Promise<void>) => {
  const state = { done: false };
  void promise.then(() => (state.done = true));
  return state;
};
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("running reads", () => {
  test("a later registration takes a key over", () => {
    const reads = createRunningReads();
    const first = {};
    const second = {};
    reads.register(["a", "b"], first);
    reads.register(["a"], second);
    expect(reads.current("a")).toBe(second);
    expect([reads.owns("a", first), reads.owns("b", first)]).toEqual([false, true]);
  });

  test("releasing a read keeps the keys it lost", () => {
    const reads = createRunningReads();
    const first = {};
    const second = {};
    reads.register(["a", "b"], first);
    reads.register(["a"], second);
    reads.release(first, "stored");
    expect([reads.current("a"), reads.current("b")]).toEqual([second, undefined]);
  });

  test("a watch ends when none of its keys is read and keeps the last owner's outcome", async () => {
    const reads = createRunningReads();
    const first = {};
    const second = {};
    reads.register(["a", "b"], first);
    const watch = reads.watch(["a", "b"]);
    const state = tracked(watch.settled);
    reads.register(["a"], second);
    reads.release(second, "failed");
    await tick();
    expect(state.done).toBe(false);
    reads.release(first, "stored");
    await tick();
    expect(state.done).toBe(true);
    expect([watch.outcome("a"), watch.outcome("b")]).toEqual(["failed", "stored"]);
  });

  test("a stopped watch keeps the delivered outcomes and takes no more", async () => {
    const reads = createRunningReads();
    const first = {};
    const second = {};
    reads.register(["a"], first);
    reads.register(["b"], second);
    const watch = reads.watch(["a", "b"]);
    reads.release(first, "stored");
    watch.stop();
    await watch.settled;
    reads.release(second, "stored");
    expect([watch.outcome("a"), watch.outcome("b")]).toEqual(["stored", undefined]);
  });

  test("a key taken by a new read loses its earlier outcome", () => {
    const reads = createRunningReads();
    const first = {};
    reads.register(["a"], first);
    reads.register(["b"], {});
    const watch = reads.watch(["a", "b"]);
    reads.release(first, "stored");
    reads.register(["a"], {});
    watch.stop();
    expect(watch.outcome("a")).toBeUndefined();
  });

  test("closing drops every key, ends the watches and refuses new reads", async () => {
    const reads = createRunningReads();
    const read = {};
    reads.register(["a"], read);
    const watch = reads.watch(["a"]);
    reads.close();
    await watch.settled;
    reads.register(["a"], read);
    expect([reads.closed, reads.owns("a", read), reads.current("a")]).toEqual([
      true,
      false,
      undefined,
    ]);
  });
});
